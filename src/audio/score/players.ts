/**
 * Roadmap Phase 6 (the Deep Score). The score's instruments: one WebAudio recipe per InstId
 * (themes.ts), synthesis only (SPEC §14). A player adds its nodes to a voice the score runtime made
 * (score.ts) and returns nothing; the voice tracks its own end time.
 *
 *   pads     warm, soft, air, dark, choir, glass, brass, strings: slow swells held for the chord
 *   basses   pluck, sub, tuba (Wendy's oom-pah)
 *   keys     nylon guitar, kalimba, felt piano, e-piano (FM), music box, celesta, glockenspiel,
 *            synth pluck, harp
 *   leads    whistle, ocarina, flute, horn (the motif)
 *   drums    kick, shaker, hat, brush, rim, wood block, hand drum, tom, taiko
 *
 * Levels: every player peaks near 0.3 x velocity before the stem and score gains; score.ts mixes.
 * `bright` (0..1) opens the filters (the theme's colour, rising as you near the next layer). `lite`
 * (the renderer dropped its pixel ratio: a slow device) leaves out the costliest partials.
 */
import type { AudioEngine, Voice } from '../engine';
import { ENGINE, clampHz, perc } from '../engine';
import { loudness } from '../instruments';
import type { InstId } from './themes';

export type ScorePlayer = (e: AudioEngine, v: Voice, hz: number, t0: number, dur: number, vel: number, bright: number, lite: boolean) => void;

const FLOOR = ENGINE.floor;
const C4 = 261.6256;

function out(v: Voice): GainNode {
  return v.out as GainNode;
}

function ok(e: AudioEngine, hz: number): boolean {
  const sr = e.ac ? e.ac.sampleRate : 44100;
  return hz < Math.min(14000, sr * 0.45);
}

function cut(hz: number): number {
  return hz < 120 ? 120 : hz > 9000 ? 9000 : hz;
}

/**
 * Attack (linear), decay (linear) to sustain, hold until t0 + dur, exponential release. A note is
 * never shorter than its attack and decay. Returns the end time.
 */
export function adsr(p: AudioParam, t0: number, a: number, peak: number, d: number, sus: number, dur: number, r: number): number {
  const pk = peak > FLOOR * 2 ? peak : FLOOR * 2;
  const s = pk * sus > FLOOR * 2 ? pk * sus : FLOOR * 2;
  const ta = t0 + (a > 0.001 ? a : 0.001);
  const td = ta + (d > 0.001 ? d : 0.001);
  const th = t0 + dur > td ? t0 + dur : td;
  const rr = r > 0.01 ? r : 0.01;
  p.setValueAtTime(FLOOR, t0);
  p.linearRampToValueAtTime(pk, ta);
  p.linearRampToValueAtTime(s, td);
  p.setValueAtTime(s, th);
  p.exponentialRampToValueAtTime(FLOOR, th + rr);
  return th + rr;
}

/** Vibrato: a sine LFO (rate Hz, depth cents) that fades in after `delayS`, onto `detune`. */
function vibrato(e: AudioEngine, v: Voice, target: AudioParam, rate: number, cents: number, t0: number, t1: number, delayS: number): void {
  const g = (e.ac as AudioContext).createGain();
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0, t0 + delayS);
  g.gain.linearRampToValueAtTime(cents, t0 + delayS + 0.35);
  g.connect(target);
  e.osc(v, 'sine', rate, t0, t1, g);
}

// ---- pads -------------------------------------------------------------------------------------

const padWarm: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.5;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.55, a, 0.6, 0.8, dur, 1.6);
  const lp = e.filter('lowpass', cut(hz * (1.6 + 3 * bright)), 0.5, g);
  e.osc(v, 'sawtooth', hz, t0, end, lp, -7);
  e.osc(v, 'sawtooth', hz, t0, end, lp, 7);
  if (!lite) e.osc(v, 'triangle', hz * 0.5, t0, end, e.gain(lp, 0.6));
};

