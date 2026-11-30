/**
 * Lane D. Synthesized timbres for the Singing Hole (SPEC §14): one per layer.
 *   Topsoil marimba (wood), Clay soft pluck, Stone bell (FM), Basalt low mallet, Crystal glass,
 *   Magma warm brass-like synth, Void airy pad. Plus the sparkle layer and small chime helpers.
 * Each player adds its nodes to an existing voice and returns nothing; the voice tracks its end.
 */
import type { AudioEngine, Voice } from './engine';
import { clampHz, perc, swell } from './engine';
import { midiHz, type TimbreId } from './singing';

export type NotePlayer = (e: AudioEngine, v: Voice, hz: number, t0: number, vel: number) => void;

/** Gentle loudness compensation: high notes are perceived louder. */
export function loudness(hz: number): number {
  return hz <= 500 ? 1 : Math.pow(500 / hz, 0.35);
}

function out(v: Voice): GainNode {
  return v.out as GainNode;
}

/** Partial only if it stays well under Nyquist and audible range. */
function ok(e: AudioEngine, hz: number): boolean {
  const sr = e.ac ? e.ac.sampleRate : 44100;
  return hz < Math.min(14000, sr * 0.45);
}

const marimba: NotePlayer = (e, v, hz, t0, vel) => {
  const a = vel * loudness(hz);
  e.tone(v, 'sine', hz, t0, 0.002, 0.7 * a, 0.55);
  if (ok(e, hz * 4)) e.tone(v, 'sine', hz * 4, t0, 0.001, 0.2 * a, 0.08);
  if (ok(e, hz * 9.9)) e.tone(v, 'sine', hz * 9.9, t0, 0.001, 0.05 * a, 0.025);
  e.burst(v, t0, 'bandpass', hz * 3, 1.4, 0.001, 0.12 * a, 0.018);
};

const pluck: NotePlayer = (e, v, hz, t0, vel) => {
  const a = vel * loudness(hz);
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t0, 0.003, 0.6 * a, 0.7);
  const lp = e.filter('lowpass', Math.min(hz * 8, 7000), 1.6, g);
  lp.frequency.setValueAtTime(clampHz(Math.min(hz * 8, 7000)), t0);
  lp.frequency.exponentialRampToValueAtTime(clampHz(hz * 1.6), t0 + 0.28);
  e.osc(v, 'triangle', hz, t0, end, lp);
  e.osc(v, 'sawtooth', hz, t0, end, e.gain(lp, 0.18), 5);
  e.burst(v, t0, 'highpass', 2500, 0.7, 0.001, 0.05 * a, 0.012);
};

const bell: NotePlayer = (e, v, hz, t0, vel) => {
  const a = vel * loudness(hz);
  const ac = e.ac as AudioContext;
  const g = e.gain(out(v), 0);
  const end = perc(g.gain, t0, 0.002, 0.42 * a, 1.9);
  const car = e.osc(v, 'sine', hz, t0, end, g);
  // FM: inharmonic modulator, index decaying from bright to pure.
  const modHz = hz * 1.4;
  const idx = ac.createGain();
  idx.gain.setValueAtTime(modHz * 2.4, t0);
  idx.gain.exponentialRampToValueAtTime(modHz * 0.15, t0 + 1.2);
  idx.connect(car.frequency);
  e.osc(v, 'sine', modHz, t0, end, idx);
  if (ok(e, hz * 2.76)) e.tone(v, 'sine', hz * 2.76, t0, 0.002, 0.08 * a, 0.6);
};

const mallet: NotePlayer = (e, v, hz, t0, vel) => {
  const a = vel * loudness(hz);
  e.tone(v, 'sine', hz * 1.06, t0, 0.003, 0.85 * a, 0.8, undefined, hz, 0.04);
  e.tone(v, 'sine', hz * 2, t0, 0.002, 0.3 * a, 0.25);
  e.tone(v, 'triangle', hz * 3.01, t0, 0.002, 0.1 * a, 0.08);
  e.burst(v, t0, 'lowpass', 900, 0.8, 0.001, 0.22 * a, 0.035);
};

const glass: NotePlayer = (e, v, hz, t0, vel) => {
  const a = vel * loudness(hz);
  e.tone(v, 'sine', hz, t0, 0.004, 0.45 * a, 1.6);
  e.tone(v, 'sine', hz, t0, 0.006, 0.22 * a, 1.4, undefined, 0, 0, 7);
  if (ok(e, hz * 2)) e.tone(v, 'sine', hz * 2, t0, 0.003, 0.14 * a, 0.9);
  if (ok(e, hz * 5.04)) e.tone(v, 'sine', hz * 5.04, t0, 0.002, 0.06 * a, 0.22);
};

