/**
 * Lane D. The Singing Hole (SPEC §14): pure musical logic, no WebAudio, fully unit-testable.
 *
 *  - Every collected ore plays a note from its layer's pentatonic scale, in that layer's key and
 *    timbre (LAYER_MUSIC).
 *  - The phrase "chain" stays alive while the player keeps digging: any dig hit, break or ore
 *    within PHRASE.windowS (2 s) of the previous one. Each ore note in a live chain climbs the
 *    scale, so steady digging plays a rising phrase. When the chain breaks (2 s of silence) the
 *    phrase resolves with a dominant -> tonic cadence (poll()).
 *  - Higher rarity jumps further up the scale (PHRASE.rarityJump) and adds a sparkle layer.
 *  - Crystal resonance combos (mechanics 'combo') step up the Crystal scale on every hit and land
 *    on a chord at x5. The crystal's own ore note (same simulation step) is folded into the combo
 *    hit: it only adds its rarity sparkle.
 *
 * Times: `tS` = wall seconds (ctx.clock.now() / 1000) for phrasing; `gameS` = ctx.clock.gameS,
 * used only to pair a combo with the ore of the same crystal (both are emitted in one step).
 * No allocation: results are written into caller-owned objects.
 */
import { LAYER, MUTATION, type LayerId } from '../core/ids';

export type TimbreId = 'marimba' | 'pluck' | 'bell' | 'mallet' | 'glass' | 'brass' | 'pad';
export type ScaleMode = 'major' | 'minor' | 'suspended';

/** Pentatonic scales as semitone offsets from the root. Index 3 is always the fifth (7). */
export const SCALES: Readonly<Record<ScaleMode, readonly number[]>> = {
  major: [0, 2, 4, 7, 9],
  minor: [0, 3, 5, 7, 10],
  suspended: [0, 2, 5, 7, 10],
};
export const SCALE_LEN = 5;

export interface LayerMusic {
  /** Human-readable key (docs/tests). */
  readonly key: string;
  /** MIDI note of scale step 0. */
  readonly root: number;
  readonly mode: ScaleMode;
  readonly timbre: TimbreId;
}

/**
 * One key and one timbre per layer (SPEC §14). Seven different roots (C, F, D, A, E, Bb, Eb), so
 * crossing into a layer audibly changes key. Registers keep every note inside what laptop and
 * phone speakers reproduce well (roughly 200 Hz to 1.5 kHz for the melody).
 */
export const LAYER_MUSIC: readonly LayerMusic[] = [
  { key: 'C major', root: 60, mode: 'major', timbre: 'marimba' }, // Topsoil: wooden marimba
  { key: 'F major', root: 65, mode: 'major', timbre: 'pluck' }, // Clay: soft pluck
  { key: 'D major', root: 62, mode: 'major', timbre: 'bell' }, // Stone: bell
  { key: 'A minor', root: 57, mode: 'minor', timbre: 'mallet' }, // Basalt: low mallet
  { key: 'E major', root: 64, mode: 'major', timbre: 'glass' }, // Crystal: glass
  { key: 'Bb minor', root: 58, mode: 'minor', timbre: 'brass' }, // Magma: warm brass-like synth
  { key: 'Eb suspended', root: 63, mode: 'suspended', timbre: 'pad' }, // Void: airy pad
];

export function musicOf(layer: number): LayerMusic {
  const i = layer < 0 ? 0 : layer > 6 ? 6 : layer | 0;
  return LAYER_MUSIC[i];
}

/** MIDI note of scale step `step` (0 = root, 5 = root an octave up, negative = below the root). */
export function stepMidi(m: LayerMusic, step: number): number {
  const s = Math.floor(step);
  const oct = Math.floor(s / SCALE_LEN);
  const idx = s - oct * SCALE_LEN;
  return m.root + 12 * oct + SCALES[m.mode][idx];
}