const padSoft: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.75;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.7, a, 0.5, 0.85, dur, 1.8);
  const lp = e.filter('lowpass', cut(hz * (2 + 3 * bright)), 0.4, g);
  e.osc(v, 'triangle', hz, t0, end, lp, -6);
  e.osc(v, 'triangle', hz, t0, end, lp, 6);
  if (!lite && ok(e, hz * 2)) e.osc(v, 'sine', hz * 2, t0, end, e.gain(lp, 0.18));
};

const padAir: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.8;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 1.1, a, 0.6, 0.8, dur, 2.2);
  e.osc(v, 'sine', hz, t0, end, g, -4);
  e.osc(v, 'sine', hz, t0, end, e.gain(g, 0.5), 5);
  if (!lite) {
    // Breath: a narrow band of noise around the third partial.
    const ng = e.gain(g, 0.5 + bright);
    e.noise(v, t0, end, e.filter('bandpass', cut(hz * 3), 6, ng));
  }
};

const padDark: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.55;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.9, a, 0.8, 0.75, dur, 2);
  const lp = e.filter('lowpass', cut(hz * (1.1 + 1.6 * bright)), 0.9, g);
  e.osc(v, 'sawtooth', hz, t0, end, lp, -5);
  if (!lite) e.osc(v, 'sawtooth', hz, t0, end, lp, 9);
  e.osc(v, 'sine', hz * 0.5, t0, end, e.gain(g, 0.45));
};

/** "Aah": two detuned saws through three vowel formants, with a slow vibrato. */
const padChoir: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 1.4;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.8, a, 0.6, 0.85, dur, 2);
  // The formant bank: the vowel's first two (three) resonances in parallel.
  const mix = (e.ac as AudioContext).createGain();
  mix.connect(e.filter('bandpass', 700, 4, g));
  mix.connect(e.filter('bandpass', 1150, 6, e.gain(g, 0.55 + 0.3 * bright)));
  if (!lite) mix.connect(e.filter('bandpass', 2700, 8, e.gain(g, 0.25 + 0.25 * bright)));
  const o1 = e.osc(v, 'sawtooth', hz, t0, end, mix, -8);
  if (!lite) {
    const o2 = e.osc(v, 'sawtooth', hz, t0, end, mix, 8);
    vibrato(e, v, o2.detune, 4.6, 9, t0, end, 0.3);
  }
  vibrato(e, v, o1.detune, 5.1, 10, t0, end, 0.4);
};

const padGlass: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.75;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.35, a, 0.9, 0.6, dur, 2.4);
  e.osc(v, 'sine', hz, t0, end, g);
  e.osc(v, 'sine', hz, t0, end, e.gain(g, 0.45), 6);
  if (ok(e, hz * 2)) e.osc(v, 'sine', hz * 2, t0, end, e.gain(g, 0.12 + 0.15 * bright));
  if (!lite && ok(e, hz * 3)) e.osc(v, 'sine', hz * 3, t0, end, e.gain(g, 0.05 + 0.08 * bright));
};

const padBrass: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.45;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.45, a, 0.5, 0.85, dur, 1.4);
  const lp = e.filter('lowpass', cut(hz * 1.2), 0.8, g);
  lp.frequency.setValueAtTime(cut(hz * 1.2), t0);
  lp.frequency.linearRampToValueAtTime(cut(hz * (2.2 + 2.5 * bright)), t0 + 0.6);
  e.osc(v, 'sawtooth', hz, t0, end, lp, -6);
  if (!lite) e.osc(v, 'sawtooth', hz, t0, end, lp, 6);
};

const padString: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.42;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.6, a, 0.4, 0.9, dur, 1.5);
  const lp = e.filter('lowpass', cut(hz * (2.5 + 4 * bright)), 0.6, g);
  const o1 = e.osc(v, 'sawtooth', hz, t0, end, lp, -10);
  e.osc(v, 'sawtooth', hz, t0, end, lp, 10);
  if (!lite) e.osc(v, 'sawtooth', hz, t0, end, lp, 0);
  vibrato(e, v, o1.detune, 5.4, 8, t0, end, 0.5);
};

