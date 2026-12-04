/**
 * Roadmap Phase 6 (the Deep Score). The score runtime: turns the conductor's events into sound.
 *
 * Graph (built once per AudioContext, on the engine's context):
 *
 *   note voice -> [panner] -> stem[deck][k] --+-> sum[k] -----------------------+-> score sum
 *                                             |   sum[0] -> chorus (2 swept delays, wide) -^
 *   cue voices ------------------------------ +-> cue ----------------------------^
 *   sum[k], cue -> hall send[k] -> hall (2.6 s convolver) -> hall wet ----------^
 *   score sum -> highpass -> duck -> music (the Music toggle) -> level -> engine master
 *
 * So the engine's mute, compressor and limiter apply to the score as to everything else, while
 * the score keeps its own voice budget (SCORE.maxVoices, apart from the effects' 24), its own
 * longer hall (effects keep the cave reverb) and its own duck (under the big stings).
 *
 * Drums are fixed recipes: they are baked once into the score's own SoundBank (apart from the
 * effects' bank and its memory cap) and replayed as one buffer source each; the plucked and struck
 * instruments are baked per octave and replayed at pitch (PITCH_BAKE). The live recipe plays until
 * a bake is ready. Pads, basses and leads hold for the note's length, so they always play live.
 *
 * update() runs from the game loop: it asks the conductor for everything that starts in the next
 * SCORE.lookaheadS and schedules it. It allocates nothing once the voice pool and event buffer are
 * warm (the AudioNodes themselves are made per note, like every other sound in the game).
 */
import { Rng } from '../../core/rng';
import type { BakeSpec, SoundBank } from '../bank';
import { BUS, PRIO, type AudioEngine, type Voice } from '../engine';
import { midiHz } from '../singing';
import { CONDUCTOR, Conductor, EV_GAIN, EventBuf, STEM_CUE, type ScoreEvent } from './conductor';
import { DRUMS, INST_TRIM, PLAYERS, drumRate, isDrum } from './players';
import type { InstId, PlaceId } from './themes';

export const SCORE = {
  /**
   * Score level into the engine master (before the compressor and limiter). Set with
   * tools/music.mjs so the Groove sits several dB under the Singing Hole's notes.
   */
  level: 0.36,
  /**
   * Schedule this far ahead of the audio clock: room for the game loop to stall a frame or two, and
   * for the note queue below to spread a chord start over several frames.
   */
  lookaheadS: 0.4,
  /**
   * Live play spreads note building (under the perf probe's 4x CPU throttle a live pad or bass
   * note costs about 1 ms, a baked one about 0.25 ms, and a chord start is a dozen notes). Every
   * note is built by mustS before it starts; each frame builds its share of the waiting notes,
   * earliest first, so the queue is spread evenly over the frames left (at least notesPerFrame),
   * and idle time between frames builds the rest when the page has any.
   */
  notesPerFrame: 1,
  mustS: 0.1,
  /** Live play: the music starts this long after the first frame that plays it (the opening queues). */
  startS: 0.3,
  /** Hall impulse samples (per channel) built per chunk in idle time. */
  hallChunk: 8192,
  /** Voice budget (live notes sounding or scheduled), and on a slow device. */
  maxVoices: 40,
  liteVoices: 22,
  hallS: 2.6,
  hallWet: 0.5,
  /** Hall sends: Breath, Pulse, Groove, Peak, cue. */
  hallSend: [0.5, 0.26, 0.18, 0.42, 0.45] as readonly number[],
  chorusDelayS: 0.016,
  chorusDepthS: 0.0035,
  chorusRates: [0.27, 0.41] as readonly number[],
  chorusMix: 0.45,
  highpassHz: 38,
  /** Music toggle fade. */
  fadeS: 0.45,
  /** Duck release time constant. */
  duckReleaseS: 0.5,
} as const;

/**
 * Memory cap of the score's SoundBank (Float32 bytes at BANK_RATE): the drums plus about 25 pluck
 * bakes. Past it, notes play live; the effects' bank keeps its own cap.
 */
export const SCORE_BANK_BYTES = 5 * 1024 * 1024;

