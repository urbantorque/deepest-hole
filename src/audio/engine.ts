/**
 * Lane D. WebAudio engine: lazy AudioContext, bus/master/mute graph, compressor + limiter, a small
 * generated reverb, shared noise buffers and voice limiting (SPEC §14, §18).
 *
 * Graph:  voice.out -> bus[music|sfx|ui|ambient] -> master -> mute -> compressor -> limiter -> out
 *                        \-> reverb send (per bus) -> convolver -> master
 *
 * A "voice" is one sound event (a note, a sting, a hum): one output GainNode plus the sources that
 * feed it. At most ENGINE.maxVoices play at once; a new sound steals the lowest-priority, oldest
 * voice (short fade, sources stopped). Voice records are pooled; reclaim() runs every frame and
 * allocates nothing. Nodes are created per sound event only.
 *
 * Without an AudioContext (Node tests, very old browsers, construction failure) every method is a
 * safe no-op: ensure() returns false and voice() returns null.
 */
import { Rng } from '../core/rng';

export const BUS = { music: 0, sfx: 1, ui: 2, ambient: 3 } as const;
export type BusId = (typeof BUS)[keyof typeof BUS];

/** Voice priority: higher survives longer when the voice cap is hit. */
export const PRIO = { hit: 0, low: 1, mid: 2, note: 3, high: 4, sting: 5 } as const;

export const ENGINE = {
  maxVoices: 24,
  poolSize: 40,
  stealFadeS: 0.03,
  masterGain: 0.8,
  /** music, sfx, ui, ambient */
  busGain: [0.55, 0.45, 0.35, 0.18] as readonly number[],
  reverbSend: [0.3, 0.12, 0, 0.25] as readonly number[],
  reverbWet: 0.8,
  reverbS: 1.6,
  muteRampS: 0.03,
  /** Scheduling lead so a sound never starts in the past. */
  leadS: 0.008,
  /** Envelope floor (exponential ramps cannot reach 0). */
  floor: 0.0001,
} as const;

export interface Voice {
  out: GainNode | null;
  readonly srcs: AudioScheduledSourceNode[];
  start: number;
  end: number;
  prio: number;
  /** Bus the voice plays on. */
  bus: BusId;
  /** 0 free, 1 playing, 2 releasing (stolen or faded out early). */
  phase: 0 | 1 | 2;
  serial: number;
}

/** Everything the engine needs from a window to build an AudioContext (injectable for tests). */
export type ContextFactory = () => AudioContext | null;