// ---- basses -----------------------------------------------------------------------------------

const bassPluck: ScorePlayer = (e, v, hz, t0, dur, vel, bright) => {
  const a = vel * 0.6;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.006, a, 0.25, 0.45, dur, 0.12);
  const lp = e.filter('lowpass', cut(hz * 8), 0.9, g);
  lp.frequency.setValueAtTime(cut(hz * (6 + 4 * bright)), t0);
  lp.frequency.exponentialRampToValueAtTime(cut(hz * 2.2), t0 + 0.3);
  e.osc(v, 'triangle', hz, t0, end, lp);
  e.osc(v, 'sawtooth', hz, t0, end, e.gain(lp, 0.25));
  e.osc(v, 'sine', hz, t0, end, e.gain(g, 0.5));
};

const bassSub: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  const a = vel * 0.7;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.02, a, 0.2, 0.85, dur, 0.18);
  e.osc(v, 'sine', hz, t0, end, g);
  // Second and third harmonics so laptop and phone speakers hear the line (they drop the sub).
  e.osc(v, 'triangle', hz * 2, t0, end, e.gain(g, 0.28));
  e.osc(v, 'sine', hz * 3, t0, end, e.gain(g, 0.1));
};

/** Wendy's tuba: a round, slightly wobbly oom-pah. */
const tuba: ScorePlayer = (e, v, hz, t0, dur, vel, bright) => {
  const a = vel * 0.55;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.04, a, 0.15, 0.7, dur, 0.12);
  const lp = e.filter('lowpass', cut(hz * (2.6 + bright)), 1.2, g);
  const o = e.osc(v, 'sawtooth', hz, t0, end, lp);
  o.frequency.setValueAtTime(clampHz(hz * 0.97), t0);
  o.frequency.linearRampToValueAtTime(clampHz(hz), t0 + 0.05);
  e.osc(v, 'square', hz, t0, end, e.gain(lp, 0.3), 4);
  e.osc(v, 'sine', hz, t0, end, e.gain(g, 0.5));
  vibrato(e, v, o.detune, 6.2, 14, t0, end, 0.05);
};

// ---- keys, plucks, mallets --------------------------------------------------------------------

const nylon: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.55;
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t0, 0.004, a, 1.1 + 0.2 * dur);
  const lp = e.filter('lowpass', cut(hz * 6), 1.2, g);
  lp.frequency.setValueAtTime(cut(hz * (5 + 4 * bright)), t0);
  lp.frequency.exponentialRampToValueAtTime(cut(hz * 1.5), t0 + 0.45);
  e.osc(v, 'triangle', hz, t0, end, lp);
  e.osc(v, 'sawtooth', hz, t0, end, e.gain(lp, 0.22), 3);
  if (!lite) e.burst(v, t0, 'bandpass', cut(hz * 4), 2, 0.001, 0.06 * a, 0.015);
};

const kalimba: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.6;
  e.tone(v, 'sine', hz, t0, 0.002, a, 0.9);
  if (ok(e, hz * 5.4)) e.tone(v, 'sine', hz * 5.4, t0, 0.001, a * (0.12 + 0.12 * bright), 0.07);
  if (!lite) e.burst(v, t0, 'bandpass', cut(hz * 2), 3, 0.001, 0.08 * a, 0.012);
};

const felt: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.6;
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t0, 0.008, a, 1.4 + 0.3 * dur);
  const lp = e.filter('lowpass', cut(hz * (2 + 2.5 * bright)), 0.5, g);
  e.osc(v, 'triangle', hz, t0, end, lp);
  e.osc(v, 'sine', hz, t0, end, lp, 4);
  if (!lite && ok(e, hz * 2)) e.tone(v, 'sine', hz * 2, t0, 0.006, a * 0.12, 0.5);
  if (!lite) e.burst(v, t0, 'lowpass', 500, 0.7, 0.002, 0.06 * a, 0.03);
};