/** Drum bake keys in the score's SoundBank. */
const DRUM_KEY: Readonly<Record<string, string>> = Object.fromEntries(DRUMS.map((d) => [d, `score:${d}`]));
const C4_HZ = midiHz(60);

function drumSpec(id: InstId): BakeSpec {
  return {
    durS: id === 'taiko' ? 1.4 : id === 'kick' || id === 'tom' ? 0.9 : 0.5,
    render(e: AudioEngine): Voice | null {
      const v = e.voice(BUS.music, PRIO.low, 0);
      if (!v) return null;
      PLAYERS[id](e, v, C4_HZ, v.start, 0.2, 1, 0.5, false);
      return v;
    },
  };
}
const DRUM_SPECS: Readonly<Record<string, BakeSpec>> = Object.fromEntries(DRUMS.map((d) => [d, drumSpec(d)]));

/**
 * Plucked and struck instruments decay on their own, so they are baked too: once per octave (at
 * each C) and brightness band, then replayed at pitch, at most 6 semitones away (a note is then one
 * buffer source instead of 6-10 nodes). Only what plays is baked; until a bake is ready the note
 * plays live. The previews (dev/scoreRender.ts) play everything live, at the exact brightness.
 */
export const PITCH_BAKE: readonly InstId[] = ['nylon', 'kalimba', 'felt', 'musicBox', 'celesta', 'glock', 'pluckSynth', 'harp'];
/** Brightness the bakes are made at, and the band edge between them. */
export const PITCH_BAKE_BRIGHT: readonly number[] = [0.5, 0.8];
const PITCH_BAKE_EDGE = 0.65;
/** The note length a bake is made with (these recipes ring a little longer for longer notes). */
const PITCH_BAKE_DUR = 0.3;
const OCTAVES = 11;
const PITCH_INDEX: Readonly<Partial<Record<InstId, number>>> = Object.fromEntries(PITCH_BAKE.map((id, i) => [id, i]));
/** Bake keys [instrument][octave][band], made once. */
const PITCH_KEYS: readonly (readonly (readonly string[])[])[] = PITCH_BAKE.map((id) =>
  Array.from({ length: OCTAVES }, (_, o) => PITCH_BAKE_BRIGHT.map((_b, k) => `score:${id}:${o * 12}:${k}`)),
);
/** Bake recipes, made on first use. */
const PITCH_SPECS: (BakeSpec | undefined)[] = [];

function pitchSpec(i: number, oct: number, band: number): BakeSpec {
  const slot = (i * OCTAVES + oct) * PITCH_BAKE_BRIGHT.length + band;
  let spec = PITCH_SPECS[slot];
  if (!spec) {
    const id = PITCH_BAKE[i];
    const hz = midiHz(oct * 12);
    const bright = PITCH_BAKE_BRIGHT[band];
    spec = {
      durS: 2.6,
      render(e: AudioEngine): Voice | null {
        const v = e.voice(BUS.music, PRIO.low, 0);
        if (!v) return null;
        PLAYERS[id](e, v, hz, v.start, PITCH_BAKE_DUR, 1, bright, false);
        return v;
      },
    };
    PITCH_SPECS[slot] = spec;
  }
  return spec;
}

interface Graph {
  readonly ac: BaseAudioContext;
  readonly stems: GainNode[][];
  readonly sums: GainNode[];
  readonly cue: GainNode;
  readonly sum: GainNode;
  readonly duck: GainNode;
  readonly music: GainNode;
  readonly chorusIn: GainNode;
  chorusOn: boolean;
  /** The hall, and its impulse while it is still being built in idle time (null once attached). */
  readonly hall: ConvolverNode | null;
  hallJob: HallJob | null;
  /**
   * Shared stereo panners, made on first use: [(deck * 5 + stem) * PAN_STEPS + position]. A
   * panned note joins one instead of building its own (a panner per note cost about 0.4 ms
   * under the 4x throttle).
   */
  readonly panBus: (StereoPannerNode | null)[];
}

/** Pan positions per stem (pan quantised to 0.05). */
const PAN_STEPS = 41;