export function defaultContextFactory(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;
  try {
    return new Ctor({ latencyHint: 'interactive' });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}

export class AudioEngine {
  ac: AudioContext | null = null;
  /** Sounds started (voices created) since boot. */
  created = 0;
  readonly rng = new Rng(0x51e5);
  private failed = false;
  private muted = false;
  /** Bound to an OfflineAudioContext for a bake (bank.ts): voices start while it is not 'running'. */
  private offline = false;
  private master: GainNode | null = null;
  private muteGain: GainNode | null = null;
  private readonly buses: GainNode[] = [];
  private white: AudioBuffer | null = null;
  private brown: AudioBuffer | null = null;
  private readonly pool: Voice[] = [];
  private serial = 0;

  constructor(private readonly factory: ContextFactory) {
    for (let i = 0; i < ENGINE.poolSize; i++) this.pool.push({ out: null, srcs: [], start: 0, end: 0, prio: 0, bus: BUS.music, phase: 0, serial: 0 });
  }

  /** A context exists (it may still be suspended until a user gesture). */
  get available(): boolean {
    return this.ac !== null;
  }

  get running(): boolean {
    return this.ac !== null && this.ac.state === 'running';
  }

  /** Create the context and graph on first use (call from a user gesture). False if impossible. */
  ensure(): boolean {
    if (this.ac) return true;
    if (this.failed) return false;
    let ac: AudioContext | null = null;
    try {
      ac = this.factory();
    } catch {
      ac = null;
    }
    if (!ac) {
      this.failed = true;
      return false;
    }
    try {
      this.build(ac);
    } catch (err) {
      console.warn('[audio] could not build the audio graph', err);
      this.failed = true;
      try {
        void ac.close();
      } catch {
        /* ignore */
      }
      return false;
    }
    this.ac = ac;
    // iOS unlock: play one silent sample inside the gesture.
    try {
      const b = ac.createBuffer(1, 1, ac.sampleRate);
      const s = ac.createBufferSource();
      s.buffer = b;
      s.connect(ac.destination);
      s.start(0);
    } catch {
      /* ignore */
    }
    return true;
  }

  private build(ac: BaseAudioContext): void {
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.12;
    limiter.connect(ac.destination);
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 12;
    comp.ratio.value = 3;
    comp.attack.value = 0.006;
    comp.release.value = 0.22;
    comp.connect(limiter);
    const mute = ac.createGain();
    mute.gain.value = this.muted ? 0 : 1;
    mute.connect(comp);
    const master = ac.createGain();
    master.gain.value = ENGINE.masterGain;
    master.connect(mute);
    let reverbIn: AudioNode | null = null;
    try {
      const conv = ac.createConvolver();
      conv.buffer = this.impulse(ac, ENGINE.reverbS);
      const wet = ac.createGain();
      wet.gain.value = ENGINE.reverbWet;
      conv.connect(wet);
      wet.connect(master);
      reverbIn = conv;
    } catch {
      reverbIn = null;
    }
    this.buses.length = 0;
    for (let i = 0; i < ENGINE.busGain.length; i++) {
      const g = ac.createGain();
      g.gain.value = ENGINE.busGain[i];
      g.connect(master);
      if (reverbIn && ENGINE.reverbSend[i] > 0) {
        const send = ac.createGain();
        send.gain.value = ENGINE.reverbSend[i];
        g.connect(send);
        send.connect(reverbIn);
      }
      this.buses.push(g);
    }
    this.master = master;
    this.muteGain = mute;
    this.white = this.noiseBuffer(ac, 1, false);
    this.brown = this.noiseBuffer(ac, 2, true);
  }

  /**
   * Bake mode (bank.ts): render into `ac` (an OfflineAudioContext). Every bus is one unity gain into
   * the destination: bus levels, reverb, compression and mute are applied by the live graph the
   * baked buffer is later played into. Noise buffers are shared across bakes when given.
   */
  bindOffline(ac: BaseAudioContext, white: AudioBuffer | null, brown: AudioBuffer | null): void {
    this.ac = ac as AudioContext;
    this.offline = true;
    this.failed = false;
    this.muted = false;
    this.master = null;
    this.muteGain = null;
    const g = ac.createGain();
    g.connect(ac.destination);
    this.buses.length = 0;
    for (let i = 0; i < ENGINE.busGain.length; i++) this.buses.push(g);
    this.white = white ?? this.noiseBuffer(ac, 1, false);
    this.brown = brown ?? this.noiseBuffer(ac, 2, true);
    this.resetPool();
  }

  /**
   * Measurement mode (src/audio/dev/measure.ts): build the FULL live graph (bus gains, reverb
   * sends, master, compressor, limiter) on `ac`, an OfflineAudioContext, so a render hears exactly
   * what a player hears. Voices start while it is not 'running'. Unbind with unbindOffline().
   */
  bindMeasure(ac: BaseAudioContext): void {
    this.offline = true;
    this.failed = false;
    this.muted = false;
    this.resetPool();
    this.build(ac);
    this.ac = ac as AudioContext;
  }

  private resetPool(): void {
    for (let i = 0; i < this.pool.length; i++) {
      const v = this.pool[i];
      v.out = null;
      v.srcs.length = 0;
      v.phase = 0;
    }
  }

  /** Drop the bake / measurement context (the engine keeps its noise buffers). */
  unbindOffline(): void {
    if (!this.offline) return;
    this.ac = null;
    this.master = null;
    this.muteGain = null;
    this.buses.length = 0;
    this.resetPool();
  }

  /** The shared white/brown noise buffers (null before a graph exists). */
  noiseBuffers(): { white: AudioBuffer | null; brown: AudioBuffer | null } {
    return { white: this.white, brown: this.brown };
  }

  private noiseBuffer(ac: BaseAudioContext, seconds: number, brown: boolean): AudioBuffer {
    const n = Math.max(1, Math.floor(ac.sampleRate * seconds));
    const b = ac.createBuffer(1, n, ac.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) {
      const w = this.rng.next() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return b;
  }

  /** Stereo cave reverb: decaying noise with a soft early build-up. */
  private impulse(ac: BaseAudioContext, seconds: number): AudioBuffer {
    const n = Math.max(1, Math.floor(ac.sampleRate * seconds));
    const b = ac.createBuffer(2, n, ac.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < n; i++) {
        const t = i / n;
        const env = Math.pow(1 - t, 2.6) * (i < 220 ? i / 220 : 1);
        d[i] = (this.rng.next() * 2 - 1) * env * 0.5;
      }
    }
    return b;
  }

  /** Resume a suspended context (from a gesture or when the tab becomes visible). */
  resume(): void {
    const ac = this.ac;
    if (!ac || ac.state === 'running' || ac.state === 'closed') return;
    try {
      const p = ac.resume();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      /* ignore */
    }
  }

  suspend(): void {
    const ac = this.ac;
    if (!ac || ac.state !== 'running') return;
    try {
      const p = ac.suspend();
      if (p && typeof p.catch === 'function') p.catch(() => undefined);
    } catch {
      /* ignore */
    }
  }

  /**
   * The master input (null before the graph exists, and in bake mode). Roadmap Phase 6: the score
   * (src/audio/score/score.ts) mixes here, after the buses and before mute, compressor and limiter.
   */
  masterIn(): GainNode | null {
    return this.master;
  }

  /** Bus input node (null before the context exists). */
  bus(id: BusId): GainNode | null {
    return this.buses[id] ?? null;
  }

  /** AudioContext time (s), 0 without a context. */
  now(): number {
    return this.ac ? this.ac.currentTime : 0;
  }

  /** Earliest safe start time for a new sound. */
  t0(): number {
    return this.now() + ENGINE.leadS;
  }

  isMuted(): boolean {
    return this.muted;
  }

  /** Ramp the master mute (no new voices start while muted). */
  setMuted(on: boolean): void {
    this.muted = on;
    const ac = this.ac;
    const g = this.muteGain;
    if (!ac || !g) return;
    const now = ac.currentTime;
    try {
      g.gain.cancelScheduledValues(now);
      g.gain.setTargetAtTime(on ? 0 : 1, now, ENGINE.muteRampS);
    } catch {
      g.gain.value = on ? 0 : 1;
    }
  }

  /** Current mute gain target (tests / stats). */
  muteGainValue(): number {
    return this.muteGain ? this.muteGain.gain.value : this.muted ? 0 : 1;
  }

  /** Voices currently sounding (not counting ones fading out after a steal). */
  playing(): number {
    let n = 0;
    for (let i = 0; i < this.pool.length; i++) if (this.pool[i].phase === 1) n++;
    return n;
  }

  /**
   * Start a voice on `bus` at time t0. Returns null when there is no running context or audio is
   * muted (the caller then skips the sound). Steals a voice when the cap is reached.
   */
  voice(bus: BusId, prio: number, t0: number): Voice | null {
    const ac = this.ac;
    if (!ac || this.muted || (!this.offline && ac.state !== 'running')) return null;
    const now = ac.currentTime;
    this.reclaim();
    if (this.playing() >= ENGINE.maxVoices) this.steal(now);
    let v: Voice | null = null;
    let oldestReleasing: Voice | null = null;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (p.phase === 0) {
        v = p;
        break;
      }
      if (p.phase === 2 && (!oldestReleasing || p.start < oldestReleasing.start)) oldestReleasing = p;
    }
    if (!v) {
      if (!oldestReleasing) return null;
      this.free(oldestReleasing);
      v = oldestReleasing;
    }
    let out: GainNode;
    try {
      out = ac.createGain();
      out.connect(this.buses[bus] ?? this.buses[0]);
    } catch {
      return null;
    }
    v.out = out;
    v.srcs.length = 0;
    v.start = t0 > now ? t0 : now;
    v.end = v.start;
    v.prio = prio;
    v.bus = bus;
    v.phase = 1;
    v.serial = ++this.serial;
    this.created++;
    return v;
  }

  /** Steal the lowest-priority, oldest playing voice. */
  private steal(now: number): void {
    let best: Voice | null = null;
    for (let i = 0; i < this.pool.length; i++) {
      const p = this.pool[i];
      if (p.phase !== 1) continue;
      if (!best || p.prio < best.prio || (p.prio === best.prio && p.start < best.start)) best = p;
    }
    if (best) this.release(best, now, ENGINE.stealFadeS);
  }

  /** Fade a playing voice out over fadeS and stop its sources. */
  release(v: Voice, now: number, fadeS: number): void {
    if (v.phase !== 1 || !v.out) return;
    v.phase = 2;
    const g = v.out.gain;
    try {
      g.cancelScheduledValues(now);
      g.setValueAtTime(g.value, now);
      g.linearRampToValueAtTime(0, now + fadeS);
    } catch {
      g.value = 0;
    }
    const stopAt = now + fadeS + 0.01;
    for (let i = 0; i < v.srcs.length; i++) {
      try {
        v.srcs[i].stop(stopAt);
      } catch {
        /* already stopped */
      }
    }
    v.end = stopAt + 0.02;
  }

  /** Fade out a voice early if it is still the same sound (serial guards against pool reuse). */
  fade(v: Voice | null, serial: number, fadeS: number): void {
    if (!v || v.serial !== serial || v.phase !== 1 || !this.ac) return;
    this.release(v, this.ac.currentTime, fadeS);
  }

  /** Free finished voices. Per frame; allocates nothing. */
  reclaim(): void {
    const ac = this.ac;
    if (!ac) return;
    const now = ac.currentTime;
    for (let i = 0; i < this.pool.length; i++) {
      const v = this.pool[i];
      if (v.phase !== 0 && now > v.end + 0.05) this.free(v);
    }
  }

  private free(v: Voice): void {
    if (v.out) {
      try {
        v.out.disconnect();
      } catch {
        /* ignore */
      }
    }
    v.out = null;
    v.srcs.length = 0;
    v.phase = 0;
  }

  // ---- node helpers (all connect into the voice and extend v.end) ---------------------------

  gain(dest: AudioNode, value: number): GainNode {
    const g = (this.ac as AudioContext).createGain();
    g.gain.value = value;
    g.connect(dest);
    return g;
  }

  filter(type: BiquadFilterType, hz: number, q: number, dest: AudioNode): BiquadFilterNode {
    const f = (this.ac as AudioContext).createBiquadFilter();
    f.type = type;
    f.frequency.value = clampHz(hz);
    f.Q.value = q;
    f.connect(dest);
    return f;
  }

  /** Stereo panner if supported, else a unity gain (returned param is null then). */
  panner(pan: number, dest: AudioNode): { node: AudioNode; pan: AudioParam | null } {
    const ac = this.ac as AudioContext;
    if (typeof ac.createStereoPanner === 'function') {
      const p = ac.createStereoPanner();
      p.pan.value = pan < -1 ? -1 : pan > 1 ? 1 : pan;
      p.connect(dest);
      return { node: p, pan: p.pan };
    }
    return { node: this.gain(dest, 1), pan: null };
  }

  osc(v: Voice, type: OscillatorType, hz: number, t0: number, t1: number, dest: AudioNode, detune = 0): OscillatorNode {
    const o = (this.ac as AudioContext).createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(clampHz(hz), t0);
    if (detune !== 0) o.detune.value = detune;
    o.connect(dest);
    o.start(t0);
    o.stop(t1 + 0.02);
    v.srcs.push(o);
    if (t1 + 0.02 > v.end) v.end = t1 + 0.02;
    return o;
  }

  /**
   * Play a pre-rendered buffer (bank.ts) on `v`: ONE source node instead of the 5-100 nodes of the
   * live recipe. `rate` shifts pitch (and length); `gain` sets the voice level.
   */
  playBuffer(v: Voice, buf: AudioBuffer, t0: number, rate = 1, gain = 1): AudioBufferSourceNode | null {
    const out = v.out;
    if (!this.ac || !out) return null;
    if (gain !== 1) out.gain.value = gain > 0 && Number.isFinite(gain) ? gain : 0;
    return this.source(v, buf, t0, rate, out);
  }

  /**
   * Layer another pre-rendered buffer onto a playing voice (the dig hit's tool layer, the break's
   * thump): its own playback rate, and its own gain node only when `gain` is not 1. The voice gain
   * still applies on top; voice limiting and early fades treat the layers as one sound.
   */
  addBuffer(v: Voice, buf: AudioBuffer, t0: number, rate = 1, gain = 1): AudioBufferSourceNode | null {
    const out = v.out;
    if (!this.ac || !out || v.phase !== 1) return null;
    const dest = gain === 1 ? out : this.gain(out, gain > 0 && Number.isFinite(gain) ? gain : 0);
    return this.source(v, buf, t0, rate, dest);
  }

  private source(v: Voice, buf: AudioBuffer, t0: number, rate: number, dest: AudioNode): AudioBufferSourceNode {
    const s = (this.ac as AudioContext).createBufferSource();
    s.buffer = buf;
    const r = rate > 0.05 && Number.isFinite(rate) ? rate : 1;
    if (r !== 1) s.playbackRate.value = r;
    s.connect(dest);
    s.start(t0);
    v.srcs.push(s);
    const end = t0 + buf.duration / r + 0.02;
    if (end > v.end) v.end = end;
    return s;
  }

  /** Looping noise source (white or brown) from a random offset. */
  noise(v: Voice, t0: number, t1: number, dest: AudioNode, brown = false): AudioBufferSourceNode {
    const ac = this.ac as AudioContext;
    const s = ac.createBufferSource();
    const buf = brown ? this.brown : this.white;
    s.buffer = buf;
    s.loop = true;
    s.connect(dest);
    const len = buf ? buf.duration : 1;
    s.start(t0, this.rng.next() * len * 0.9);
    s.stop(t1 + 0.02);
    v.srcs.push(s);
    if (t1 + 0.02 > v.end) v.end = t1 + 0.02;
    return s;
  }

  /**
   * Percussive tone: oscillator -> gain with attack/exponential decay. Optional pitch glide to
   * `hzTo` over `glideS`. Returns the end time.
   */
  tone(v: Voice, type: OscillatorType, hz: number, t0: number, attack: number, peak: number, decay: number, dest?: AudioNode, hzTo = 0, glideS = 0, detune = 0): number {
    const g = this.gain(dest ?? (v.out as GainNode), 0);
    const end = perc(g.gain, t0, attack, peak, decay);
    const o = this.osc(v, type, hz, t0, end, g, detune);
    if (hzTo > 0 && glideS > 0) o.frequency.exponentialRampToValueAtTime(clampHz(hzTo), t0 + glideS);
    return end;
  }

  /** Filtered noise burst. Optional filter sweep to `hzTo` over the decay. Returns the end time. */
  burst(v: Voice, t0: number, type: BiquadFilterType, hz: number, q: number, attack: number, peak: number, decay: number, dest?: AudioNode, hzTo = 0, brown = false): number {
    const g = this.gain(dest ?? (v.out as GainNode), 0);
    const end = perc(g.gain, t0, attack, peak, decay);
    const f = this.filter(type, hz, q, g);
    if (hzTo > 0) {
      f.frequency.setValueAtTime(clampHz(hz), t0);
      f.frequency.exponentialRampToValueAtTime(clampHz(hzTo), end);
    }
    this.noise(v, t0, end, f, brown);
    return end;
  }
}