/** Electric piano: two-operator FM, the index falling from a bell-like strike to a round tone. */
const epiano: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.5;
  const ac = e.ac as AudioContext;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.004, a, 1.4, 0.25, dur, 0.5);
  const car = e.osc(v, 'sine', hz, t0, end, g);
  const idx = ac.createGain();
  idx.gain.setValueAtTime(hz * (0.9 + 1.2 * bright), t0);
  idx.gain.exponentialRampToValueAtTime(hz * 0.12, t0 + 0.9);
  idx.connect(car.frequency);
  e.osc(v, 'sine', hz, t0, end, idx);
  // The tine's ping.
  if (!lite && ok(e, hz * 14)) e.tone(v, 'sine', hz * 14, t0, 0.001, a * 0.05, 0.04);
};

const musicBox: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.5;
  e.tone(v, 'sine', hz, t0, 0.001, a, 1.4);
  if (ok(e, hz * 2.01)) e.tone(v, 'sine', hz * 2.01, t0, 0.001, a * 0.3, 0.7);
  if (!lite && ok(e, hz * 4.2)) e.tone(v, 'sine', hz * 4.2, t0, 0.001, a * (0.06 + 0.1 * bright), 0.18);
};

const celesta: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.55;
  e.tone(v, 'sine', hz, t0, 0.002, a, 1.0);
  if (ok(e, hz * 2)) e.tone(v, 'sine', hz * 2, t0, 0.002, a * 0.2, 0.5);
  if (!lite && ok(e, hz * 4)) e.tone(v, 'sine', hz * 4, t0, 0.001, a * (0.05 + 0.08 * bright), 0.12);
  if (!lite) e.burst(v, t0, 'highpass', 3000, 0.7, 0.001, 0.03 * a, 0.01);
};

const glock: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.45;
  e.tone(v, 'sine', hz, t0, 0.001, a, 1.3);
  if (ok(e, hz * 2.76)) e.tone(v, 'sine', hz * 2.76, t0, 0.001, a * (0.15 + 0.1 * bright), 0.35);
  if (!lite && ok(e, hz * 5.4)) e.tone(v, 'sine', hz * 5.4, t0, 0.001, a * 0.06, 0.12);
};

const pluckSynth: ScorePlayer = (e, v, hz, t0, dur, vel, bright) => {
  const a = vel * loudness(hz) * 0.42;
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t0, 0.003, a, 0.32 + 0.4 * dur);
  const lp = e.filter('lowpass', cut(hz * 8), 2.2, g);
  lp.frequency.setValueAtTime(cut(hz * (4 + 6 * bright)), t0);
  lp.frequency.exponentialRampToValueAtTime(cut(hz * 1.2), t0 + 0.25);
  e.osc(v, 'sawtooth', hz, t0, end, lp, -4);
  e.osc(v, 'square', hz, t0, end, e.gain(lp, 0.4), 4);
};

const harp: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.6;
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t0, 0.003, a, 1.5);
  const lp = e.filter('lowpass', cut(hz * (3 + 4 * bright)), 0.7, g);
  lp.frequency.setValueAtTime(cut(hz * (4 + 5 * bright)), t0);
  lp.frequency.exponentialRampToValueAtTime(cut(hz * 2), t0 + 0.6);
  e.osc(v, 'triangle', hz, t0, end, lp);
  if (!lite && ok(e, hz * 2)) e.osc(v, 'sine', hz * 2, t0, end, e.gain(lp, 0.25));
};

// ---- leads (the motif) ------------------------------------------------------------------------

const whistle: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.42;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.05, a, 0.1, 0.85, dur, 0.12);
  const o = e.osc(v, 'sine', hz, t0, end, g);
  // A small scoop up into the note.
  o.detune.setValueAtTime(-35, t0);
  o.detune.linearRampToValueAtTime(0, t0 + 0.06);
  vibrato(e, v, o.frequency, 5.6, hz * 0.008, t0, end, 0.18);
  if (!lite) {
    const ng = e.gain(g, 0.12 + 0.1 * bright);
    e.noise(v, t0, end, e.filter('bandpass', cut(hz * 2), 8, ng));
  }
};