const brass: NotePlayer = (e, v, hz, t0, vel) => {
  const a = vel * loudness(hz);
  const g = e.gain(out(v), 0);
  const end = swell(g.gain, t0, 0.035, 0.32 * a, 0.12, 0.6);
  const lp = e.filter('lowpass', hz * 1.2, 1.1, g);
  lp.frequency.setValueAtTime(clampHz(hz * 1.2), t0);
  lp.frequency.linearRampToValueAtTime(clampHz(Math.min(hz * 7, 5000)), t0 + 0.06);
  lp.frequency.exponentialRampToValueAtTime(clampHz(hz * 2.6), t0 + 0.45);
  e.osc(v, 'sawtooth', hz, t0, end, lp, -6);
  e.osc(v, 'sawtooth', hz, t0, end, lp, 6);
  e.osc(v, 'sine', hz / 2, t0, end, e.gain(g, 0.35));
};

const pad: NotePlayer = (e, v, hz, t0, vel) => {
  const a = vel * loudness(hz);
  const g = e.gain(out(v), 0);
  const end = swell(g.gain, t0, 0.16, 0.3 * a, 0.1, 1.7);
  const lp = e.filter('lowpass', Math.min(hz * 5, 3200), 0.7, g);
  e.osc(v, 'triangle', hz, t0, end, lp, -9);
  e.osc(v, 'triangle', hz, t0, end, lp, 9);
  e.osc(v, 'sine', hz * 2, t0, end, e.gain(lp, 0.25));
  // Breath of air around the note.
  const ag = e.gain(out(v), 0);
  swell(ag.gain, t0, 0.2, 0.045 * a, 0.05, 1.2);
  e.noise(v, t0, end, e.filter('bandpass', Math.min(hz * 4, 6000), 0.9, ag));
};

export const TIMBRES: Readonly<Record<TimbreId, NotePlayer>> = { marimba, pluck, bell, mallet, glass, brass, pad };

export function playNote(e: AudioEngine, v: Voice, timbre: TimbreId, midi: number, t0: number, vel: number): void {
  TIMBRES[timbre](e, v, midiHz(midi), t0, vel);
}

/**
 * Sparkle layer (higher rarity): `count` quick sine glints rising from two octaves above `midi`
 * through the major pentatonic, 45 ms apart.
 */
const SPARKLE_STEPS: readonly number[] = [0, 2, 4, 7, 9];

export function sparkle(e: AudioEngine, v: Voice, midi: number, count: number, t0: number, vel: number): void {
  for (let i = 0; i < count; i++) {
    const m = midi + 24 + SPARKLE_STEPS[i % 5] + 12 * Math.floor(i / 5);
    const hz = midiHz(m > 108 ? 108 - ((m - 108) % 12) : m);
    const t = t0 + 0.03 + i * 0.045;
    e.tone(v, 'sine', hz, t, 0.002, 0.11 * vel * loudness(hz) * (1 - i * 0.05), 0.2);
  }
}

/** Short bright chime (sine + bell partial). */
export function chime(e: AudioEngine, v: Voice, midi: number, t0: number, peak: number, decay: number): void {
  const hz = midiHz(midi);
  const a = peak * loudness(hz);
  e.tone(v, 'sine', hz, t0, 0.002, a, decay);
  if (ok(e, hz * 2.76)) e.tone(v, 'sine', hz * 2.76, t0, 0.002, a * 0.25, decay * 0.35);
  if (ok(e, hz * 2)) e.tone(v, 'sine', hz * 2, t0, 0.002, a * 0.2, decay * 0.5);
}

/** Bright coin "ting" (two partials a fifth apart). */
export function coin(e: AudioEngine, v: Voice, hz: number, t0: number, peak: number): void {
  e.tone(v, 'sine', hz, t0, 0.001, peak, 0.14);
  e.tone(v, 'sine', hz * 1.5, t0 + 0.004, 0.001, peak * 0.6, 0.1);
}

/**
 * Warm brass-ish fanfare note (used by stings). Mix pass: 0.26 -> 0.32 (+1.8 dB). The certificate
 * fanfare landed level with a single ore note; it should clearly top them.
 */
export function horn(e: AudioEngine, v: Voice, midi: number, t0: number, vel: number, holdS: number): void {
  const hz = midiHz(midi);
  const a = vel * loudness(hz);
  const g = e.gain(out(v), 0);
  const end = swell(g.gain, t0, 0.03, 0.32 * a, holdS, 0.45);
  const lp = e.filter('lowpass', hz * 1.5, 1, g);
  lp.frequency.setValueAtTime(clampHz(hz * 1.5), t0);
  lp.frequency.linearRampToValueAtTime(clampHz(Math.min(hz * 6, 5000)), t0 + 0.05);
  lp.frequency.exponentialRampToValueAtTime(clampHz(hz * 3), t0 + 0.05 + holdS + 0.2);
  e.osc(v, 'sawtooth', hz, t0, end, lp, -5);
  e.osc(v, 'square', hz, t0, end, e.gain(lp, 0.35), 5);
}
