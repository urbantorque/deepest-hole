/**
 * Roadmap Phase 6 (the Deep Score). Pure music theory for the adaptive soundtrack: chords, voice
 * leading, the shared pentatonic motif, snapping the Singing Hole's ore notes onto the playing chord,
 * and the beat grid they can land on. No WebAudio; nothing here allocates after module load except
 * where a function says it fills a caller-owned array.
 */
import { SCALES, type ScaleMode } from '../singing';

/** Chord qualities as semitone intervals above the chord root (ascending, root first). */
export const QUALITY = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  maj7: [0, 4, 7, 11],
  min7: [0, 3, 7, 10],
  dom7: [0, 4, 7, 10],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  maj9: [0, 4, 7, 11, 14],
  min9: [0, 3, 7, 10, 14],
  six: [0, 4, 7, 9],
  sus47: [0, 5, 7, 10],
} as const satisfies Record<string, readonly number[]>;
export type Quality = keyof typeof QUALITY;

/** One chord of a progression, relative to the theme's key root. */
export interface Chord {
  /** Chord root, semitones above the key root (0..11). */
  readonly root: number;
  readonly q: Quality;
  /** Slash bass, semitones above the key root (omitted = the chord root). */
  readonly bass?: number;
  /** Length in bars. */
  readonly bars: number;
}

export function mod12(n: number): number {
  const m = n % 12;
  return m < 0 ? m + 12 : m;
}

/** Pitch classes of `chord` in key `keyRoot` (MIDI of the tonic), written into `out` (returned). */
export function chordPcs(chord: Chord, keyRoot: number, out: number[]): number[] {
  out.length = 0;
  const iv = QUALITY[chord.q];
  for (let i = 0; i < iv.length; i++) out.push(mod12(keyRoot + chord.root + iv[i]));
  return out;
}

/** True when MIDI note `midi` is one of the pitch classes in `pcs`. */
export function isChordTone(midi: number, pcs: readonly number[]): boolean {
  const pc = mod12(midi);
  for (let i = 0; i < pcs.length; i++) if (pcs[i] === pc) return true;
  return false;
}

/**
 * The Singing Hole plays along: a note that is not in the playing chord moves to the nearest chord
 * tone, up first (so a climbing phrase keeps climbing), at most `maxUp` semitones up or `maxDown`
 * down. A note that is already a chord tone, or has none close enough, stays.
 */
export function snapToChord(midi: number, pcs: readonly number[], maxUp = 2, maxDown = 1): number {
  if (pcs.length === 0 || isChordTone(midi, pcs)) return midi;
  for (let d = 1; d <= maxUp; d++) if (isChordTone(midi + d, pcs)) return midi + d;
  for (let d = 1; d <= maxDown; d++) if (isChordTone(midi - d, pcs)) return midi - d;
  return midi;
}

/** The chord root nearest to `midi` (the cadence resolves to the chord that is playing). */
export function nearestRoot(midi: number, chord: Chord, keyRoot: number): number {
  const pc = mod12(keyRoot + chord.root);
  const base = midi - mod12(midi - pc);
  return midi - base > 6 ? base + 12 : base;
}

/**
 * Land a note on the beat grid: the next grid line at or after `t` when it is at most `maxDelayS`
 * away, else `t` unchanged (a late note is worse than an off-grid one). `origin` is any downbeat.
 */
export function quantize(t: number, origin: number, gridS: number, maxDelayS: number): number {
  if (!(gridS > 0)) return t;
  const k = Math.ceil((t - origin) / gridS - 1e-9);
  const g = origin + k * gridS;
  return g - t <= maxDelayS ? (g > t ? g : t) : t;
}

const VOICE_TMP: number[] = [];
const VOICE_BEST: number[] = [];

/**
 * Voice `chord` as `count` notes around `center` (MIDI), moving as little as possible from `prev`
 * (the last voicing; empty = none yet). Triads double their root to fill four voices; ninths keep
 * their colour notes. Writes ascending MIDI notes into `out` and returns it.
 */