const ocarina: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.45;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.04, a, 0.12, 0.8, dur, 0.15);
  const o = e.osc(v, 'sine', hz, t0, end, g);
  if (ok(e, hz * 3)) e.osc(v, 'sine', hz * 3, t0, end, e.gain(g, 0.06 + 0.05 * bright));
  vibrato(e, v, o.frequency, 5, hz * 0.006, t0, end, 0.25);
  if (!lite) {
    const ng = e.gain(g, 0.18);
    e.noise(v, t0, end, e.filter('bandpass', cut(hz * 1.5), 5, ng));
  }
};

const flute: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.42;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.07, a, 0.15, 0.85, dur, 0.18);
  const o = e.osc(v, 'sine', hz, t0, end, g);
  e.osc(v, 'triangle', hz, t0, end, e.gain(g, 0.25 + 0.2 * bright));
  vibrato(e, v, o.frequency, 5.2, hz * 0.007, t0, end, 0.22);
  if (!lite) {
    const ng = e.gain(g, 0.2);
    e.noise(v, t0, end, e.filter('bandpass', cut(hz), 3, ng));
  }
};

const horn: ScorePlayer = (e, v, hz, t0, dur, vel, bright, lite) => {
  const a = vel * loudness(hz) * 0.36;
  const g = e.gain(out(v), 0);
  const end = adsr(g.gain, t0, 0.09, a, 0.2, 0.8, dur, 0.25);
  const lp = e.filter('lowpass', cut(hz * 1.4), 0.8, g);
  lp.frequency.setValueAtTime(cut(hz * 1.4), t0);
  lp.frequency.linearRampToValueAtTime(cut(hz * (2.6 + 2 * bright)), t0 + 0.12);
  const o = e.osc(v, 'sawtooth', hz, t0, end, lp, -4);
  if (!lite) e.osc(v, 'sawtooth', hz, t0, end, lp, 5);
  e.osc(v, 'sine', hz, t0, end, e.gain(g, 0.3));
  vibrato(e, v, o.detune, 5, 8, t0, end, 0.3);
};

// ---- drums (hz = midiHz(60) unless a cue retunes them) ----------------------------------------

/** Pitch factor of a drum from its note (the heartbeat plays the kick at 40 and 38). */
export function drumRate(hz: number): number {
  return Math.cbrt(hz / C4);
}

const kick: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  const r = drumRate(hz);
  const a = vel * 0.75;
  const base = 52 * r;
  e.tone(v, 'sine', base * 2.6, t0, 0.002, a, 0.28, undefined, base, 0.09);
  e.tone(v, 'triangle', base * 2, t0, 0.002, a * 0.25, 0.07);
  e.burst(v, t0, 'bandpass', 1400, 1, 0.001, a * 0.05, 0.008);
};

const shaker: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  e.burst(v, t0, 'highpass', 6500, 0.7, 0.012, vel * 0.16, 0.05);
};

const hat: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  e.burst(v, t0, 'highpass', 8500, 0.8, 0.001, vel * 0.14, 0.035);
};

const brush: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  e.burst(v, t0, 'bandpass', 3200, 0.6, 0.02, vel * 0.14, 0.12);
};

const rim: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  e.tone(v, 'triangle', 1750, t0, 0.001, vel * 0.18, 0.03);
  e.burst(v, t0, 'bandpass', 2600, 2, 0.001, vel * 0.1, 0.02);
};

const wood: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  e.tone(v, 'sine', 980, t0, 0.001, vel * 0.26, 0.06);
  e.tone(v, 'sine', 2850, t0, 0.001, vel * 0.06, 0.02);
};

