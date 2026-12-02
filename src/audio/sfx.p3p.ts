/**
 * Roadmap Phase 3, lane P sound recipes (played from audio.ts under `[P3-P audio]`). WebAudio
 * synthesis only, built from the shared instruments, one voice per sound event (null = silent).
 *  - Temple chimes sing in the Singing Hole's Crystal key (E major pentatonic, glass timbre): note
 *    0..3 = scale steps 0, 2, 3, 5 (E, G#, B, E an octave up), so the solved order is a rising arpeggio.
 *    A wrong note is a dull, slightly flat clunk that falls; the solve rings the four notes as a chord.
 *  - Mother Lode: a deep rumble under a Mythic sparkle when the geode appears; a fanfare with coins
 *    for a win; a soft falling pair when the nemesis takes it.
 *  - Pet merge: three notes folding into one, with a sparkle per star. Snacks: a crunchy pluck pair.
 */
import { LAYER } from '../core/ids';
import { BUS, PRIO, type AudioEngine, type Voice } from './engine';
import { chime, coin, horn, playNote, sparkle } from './instruments';
import { musicOf, stepMidi } from './singing';

/** Crystal-scale steps of the four chime notes (low to high). */
export const CHIME_STEPS: readonly number[] = [0, 2, 3, 5];

/** MIDI note of temple chime `note` (0..3; clamped). */
export function chimeMidi(note: number): number {
  const i = note < 0 ? 0 : note >= CHIME_STEPS.length ? CHIME_STEPS.length - 1 : note | 0;
  return stepMidi(musicOf(LAYER.Crystal), CHIME_STEPS[i]);
}

/** A temple chime struck ('temple:chime'): its note, bright when right, a falling clunk when wrong. */
export function templeChime(e: AudioEngine, note: number, ok: boolean): Voice | null {
  const v = e.voice(BUS.music, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const midi = chimeMidi(note);
  if (ok) {
    playNote(e, v, 'glass', midi, t, 0.75);
    chime(e, v, midi + 12, t + 0.01, 0.22, 1.1);
    return v;
  }
  // Wrong note: the chime's own pitch, damped and pulled flat, then a short fall (the reset).
  playNote(e, v, 'mallet', midi - 1, t, 0.55);
  e.tone(v, 'triangle', 196, t + 0.08, 0.004, 0.12, 0.28, undefined, 130, 0.25);
  return v;
}

/** The temple opens ('temple:solved'): the four notes rising, then together, with a sparkle. */
export function templeSolved(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  for (let i = 0; i < CHIME_STEPS.length; i++) chime(e, v, chimeMidi(i) + 12, t + i * 0.09, 0.32, 0.9);
  const at = t + CHIME_STEPS.length * 0.09 + 0.05;
  for (let i = 0; i < CHIME_STEPS.length; i++) playNote(e, v, 'glass', chimeMidi(i), at, 0.55);
  playNote(e, v, 'pad', chimeMidi(0) - 12, at, 0.6);
  sparkle(e, v, chimeMidi(3), 6, at + 0.1, 0.9);
  return v;
}

/** A Mother Lode geode appears ('lode:spawned'): a deep rumble, two rising horns, a Mythic glint. */
export function lodeSpawned(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  e.burst(v, t, 'lowpass', 220, 0.9, 0.05, 0.22, 0.9, undefined, 90, true);
  e.tone(v, 'sine', 55, t, 0.05, 0.2, 0.8, undefined, 45, 0.7);
  horn(e, v, 62, t + 0.12, 0.65, 0.08);
  horn(e, v, 69, t + 0.3, 0.7, 0.35);
  sparkle(e, v, 81, 5, t + 0.45, 0.85);
  return v;
}

/** The Mother Lode win fanfare (G major arpeggio up to B). */
const LODE_FANFARE: readonly number[] = [67, 71, 74, 79, 83];

/** The race ends ('lode:ended'): a fanfare with coins for the player, a soft falling pair for the nemesis. */
export function lodeEnded(e: AudioEngine, byPlayer: boolean): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  if (byPlayer) {
    const n = LODE_FANFARE.length;
    for (let i = 0; i < n; i++) horn(e, v, LODE_FANFARE[i], t + i * 0.08, 0.72, i === n - 1 ? 0.55 : 0.04);
    for (let i = 0; i < 8; i++) coin(e, v, 1800 + e.rng.next() * 1400, t + 0.3 + i * 0.07, 0.06);
    sparkle(e, v, 83, 7, t + 0.42, 0.9);
    return v;
  }
  horn(e, v, 64, t, 0.45, 0.12);
  horn(e, v, 59, t + 0.22, 0.4, 0.4);
  return v;
}

/** Pets merged ('pet:merged'): three notes folding into one, a glint per star. */
export function petMerged(e: AudioEngine, stars: number): Voice | null {
  const v = e.voice(BUS.music, PRIO.sting, e.t0());
  if (!v) return null;
  const t = v.start;
  playNote(e, v, 'bell', 67, t, 0.5);
  playNote(e, v, 'bell', 71, t + 0.07, 0.5);
  playNote(e, v, 'bell', 74, t + 0.14, 0.55);
  chime(e, v, 79, t + 0.26, 0.34, 1);
  sparkle(e, v, 79, Math.min(9, 2 + 2 * Math.max(1, stars | 0)), t + 0.3, 0.85);
  return v;
}

/** Snacks found ('snack:found'): a crunchy pluck pair. */
export function snackFound(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.mid, e.t0());
  if (!v) return null;
  const t = v.start;
  e.burst(v, t, 'bandpass', 2600, 1.4, 0.002, 0.1, 0.06);
  e.burst(v, t + 0.11, 'bandpass', 2100, 1.4, 0.002, 0.1, 0.07);
  playNote(e, v, 'pluck', 72, t + 0.05, 0.5);
  playNote(e, v, 'pluck', 76, t + 0.17, 0.55);
  return v;
}