/** The hall impulse, built a chunk at a time (stereo decorrelated noise, darkening as it decays). */
interface HallJob {
  readonly buf: AudioBuffer;
  readonly n: number;
  readonly pre: number;
  readonly sr: number;
  /** Next sample (channel 0 then channel 1: 0..2n). */
  i: number;
  lp: number;
  env: number;
}

/** Copy a score event's fields (the pending queue owns its own records). */
function copyEvent(src: ScoreEvent, dst: ScoreEvent): void {
  dst.kind = src.kind;
  dst.t = src.t;
  dst.dur = src.dur;
  dst.inst = src.inst;
  dst.midi = src.midi;
  dst.vel = src.vel;
  dst.pan = src.pan;
  dst.bright = src.bright;
  dst.deck = src.deck;
  dst.stem = src.stem;
  dst.level = src.level;
  dst.tau = src.tau;
}

/** Voice priority by stem: the cue and the motif survive longest, then the pads. */
const STEM_PRIO: readonly number[] = [2, 1, 1, 3, 4];

export interface ScoreStats {
  place: PlaceId | null;
  level: number;
  voices: number;
  notes: number;
  stolen: number;
  dropped: number;
  lite: boolean;
  music: boolean;
  /** Drum and pluck bakes ready, and their memory (KB). */
  baked: number;
  bakedKb: number;
}

export class ScoreRuntime {
  readonly conductor: Conductor;
  readonly buf = new EventBuf();
  /** Live play: notes waiting to be built (time order): one a frame, the rest in idle time (noteWork). */
  private readonly pend = new EventBuf(512);
  /** Notes scheduled, voices stolen (stats, tests). */
  notes = 0;
  stolen = 0;
  private g: Graph | null = null;
  private readonly pool: Voice[] = [];
  private lite = false;
  private musicOn = true;
  private duckUntil = 0;
  private duckDepth = 1;
  private bakesQueued = false;
  /** Live play: the audio clock's step between frames (smoothed), and the clock at the last frame. */
  private frameS = 1 / 60;
  private lastNow = -1;
  private readonly rng = new Rng(0x4a11);

  constructor(
    private readonly engine: AudioEngine,
    private readonly bank: SoundBank | null,
    /** Offline render (the previews): no voice cap, nothing is ever stolen. */
    private readonly unbounded = false,
    seed?: number,
  ) {
    this.conductor = new Conductor(seed);
    const n = unbounded ? 0 : SCORE.maxVoices + 16;
    for (let i = 0; i < n; i++) {
      this.pool.push(ScoreRuntime.blank());
    }
  }

  private static blank(): Voice {
    return { out: null, srcs: [], start: 0, end: 0, prio: 0, bus: BUS.music, phase: 0, serial: 0 };
  }

  get music(): boolean {
    return this.musicOn;
  }

  /** Build the graph on the engine's current context (idempotent). False without one. */
  ensure(): boolean {
    const ac = this.engine.ac;
    const master = this.engine.masterIn();
    if (!ac || !master) return false;
    if (this.g && this.g.ac === ac) return true;
    try {
      this.g = this.build(ac, master);
    } catch (err) {
      console.warn('[audio] could not build the score graph', err);
      this.g = null;
      return false;
    }
    return true;
  }