const hand: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  const r = drumRate(hz);
  e.tone(v, 'sine', 230 * r, t0, 0.002, vel * 0.32, 0.2, undefined, 190 * r, 0.05);
  e.burst(v, t0, 'bandpass', 1100, 1.2, 0.001, vel * 0.08, 0.025);
};

const tom: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  const r = drumRate(hz);
  e.tone(v, 'sine', 120 * r, t0, 0.003, vel * 0.42, 0.38, undefined, 82 * r, 0.12);
  e.burst(v, t0, 'lowpass', 900, 0.8, 0.001, vel * 0.05, 0.03);
};

const taiko: ScorePlayer = (e, v, hz, t0, dur, vel) => {
  const r = drumRate(hz);
  e.tone(v, 'sine', 78 * r, t0, 0.004, vel * 0.62, 0.75, undefined, 52 * r, 0.18);
  e.tone(v, 'triangle', 150 * r, t0, 0.002, vel * 0.12, 0.12);
  e.burst(v, t0, 'lowpass', 320, 0.7, 0.003, vel * 0.22, 0.28, undefined, 0, true);
};

export const PLAYERS: Readonly<Record<InstId, ScorePlayer>> = {
  padWarm,
  padSoft,
  padAir,
  padDark,
  padChoir,
  padGlass,
  padBrass,
  padString,
  bassPluck,
  bassSub,
  tuba,
  nylon,
  kalimba,
  felt,
  epiano,
  musicBox,
  celesta,
  glock,
  pluckSynth,
  harp,
  whistle,
  ocarina,
  flute,
  horn,
  kick,
  shaker,
  hat,
  brush,
  rim,
  wood,
  hand,
  tom,
  taiko,
};

/**
 * Per-instrument level trim (velocity multiplier). Calibrated with `__dh.scoreInstruments()`
 * (src/audio/dev/scoreRender.ts instrumentLevels): one note at velocity 1, raw, measured as its
 * loudest 100 ms RMS, brought to -12 dBFS (at most x20), then a musical offset: pads -4 dB (they
 * hold and stack 3-4 voices), shaker, hat, brush and rim -6 dB (bright, they cut through), wood
 * block -3 dB. The themes' velocities then set the balance (themes.ts). Re-run the calibration
 * after changing a recipe's level.
 */
export const INST_TRIM: Readonly<Record<InstId, number>> = {
  padWarm: 0.355,
  padSoft: 0.193,
  padAir: 0.202,
  padDark: 0.305,
  padChoir: 0.432,
  padGlass: 0.279,
  padBrass: 0.380,
  padString: 0.288,
  bassPluck: 0.457,
  bassSub: 0.525,
  tuba: 0.495,
  nylon: 0.933,
  kalimba: 0.966,
  felt: 0.407,
  epiano: 0.624,
  musicBox: 0.989,
  celesta: 1.012,
  glock: 1.148,
  pluckSynth: 1.445,
  harp: 0.881,
  whistle: 0.966,
  ocarina: 0.902,
  flute: 0.733,
  horn: 1.096,
  kick: 1.148,
  shaker: 5.129,
  hat: 10.024,
  brush: 7.762,
  rim: 7.762,
  wood: 4.624,
  hand: 3.090,
  tom: 1.758,
  taiko: 0.912,
};

/** Drums: fixed recipes, baked once into buffers (score.ts) and replayed as one source each. */
export const DRUMS: readonly InstId[] = ['kick', 'shaker', 'hat', 'brush', 'rim', 'wood', 'hand', 'tom', 'taiko'];

export function isDrum(id: InstId): boolean {
  return DRUMS.indexOf(id) >= 0;
}

/** Sustained instruments (their notes hold for the event's length); the rest decay on their own. */
export function sustains(id: InstId): boolean {
  return id.startsWith('pad') || id === 'bassPluck' || id === 'bassSub' || id === 'tuba' || id === 'whistle' || id === 'ocarina' || id === 'flute' || id === 'horn' || id === 'epiano';
}