export function midiHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Phrase tunables (audio-only, so they live with the audio code rather than in BALANCE). */
export const PHRASE = {
  /** Chain window: digging activity within this many seconds keeps the phrase climbing (SPEC §14: 2 s). */
  windowS: 2,
  /** Highest scale step: two octaves above the root. A plain note past it wraps to the bottom. */
  topStep: 10,
  /** Extra scale steps per rarity (Common..Secret): higher rarity jumps further up. */
  rarityJump: [0, 1, 2, 3, 4, 5, 6] as readonly number[],
  /** Sparkle glints per rarity (Common..Secret). */
  sparkle: [0, 0, 2, 3, 4, 5, 6] as readonly number[],
  maxSparkle: 9,
  /** A phrase needs this many notes before it earns a cadence. */
  minCadenceNotes: 2,
  /** A cadence noticed this long after it was due (tab hidden, no frames) is dropped silently. */
  staleS: 1.5,
  /** Combo hits 1..4 play these Crystal scale steps; x5 lands on a chord. */
  comboSteps: [5, 6, 7, 8] as readonly number[],
  comboChordSteps: [0, 5, 7, 8, 10] as readonly number[],
  comboChordAt: 5,
} as const;

export interface NoteOut {
  /** false: this ore belongs to a crystal combo hit, so only its sparkle sounds. */
  melodic: boolean;
  layer: LayerId;
  timbre: TimbreId;
  step: number;
  midi: number;
  /** 0..1 */
  velocity: number;
  /** Sparkle glints to layer above the note (0 = none). */
  sparkle: number;
  /** First note of a new phrase. */
  first: boolean;
}

export interface CadenceOut {
  layer: LayerId;
  timbre: TimbreId;
  /** The fifth below the tonic, played first. */
  dominant: number;
  /** The root the phrase resolves to. */
  tonic: number;
  velocity: number;
  /** Notes the phrase had. */
  notes: number;
}

export interface ComboOut {
  /** MIDI notes to play (one for a combo step, several for the x5 chord). Reused array. */
  notes: number[];
  chord: boolean;
  step: number;
  timbre: TimbreId;
  velocity: number;
}

export function newNoteOut(): NoteOut {
  return { melodic: true, layer: 0, timbre: 'marimba', step: 0, midi: 60, velocity: 0.6, sparkle: 0, first: true };
}
export function newCadenceOut(): CadenceOut {
  return { layer: 0, timbre: 'marimba', dominant: 55, tonic: 60, velocity: 0.5, notes: 0 };
}
export function newComboOut(): ComboOut {
  return { notes: [], chord: false, step: 1, timbre: 'glass', velocity: 0.6 };
}

/** Sparkle glints for an ore: rarity, plus one for Golden/Crystal, three for Rainbow, one in a Gold Rush. */
export function sparkleCount(rarity: number, mutation: number, goldRush: boolean): number {
  const r = rarity < 0 ? 0 : rarity > 6 ? 6 : rarity | 0;
  let n = PHRASE.sparkle[r];
  if (mutation === MUTATION.Rainbow) n += 3;
  else if (mutation === MUTATION.Golden || mutation === MUTATION.Crystal) n += 1;
  if (goldRush) n += 1;
  return n > PHRASE.maxSparkle ? PHRASE.maxSparkle : n;
}

export class SingingHole {
  /** Scale step of the last note in the live phrase, or -1 when no phrase is running. */
  step = -1;
  /** Notes in the live phrase. */
  notes = 0;
  /** Layer of the last note (the cadence resolves in its key). */
  layer: LayerId = 0;
  private lastActivityS = -Infinity;
  private comboTokens = 0;
  private comboTokenAt = Number.NaN;

  /** Is the chain still alive at tS? */
  alive(tS: number): boolean {
    return this.step >= 0 && tS - this.lastActivityS <= PHRASE.windowS;
  }

  /** Any digging activity (dig hit, block break) keeps the chain alive without playing a note. */
  activity(tS: number): void {
    if (this.step >= 0 && !this.alive(tS)) this.reset();
    if (tS > this.lastActivityS) this.lastActivityS = tS;
  }