  private build(ac: BaseAudioContext, master: AudioNode): Graph {
    const level = ac.createGain();
    level.gain.value = SCORE.level;
    level.connect(master);
    const music = ac.createGain();
    music.gain.value = this.musicOn ? 1 : 0;
    music.connect(level);
    const duck = ac.createGain();
    duck.gain.value = 1;
    duck.connect(music);
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = SCORE.highpassHz;
    hp.Q.value = 0.6;
    hp.connect(duck);
    const sum = ac.createGain();
    sum.connect(hp);
    // The hall: a long, soft, darkening tail for the music only. On a live context its impulse is
    // built in idle time (hallWork) and attached when done, so the first dig does not pay for it.
    let hall: ConvolverNode | null = null;
    let hallJob: HallJob | null = null;
    try {
      const conv = ac.createConvolver();
      hallJob = this.hallStart(ac);
      if (!ScoreRuntime.isLive(ac)) {
        this.hallStep(hallJob, Infinity);
        conv.buffer = hallJob.buf;
        hallJob = null;
      }
      const wet = ac.createGain();
      wet.gain.value = SCORE.hallWet;
      conv.connect(wet);
      wet.connect(sum);
      hall = conv;
    } catch {
      hall = null;
      hallJob = null;
    }
    const sends = (node: AudioNode, k: number): void => {
      if (!hall || SCORE.hallSend[k] <= 0) return;
      const s = ac.createGain();
      s.gain.value = SCORE.hallSend[k];
      node.connect(s);
      s.connect(hall);
    };
    const sums: GainNode[] = [];
    for (let k = 0; k < 4; k++) {
      const s = ac.createGain();
      s.connect(sum);
      sends(s, k);
      sums.push(s);
    }
    const cue = ac.createGain();
    cue.connect(sum);
    sends(cue, STEM_CUE);
    const stems: GainNode[][] = [];
    for (let d = 0; d < 2; d++) {
      const row: GainNode[] = [];
      for (let k = 0; k < 4; k++) {
        const g = ac.createGain();
        g.gain.value = 0;
        g.connect(sums[k]);
        row.push(g);
      }
      stems.push(row);
    }
    // Chorus on the pads: two slowly swept delays, panned wide.
    const chorusIn = ac.createGain();
    chorusIn.gain.value = SCORE.chorusMix;
    for (let i = 0; i < 2; i++) {
      const dl = ac.createDelay(0.05);
      dl.delayTime.value = SCORE.chorusDelayS + i * 0.004;
      const lfo = ac.createOscillator();
      lfo.frequency.value = SCORE.chorusRates[i];
      const depth = ac.createGain();
      depth.gain.value = SCORE.chorusDepthS;
      lfo.connect(depth);
      depth.connect(dl.delayTime);
      lfo.start(0);
      chorusIn.connect(dl);
      if (typeof (ac as AudioContext).createStereoPanner === 'function') {
        const p = (ac as AudioContext).createStereoPanner();
        p.pan.value = i === 0 ? -0.75 : 0.75;
        dl.connect(p);
        p.connect(sum);
      } else dl.connect(sum);
    }
    const panBus: (StereoPannerNode | null)[] = new Array<StereoPannerNode | null>(2 * 5 * PAN_STEPS).fill(null);
    const g: Graph = { ac, stems, sums, cue, sum, duck, music, chorusIn, chorusOn: false, hall, hallJob, panBus };
    this.setChorus(g, !this.lite);
    return g;
  }

  /** A real-time context (not an OfflineAudioContext or a test stand-in). */
  private static isLive(ac: BaseAudioContext): boolean {
    return typeof AudioContext !== 'undefined' && ac instanceof AudioContext;
  }

  /** Stereo hall impulse: decorrelated noise, 60 dB down at SCORE.hallS, darkening as it decays. */
  private hallStart(ac: BaseAudioContext): HallJob {
    const sr = ac.sampleRate;
    const n = Math.max(1, Math.floor(sr * SCORE.hallS));
    return { buf: ac.createBuffer(2, n, sr), n, pre: Math.floor(sr * 0.012), sr, i: 0, lp: 0, env: 1 };
  }

  /** Build up to `samples` more of the impulse; true once it is complete. */
  private hallStep(j: HallJob, samples: number): boolean {
    const { n, pre, sr } = j;
    const decay = Math.exp(-6.9 / SCORE.hallS / sr);
    const swellN = sr * 0.03;
    let left = samples;
    while (j.i < 2 * n && left > 0) {
      const c = j.i < n ? 0 : 1;
      const d = j.buf.getChannelData(c);
      const end = Math.min(c === 0 ? n : 2 * n, j.i + left);
      for (let k = j.i; k < end; k++) {
        const i = c === 0 ? k : k - n;
        if (i === 0) {
          j.lp = 0;
          j.env = 1;
        }
        if (i < pre) {
          d[i] = 0;
          continue;
        }
        const t = (i - pre) / sr;
        // One-pole lowpass whose cutoff falls with time: a warm tail.
        const a = 0.75 - 0.6 * (t / SCORE.hallS);
        j.lp += (this.rng.next() * 2 - 1 - j.lp) * (a > 0.08 ? a : 0.08);
        const swell = i - pre < swellN ? (i - pre) / swellN : 1;
        d[i] = j.lp * j.env * swell * 0.6;
        j.env *= decay;
      }
      left -= end - j.i;
      j.i = end;
    }
    return j.i >= 2 * n;
  }

