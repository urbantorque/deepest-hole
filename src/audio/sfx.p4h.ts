/**
 * Roadmap Phase 4 (lane H) hatch sounds, played from audio.ts under `[P4-H audio]` on the hatch
 * overlay's own timeline ('hatch:stage', 'hatch:reveal'), replacing the old fixed-time
 * sfx.eggCrack (CUT_CORNERS #8). Same synthesis and levels as that recipe, cut into its parts:
 *  - eggWobble ('egg'): three soft taps as the egg settles and wobbles;
 *  - rarityStep ('step'): one beat of the rarity build-up, a chime rising a major arpeggio from
 *    Common to Legendary over a soft swell, with a sparkle from Rare up;
 *  - shellCrack ('crack') and shellBurst ('hatch:reveal', with sfx.hatchFanfare).
 * One voice per sound (null = silent: no context, muted, or the voice cap).
 */
import { BUS, PRIO, type AudioEngine, type Voice } from './engine';
import { chime, sparkle } from './instruments';

/** MIDI note of each build-up step, Common..Legendary (G major arpeggio up to B5). */
export const STEP_MIDI: readonly number[] = [67, 71, 74, 79, 83];

export function stepMidi(step: number): number {
  const i = step < 0 ? 0 : step >= STEP_MIDI.length ? STEP_MIDI.length - 1 : step | 0;
  return STEP_MIDI[i];
}

/** The egg settles on the pedestal and starts to wobble. */
export function eggWobble(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  for (let i = 0; i < 3; i++) {
    const tk = t + 0.12 + i * 0.24;
    e.tone(v, 'sine', 520 + i * 40, tk, 0.002, 0.07 + 0.03 * i, 0.05);
    e.burst(v, tk, 'bandpass', 2200, 2, 0.001, 0.05 + 0.02 * i, 0.02);
  }
  return v;
}

/** One beat of the rarity build-up (step 0 = Common .. 4 = Legendary): higher and brighter each time. */
export function rarityStep(e: AudioEngine, step: number): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const t = v.start;
  const s = step < 0 ? 0 : step > 4 ? 4 : step | 0;
  const midi = stepMidi(s);
  // A soft swell under the note (the light rising), then the chime on the beat.
  e.burst(v, t, 'bandpass', 900 + 260 * s, 1.1, 0.06, 0.05 + 0.012 * s, 0.22, undefined, 2400 + 500 * s);
  chime(e, v, midi, t + 0.04, 0.16 + 0.02 * s, 0.7 + 0.1 * s);
  if (s >= 2) sparkle(e, v, midi, s, t + 0.08, 0.55 + 0.1 * s);
  return v;
}

/** The shell cracks (after the last beat). */
export function shellCrack(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const c = v.start;
  e.burst(v, c, 'highpass', 1800, 0.8, 0.001, 0.22, 0.09);
  for (let k = 0; k < 4; k++) e.burst(v, c + 0.02 + k * 0.025, 'bandpass', 3000 + k * 300, 2, 0.001, 0.08, 0.015);
  return v;
}

/** The shell bursts open (the reveal; the fanfare plays with it). */
export function shellBurst(e: AudioEngine): Voice | null {
  const v = e.voice(BUS.sfx, PRIO.high, e.t0());
  if (!v) return null;
  const p = v.start;
  e.burst(v, p, 'lowpass', 2400, 0.8, 0.002, 0.3, 0.16, undefined, 400);
  e.tone(v, 'sine', 520, p, 0.002, 0.2, 0.15, undefined, 160, 0.12);
  return v;
}