/** Attack (linear) then exponential decay to silence. Returns the end time. */
export function perc(p: AudioParam, t0: number, attack: number, peak: number, decay: number): number {
  const pk = peak > ENGINE.floor * 2 ? peak : ENGINE.floor * 2;
  const a = attack > 0.0005 ? attack : 0.0005;
  const d = decay > 0.005 ? decay : 0.005;
  p.setValueAtTime(ENGINE.floor, t0);
  p.linearRampToValueAtTime(pk, t0 + a);
  p.exponentialRampToValueAtTime(ENGINE.floor, t0 + a + d);
  return t0 + a + d;
}

/** Attack, hold, exponential release. Returns the end time. */
export function swell(p: AudioParam, t0: number, attack: number, peak: number, hold: number, release: number): number {
  const pk = peak > ENGINE.floor * 2 ? peak : ENGINE.floor * 2;
  const a = attack > 0.001 ? attack : 0.001;
  const r = release > 0.01 ? release : 0.01;
  p.setValueAtTime(ENGINE.floor, t0);
  p.linearRampToValueAtTime(pk, t0 + a);
  p.setValueAtTime(pk, t0 + a + (hold > 0 ? hold : 0));
  p.exponentialRampToValueAtTime(ENGINE.floor, t0 + a + (hold > 0 ? hold : 0) + r);
  return t0 + a + (hold > 0 ? hold : 0) + r;
}

/** Keep frequencies positive and audible-safe (LFOs run well below 10 Hz, so the floor is tiny). */
export function clampHz(hz: number): number {
  return hz < 0.05 ? 0.05 : hz > 18000 ? 18000 : hz;
}