  /** The hall impulse still needs idle time (live play only). */
  hallPending(): boolean {
    return !!this.g && this.g.hallJob !== null;
  }

  /**
   * Idle time: build the hall impulse a chunk at a time and attach it when done. `more()` says
   * whether the idle period has room for another chunk. Returns the chunks built.
   */
  hallWork(more: () => boolean): number {
    const g = this.g;
    if (!g || !g.hallJob) return 0;
    let chunks = 0;
    do {
      chunks++;
      if (this.hallStep(g.hallJob, SCORE.hallChunk)) {
        try {
          if (g.hall) g.hall.buffer = g.hallJob.buf;
        } catch {
          /* the score plays dry */
        }
        g.hallJob = null;
        break;
      }
    } while (more());
    return chunks;
  }

  private setChorus(g: Graph, on: boolean): void {
    if (g.chorusOn === on) return;
    g.chorusOn = on;
    try {
      if (on) g.sums[0].connect(g.chorusIn);
      else g.sums[0].disconnect(g.chorusIn);
    } catch {
      /* older browsers: disconnect(node) unsupported; the chorus stays as it was */
    }
  }

  /** Slow device: fewer voices, no chorus, the costliest partials left out. */
  setLite(on: boolean): void {
    if (on === this.lite) return;
    this.lite = on;
    if (this.g) this.setChorus(this.g, !on);
  }

  /** The Music toggle (fades; the conductor stops and starts again from the next request). */
  setMusic(on: boolean): void {
    if (on === this.musicOn) return;
    this.musicOn = on;
    const g = this.g;
    if (!on) {
      this.dropPending(false);
      this.buf.clear();
      this.conductor.stop(g ? g.ac.currentTime : 0, this.buf);
      this.dispatch();
    }
    if (!g) return;
    const now = g.ac.currentTime;
    const p = g.music.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.setTargetAtTime(on ? 1 : 0, now, SCORE.fadeS / 3);
  }

  /**
   * Dip the score to `depth` (0..1) for `holdS`, then let it back up. Overlapping ducks keep the
   * deepest dip and the latest end.
   */
  duck(depth: number, holdS: number): void {
    const g = this.g;
    if (!g) return;
    const now = g.ac.currentTime;
    if (now >= this.duckUntil) this.duckDepth = 1;
    const d = depth < this.duckDepth ? depth : this.duckDepth;
    const until = now + holdS > this.duckUntil ? now + holdS : this.duckUntil;
    this.duckDepth = d;
    this.duckUntil = until;
    const p = g.duck.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.setTargetAtTime(d, now, 0.05);
    p.setTargetAtTime(1, until, SCORE.duckReleaseS);
  }

  /** The rumble cue (see Conductor.setTension). */
  tension(on: boolean, resolve: boolean): void {
    const g = this.g;
    if (on) this.dropPending(true);
    this.buf.clear();
    this.conductor.setTension(on, g ? g.ac.currentTime : 0, this.buf, resolve);
    this.dispatch();
  }

  /** A harp flourish on the cue line (certificates, the finale). */
  flourish(): void {
    const g = this.g;
    if (!g || !this.musicOn) return;
    this.buf.clear();
    this.conductor.flourish(g.ac.currentTime, this.buf);
    this.dispatch();
  }

  /** Roadmap Phase 7: Dig Fever's drum fill on the cue line. */
  feverCue(): void {
    const g = this.g;
    if (!g || !this.musicOn) return;
    this.buf.clear();
    this.conductor.feverFill(g.ac.currentTime, this.buf);
    this.dispatch();
  }