export function voiceChord(chord: Chord, keyRoot: number, center: number, count: number, prev: readonly number[], out: number[]): number[] {
  const iv = QUALITY[chord.q];
  const root = keyRoot + chord.root;
  let bestCost = Infinity;
  VOICE_BEST.length = 0;
  const n = count < 1 ? 1 : count;
  // Each inversion: start the stack on tone `inv` at the first octave at or above center - 7.
  for (let inv = 0; inv < iv.length; inv++) {
    VOICE_TMP.length = 0;
    let lo = root + iv[inv];
    while (lo < center - 7) lo += 12;
    while (lo >= center + 5) lo -= 12;
    let last = lo;
    VOICE_TMP.push(lo);
    for (let k = 1; k < n; k++) {
      const pc = mod12(root + iv[(inv + k) % iv.length]);
      let note = last + 1;
      while (mod12(note) !== pc) note++;
      VOICE_TMP.push(note);
      last = note;
    }
    let cost = 0;
    if (prev.length === n) for (let k = 0; k < n; k++) cost += Math.abs(VOICE_TMP[k] - prev[k]);
    let mean = 0;
    for (let k = 0; k < n; k++) mean += VOICE_TMP[k];
    mean /= n;
    cost += Math.abs(mean - center) * (prev.length === n ? 0.5 : 2);
    if (cost < bestCost) {
      bestCost = cost;
      VOICE_BEST.length = 0;
      for (let k = 0; k < n; k++) VOICE_BEST.push(VOICE_TMP[k]);
    }
  }
  out.length = 0;
  for (let k = 0; k < VOICE_BEST.length; k++) out.push(VOICE_BEST[k]);
  return out;
}

/** MIDI note of pentatonic step `step` (0 = tonic, negative = below) in `mode` from `root`. */
export function pentMidi(root: number, mode: ScaleMode, step: number): number {
  const s = Math.floor(step);
  const oct = Math.floor(s / 5);
  const idx = s - oct * 5;
  return root + 12 * oct + SCALES[mode][idx];
}

/**
 * The Deep Score's motif: one four-bar tune that every place restates in its own key, mode and
 * instrument. [beat offset from the phrase start, pentatonic step, length in beats]. Bars 1-4 ask
 * (ending on the second step), bars 5-8 answer (ending on the tonic).
 */
export const MOTIF_44: readonly (readonly [number, number, number])[] = [
  [0, -2, 1], [1, 0, 0.5], [1.5, 1, 0.5], [2, 2, 2],
  [4, 1, 1], [5, 0, 0.5], [5.5, -1, 0.5], [6, 0, 2],
  [8, -2, 1], [9, 0, 0.5], [9.5, 1, 0.5], [10, 2, 1], [11, 3, 1],
  [12, 4, 1.5], [13.5, 3, 0.5], [14, 2, 1], [15, 1, 1],
  // The answer.
  [16, -2, 1], [17, 0, 0.5], [17.5, 1, 0.5], [18, 2, 2],
  [20, 1, 1], [21, 0, 0.5], [21.5, -1, 0.5], [22, 0, 2],
  [24, -2, 1], [25, 0, 0.5], [25.5, 1, 0.5], [26, 2, 1], [27, 3, 1],
  [28, 2, 1], [29, 1, 0.5], [29.5, 0, 0.5], [30, 0, 2],
];

/**
 * The same tune as a waltz (3/4) for Gerald's lullaby: each 4/4 bar of the motif becomes two 3/4
 * bars, the long notes stretched over the bar line. 16 bars of 3 beats.
 */
export const MOTIF_34: readonly (readonly [number, number, number])[] = [
  [0, -2, 2], [2, 0, 1], [3, 1, 1], [4, 2, 2],
  [6, 1, 2], [8, 0, 1], [9, -1, 1], [10, 0, 2],
  [12, -2, 2], [14, 0, 1], [15, 1, 1], [16, 2, 1], [17, 3, 1],
  [18, 4, 2.5], [20.5, 3, 0.5], [21, 2, 1.5], [22.5, 1, 1.5],
  [24, -2, 2], [26, 0, 1], [27, 1, 1], [28, 2, 2],
  [30, 1, 2], [32, 0, 1], [33, -1, 1], [34, 0, 2],
  [36, -2, 2], [38, 0, 1], [39, 1, 1], [40, 2, 1], [41, 3, 1],
  [42, 2, 1.5], [43.5, 1, 1.5], [45, 0, 3],
];

/** Length of a motif in beats (its last note's end). */
export function motifBeats(m: readonly (readonly [number, number, number])[]): number {
  let end = 0;
  for (let i = 0; i < m.length; i++) if (m[i][0] + m[i][2] > end) end = m[i][0] + m[i][2];
  return end;
}