  /** A crystal combo hit (mechanics 'combo'). Fills `out` and joins the phrase. */
  combo(step: number, tS: number, gameS: number, out: ComboOut): ComboOut {
    if (this.comboTokenAt === gameS) this.comboTokens++;
    else {
      this.comboTokenAt = gameS;
      this.comboTokens = 1;
    }
    if (this.step >= 0 && !this.alive(tS)) this.reset();
    const m = LAYER_MUSIC[LAYER.Crystal];
    const s = step < 1 ? 1 : Math.floor(step);
    out.notes.length = 0;
    out.step = s;
    out.timbre = m.timbre;
    if (s >= PHRASE.comboChordAt) {
      out.chord = true;
      for (let i = 0; i < PHRASE.comboChordSteps.length; i++) out.notes.push(stepMidi(m, PHRASE.comboChordSteps[i]));
      out.velocity = 0.8;
      this.step = PHRASE.topStep;
    } else {
      out.chord = false;
      const cs = PHRASE.comboSteps[s - 1];
      out.notes.push(stepMidi(m, cs));
      out.velocity = 0.6 + 0.04 * s;
      this.step = cs;
    }
    this.layer = LAYER.Crystal as LayerId;
    this.notes++;
    if (tS > this.lastActivityS) this.lastActivityS = tS;
    return out;
  }

  /** Ore lost to a full backpack: no note, but it still uses up a pending combo pairing. */
  oreLost(tS: number, gameS: number): void {
    if (this.comboTokens > 0 && this.comboTokenAt === gameS) this.comboTokens--;
    this.activity(tS);
  }

  /** A collected ore ('ore:collected'). Fills `out` (melodic=false when folded into a combo hit). */
  ore(rarity: number, layer: number, mutation: number, goldRush: boolean, tS: number, gameS: number, out: NoteOut): NoteOut {
    const r = rarity < 0 ? 0 : rarity > 6 ? 6 : rarity | 0;
    const L = (layer < 0 ? 0 : layer > 6 ? 6 : layer | 0) as LayerId;
    const m = LAYER_MUSIC[L];
    out.layer = L;
    out.timbre = m.timbre;
    out.sparkle = sparkleCount(r, mutation, goldRush);
    if (this.comboTokens > 0 && this.comboTokenAt === gameS) {
      // The crystal this ore came from already sang its combo note.
      this.comboTokens--;
      out.melodic = false;
      out.first = false;
      out.step = this.step < 0 ? 0 : this.step;
      out.midi = stepMidi(musicOf(this.layer), out.step);
      out.velocity = 0.5;
      this.activity(tS);
      return out;
    }
    if (this.step >= 0 && !this.alive(tS)) this.reset();
    const jump = PHRASE.rarityJump[r];
    let step: number;
    const first = this.step < 0;
    if (first) step = jump;
    else {
      step = this.step + 1 + jump;
      if (step > PHRASE.topStep) step = jump > 0 ? PHRASE.topStep : step - PHRASE.topStep;
    }
    this.step = step;
    this.notes++;
    this.layer = L;
    if (tS > this.lastActivityS) this.lastActivityS = tS;
    out.melodic = true;
    out.first = first;
    out.step = step;
    out.midi = stepMidi(m, step);
    let vel = 0.55 + 0.06 * r + (first ? 0.05 : 0) + (mutation !== MUTATION.None ? 0.05 : 0);
    if (vel > 0.95) vel = 0.95;
    out.velocity = vel;
    return out;
  }

  /**
   * Call every frame. Returns true exactly once when a phrase of 2+ notes has just resolved
   * (chain broken for more than windowS), filling `out` with the cadence.
   */
  poll(tS: number, out: CadenceOut): boolean {
    if (this.step < 0) return false;
    const gap = tS - this.lastActivityS;
    if (gap <= PHRASE.windowS) return false;
    const due = this.notes >= PHRASE.minCadenceNotes && gap <= PHRASE.windowS + PHRASE.staleS;
    if (due) {
      const m = musicOf(this.layer);
      const oct = Math.floor(this.step / SCALE_LEN);
      out.layer = this.layer;
      out.timbre = m.timbre;
      out.tonic = stepMidi(m, oct * SCALE_LEN);
      out.dominant = stepMidi(m, oct * SCALE_LEN - 2);
      out.velocity = 0.5;
      out.notes = this.notes;
    }
    this.reset();
    return due;
  }

  reset(): void {
    this.step = -1;
    this.notes = 0;
  }
}

/**
 * Note scheduling slot: notes that land at the same instant (a gas blast collecting 9 ores) are
 * spread into a quick arpeggio `gapS` apart; returns -1 (drop) when the backlog exceeds `maxAheadS`.
 */
export function staggerSlot(now: number, lastSlot: number, gapS: number, maxAheadS: number): number {
  const t = lastSlot + gapS > now ? lastSlot + gapS : now;
  return t - now > maxAheadS ? -1 : t;
}