  /** The rebirth cinematic's motif (the band stops). */
  motifCue(): void {
    const g = this.g;
    if (!g || !this.musicOn) return;
    this.dropPending(false);
    this.buf.clear();
    this.conductor.playMotifCue(g.ac.currentTime, this.buf);
    this.dispatch();
  }

  /** Stop the band (fades). */
  stop(): void {
    const g = this.g;
    this.dropPending(false);
    this.buf.clear();
    this.conductor.stop(g ? g.ac.currentTime : 0, this.buf);
    this.dispatch();
  }

  /** The drum bakes (once; the bank needs no AudioContext, so they can start at boot). */
  private queueBakes(): void {
    if (this.bakesQueued || !this.bank || !this.bank.enabled) return;
    this.bakesQueued = true;
    for (let i = 0; i < DRUMS.length; i++) this.bank.request(DRUM_KEY[DRUMS[i]], DRUM_SPECS[DRUMS[i]]);
  }

  /** True once warm() has run. */
  warmed = false;

  /**
   * Boot, idle time (before the first gesture): run the conductor's code once on a scratch copy so
   * the first frame that plays does not compile it (6-8 ms under the perf probe's 4x throttle),
   * and queue the drum bakes. Once.
   */
  warm(): void {
    if (this.warmed) return;
    this.warmed = true;
    const c = new Conductor(this.conductor.seed);
    // Any place compiles the same code; Stone exercises the most parts.
    c.request(this.conductor.placeId ?? 'stone');
    c.fill(0, 4, new EventBuf(256));
    this.queueBakes();
  }

  /** Per frame: schedule the next SCORE.lookaheadS of music. */
  update(): void {
    if (!this.musicOn || !this.ensure()) return;
    const g = this.g as Graph;
    const live = (g.ac as AudioContext).state;
    if (!this.unbounded && live !== 'running') return;
    if (this.engine.isMuted()) return;
    this.queueBakes();
    const now = g.ac.currentTime;
    const d = now - this.lastNow;
    if (this.lastNow >= 0 && d > 0 && d < 0.25) this.frameS += (d - this.frameS) * 0.2;
    this.lastNow = now;
    this.conductor.startS = SCORE.startS;
    this.tick(now, SCORE.lookaheadS, SCORE.notesPerFrame);
  }

  /**
   * Schedule everything that starts before now + aheadS. update() calls it with the audio clock
   * and a per-frame note budget (gain changes apply at once; notes queue, see SCORE.notesPerFrame);
   * the previews (dev/scoreRender.ts) and tests call it without one, from a suspended
   * OfflineAudioContext or a stand-in, and every note is built at once.
   */
  tick(now: number, aheadS: number = SCORE.lookaheadS, perFrame = 0): void {
    if (!this.musicOn || !this.ensure()) return;
    this.buf.clear();
    this.conductor.fill(now, now + aheadS, this.buf);
    if (perFrame <= 0) {
      this.dispatch(now);
      return;
    }
    const g = this.g as Graph;
    const buf = this.buf;
    for (let i = 0; i < buf.n; i++) {
      const e = buf.ev[i];
      if (e.kind === EV_GAIN) this.applyGain(g, e, now);
      else copyEvent(e, this.pend.push());
    }
    this.drain(g, now, perFrame);
  }

  /**
   * A frame's share of the waiting notes, earliest first. Note k must be built by its start less
   * SCORE.mustS, which leaves it some number of frames (this one included); the first k+1 notes
   * then need (k+1)/frames of them built now. The share is the largest of those, and at least
   * `perFrame`: a chord start spreads over the frames before it instead of landing in one.
   */
  private drain(g: Graph, now: number, perFrame: number): void {
    const pend = this.pend;
    if (pend.n === 0) return;
    const play = !this.engine.isMuted() && this.musicOn;
    const due = now + SCORE.mustS;
    const frameS = this.frameS;
    let need = perFrame;
    for (let k = 0; k < pend.n; k++) {
      const frames = Math.max(1, Math.floor((pend.ev[k].t - due) / frameS) + 1);
      const n = Math.ceil((k + 1) / frames);
      if (n > need) need = n;
    }
    // A note this late (the game was muted, or the tab stalled) is dropped, not played in a burst.
    const stale = now - CONDUCTOR.lateS;
    const k = Math.min(need, pend.n);
    for (let i = 0; i < k; i++) {
      const e = pend.ev[i];
      if (play && e.t >= stale) this.playNote(g, e, now);
    }
    this.dropFront(k);
  }

