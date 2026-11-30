/**
 * Lane D. P2: a quiet per-layer ambient drone (SPEC §14). Underground only; it crossfades into the
 * new layer's key when you cross a boundary and fades out at the surface. Nodes are created only
 * when the layer changes (never per frame); the drone lives outside the voice pool, on the
 * ambient bus, so voice limiting never cuts it.
 */
import { BUS, ENGINE, type AudioEngine } from './engine';
import { midiHz, musicOf } from './singing';

export const DRONE = {
  gain: 0.12,
  fadeInS: 3,
  fadeOutS: 2,
  /** How often update() samples the player's layer. */
  checkEveryS: 0.5,
} as const;

export class Drone {
  /** Layer currently droning, or -1 for none. */
  layer = -1;
  private g: GainNode | null = null;
  private readonly srcs: AudioScheduledSourceNode[] = [];
  private t = 0;

  constructor(private readonly e: AudioEngine) {}

  /** Per frame; samples `layerNow` (-1 = surface / none) at a low rate. */
  update(dt: number, layerNow: number, enabled: boolean): void {
    this.t += dt > 0 ? dt : 0;
    if (this.t < DRONE.checkEveryS) return;
    this.t = 0;
    const want = enabled && this.e.running && !this.e.isMuted() ? layerNow : -1;
    if (want === this.layer) return;
    this.stop();
    if (want >= 0) this.start(want);
  }

  /** Start `layer`'s drone now (update() does this; public for the mix measurement in dev/measure.ts). */
  start(layer: number): void {
    const e = this.e;
    const ac = e.ac;
    const bus = e.bus(BUS.ambient);
    if (!ac || !bus) return;
    try {
      const now = ac.currentTime;
      const m = musicOf(layer);
      const g = ac.createGain();
      g.gain.setValueAtTime(ENGINE.floor, now);
      g.gain.linearRampToValueAtTime(DRONE.gain, now + DRONE.fadeInS);
      g.connect(bus);
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 520;
      lp.Q.value = 0.8;
      lp.connect(g);
      const sweep = ac.createGain();
      sweep.gain.value = 180;
      sweep.connect(lp.frequency);
      this.add(ac, 'sine', 0.07, sweep, 0, now);
      const root = midiHz(m.root - 24);
      this.add(ac, 'triangle', root, lp, -4, now);
      this.add(ac, 'triangle', root, lp, 4, now);
      const hi = ac.createGain();
      hi.gain.value = 0.35;
      hi.connect(lp);
      this.add(ac, 'sine', midiHz(m.root - 12), hi, 0, now);
      this.add(ac, 'sine', midiHz(m.root - 5), hi, 0, now);
      this.g = g;
      this.layer = layer;
    } catch {
      this.g = null;
      this.layer = -1;
    }
  }

  private add(ac: AudioContext, type: OscillatorType, hz: number, dest: AudioNode, detune: number, now: number): void {
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.value = hz;
    if (detune !== 0) o.detune.value = detune;
    o.connect(dest);
    o.start(now);
    this.srcs.push(o);
  }

  /** Fade the current drone out and release its nodes. */
  stop(): void {
    const ac = this.e.ac;
    const g = this.g;
    this.layer = -1;
    this.g = null;
    if (!ac || !g) {
      this.srcs.length = 0;
      return;
    }
    const now = ac.currentTime;
    try {
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(g.gain.value, now);
      g.gain.linearRampToValueAtTime(0, now + DRONE.fadeOutS);
    } catch {
      g.gain.value = 0;
    }
    for (let i = 0; i < this.srcs.length; i++) {
      try {
        this.srcs[i].stop(now + DRONE.fadeOutS + 0.05);
      } catch {
        /* ignore */
      }
    }
    this.srcs.length = 0;
  }
}