  /** Idle time: build waiting notes, earliest first, while `more()`. Returns the notes built. */
  noteWork(more: () => boolean): number {
    const g = this.g;
    const pend = this.pend;
    if (!g || pend.n === 0) return 0;
    const now = g.ac.currentTime;
    const play = !this.engine.isMuted() && this.musicOn;
    const stale = now - CONDUCTOR.lateS;
    let k = 0;
    while (k < pend.n && more()) {
      const e = pend.ev[k];
      if (play && e.t >= stale) this.playNote(g, e, now);
      k++;
    }
    this.dropFront(k);
    return k;
  }

  /** Remove the first k waiting notes (records are swapped, not allocated). */
  private dropFront(k: number): void {
    const pend = this.pend;
    if (k <= 0) return;
    const ev = pend.ev;
    for (let j = k; j < pend.n; j++) {
      const a = ev[j - k];
      ev[j - k] = ev[j];
      ev[j] = a;
    }
    pend.n -= k;
  }

  /** Forget waiting notes: all of them, or (the rumble) all but the pads'. */
  private dropPending(keepPads: boolean): void {
    const pend = this.pend;
    if (!keepPads) {
      pend.clear();
      return;
    }
    const ev = pend.ev;
    let w = 0;
    for (let i = 0; i < pend.n; i++) {
      if (ev[i].stem !== 0) continue;
      if (w !== i) {
        const a = ev[w];
        ev[w] = ev[i];
        ev[i] = a;
      }
      w++;
    }
    pend.n = w;
  }

  /** Notes waiting to be built (tests). */
  pendingNotes(): number {
    return this.pend.n;
  }

  /** Play or apply every event in the buffer. `at` = the clock to treat as now (offline). */
  private dispatch(at = -1): void {
    const g = this.g;
    const buf = this.buf;
    if (!g) return;
    const now = at >= 0 ? at : g.ac.currentTime;
    const muted = this.engine.isMuted();
    for (let i = 0; i < buf.n; i++) {
      const e = buf.ev[i];
      if (e.kind === EV_GAIN) this.applyGain(g, e, now);
      else if (!muted && this.musicOn) this.playNote(g, e, now);
    }
  }

  private applyGain(g: Graph, e: ScoreEvent, now: number): void {
    const node = e.stem === STEM_CUE ? g.cue : g.stems[e.deck & 1][e.stem];
    if (!node) return;
    const t = e.t > now ? e.t : now;
    node.gain.setTargetAtTime(e.level, t, e.tau > 0.005 ? e.tau : 0.005);
  }

  /** The shared panner for a stem and pan (made on first use), or the stem itself when centred. */
  private panned(g: Graph, deck: number, stem: number, dest: AudioNode, pan: number): AudioNode {
    let q = Math.round((pan + 1) * 20);
    q = q < 0 ? 0 : q > PAN_STEPS - 1 ? PAN_STEPS - 1 : q;
    if (q === 20 || typeof (g.ac as AudioContext).createStereoPanner !== 'function') return dest;
    const i = ((stem === STEM_CUE ? 0 : deck & 1) * 5 + stem) * PAN_STEPS + q;
    let p = g.panBus[i];
    if (!p) {
      p = (g.ac as AudioContext).createStereoPanner();
      p.pan.value = q / 20 - 1;
      p.connect(dest);
      g.panBus[i] = p;
    }
    return p;
  }

  private playNote(g: Graph, e: ScoreEvent, now: number): void {
    const stemNode = e.stem === STEM_CUE ? g.cue : g.stems[e.deck & 1][e.stem];
    if (!stemNode) return;
    const t0 = e.t > now + 0.004 ? e.t : now + 0.004;
    const prio = STEM_PRIO[e.stem] ?? 1;
    const idx = this.voice(g, prio, t0, now);
    if (idx < 0) return;
    const v = this.pool[idx];
    const ac = g.ac;
    let out: GainNode;
    try {
      out = ac.createGain();
      out.connect(e.pan !== 0 ? this.panned(g, e.deck, e.stem, stemNode, e.pan) : stemNode);
    } catch {
      v.phase = 0;
      return;
    }
    v.out = out;
    const hz = midiHz(e.midi);
    const vel = e.vel * INST_TRIM[e.inst];
    this.notes++;
    if (this.bank) {
      if (isDrum(e.inst)) {
        const b = this.bank.get(DRUM_KEY[e.inst]);
        if (b) {
          this.engine.playBuffer(v, b.buf, t0, drumRate(hz), vel);
          return;
        }
      } else {
        const pi = PITCH_INDEX[e.inst];
        if (pi !== undefined) {
          let oct = Math.round(e.midi / 12);
          oct = oct < 1 ? 1 : oct > OCTAVES - 1 ? OCTAVES - 1 : oct;
          const band = e.bright < PITCH_BAKE_EDGE ? 0 : 1;
          const key = PITCH_KEYS[pi][oct][band];
          const b = this.bank.get(key);
          if (b) {
            this.engine.playBuffer(v, b.buf, t0, Math.pow(2, (e.midi - oct * 12) / 12), vel);
            return;
          }
          this.bank.request(key, pitchSpec(pi, oct, band));
        }
      }
    }
    try {
      PLAYERS[e.inst](this.engine, v, hz, t0, e.dur, vel, e.bright, this.lite);
    } catch (err) {
      console.warn('[audio] score note failed', e.inst, err);
    }
  }

  /** A free voice record (index), stealing the lowest-priority, oldest one at the cap. -1 = none. */
  private voice(g: Graph, prio: number, t0: number, now: number): number {
    const pool = this.pool;
    const clock = g.ac.currentTime;
    let free = -1;
    let active = 0;
    let victim = -1;
    for (let i = 0; i < pool.length; i++) {
      const v = pool[i];
      if (v.phase !== 0 && clock > v.end + 0.05) this.free(i);
      if (v.phase === 0) {
        if (free < 0) free = i;
        continue;
      }
      if (v.phase !== 1) continue;
      active++;
      const w = victim >= 0 ? pool[victim] : null;
      if (!w || v.prio < w.prio || (v.prio === w.prio && v.start < w.start)) victim = i;
    }
    if (!this.unbounded) {
      const cap = this.lite ? SCORE.liteVoices : SCORE.maxVoices;
      if (active >= cap && victim >= 0) {
        if (pool[victim].prio > prio) return -1;
        this.engine.release(pool[victim], now, 0.04);
        this.stolen++;
      }
    }
    if (free < 0) {
      if (!this.unbounded) return -1;
      pool.push(ScoreRuntime.blank());
      free = pool.length - 1;
    }
    const v = pool[free];
    v.srcs.length = 0;
    v.start = t0;
    v.end = t0;
    v.prio = prio;
    v.phase = 1;
    v.serial++;
    return free;
  }

  private free(i: number): void {
    const v = this.pool[i];
    try {
      if (v.out) v.out.disconnect();
    } catch {
      /* ignore */
    }
    v.out = null;
    v.srcs.length = 0;
    v.phase = 0;
  }

  /** Score voices sounding or scheduled. */
  playing(): number {
    let n = 0;
    for (let i = 0; i < this.pool.length; i++) if (this.pool[i].phase === 1) n++;
    return n;
  }

  stats(): ScoreStats {
    return {
      place: this.conductor.placeId,
      level: this.conductor.level,
      voices: this.playing(),
      notes: this.notes,
      stolen: this.stolen,
      dropped: this.buf.dropped + this.pend.dropped,
      lite: this.lite,
      music: this.musicOn,
      baked: this.bank ? this.bank.ready : 0,
      bakedKb: this.bank ? Math.round(this.bank.bytes / 1024) : 0,
    };
  }
}
