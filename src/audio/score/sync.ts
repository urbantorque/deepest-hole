/**
 * Roadmap Phase 6 (the Deep Score). The Singing Hole plays along with the score: an ore note moves
 * to the nearest tone of the chord that is playing and waits for the score's next 16th when that is
 * close; the end-of-run cadence resolves to that chord's root. Shared by the game (audio.ts) and
 * the previews (dev/scoreRender.ts). Allocates nothing.
 */
import type { CadenceOut, NoteOut } from '../singing';
import type { Conductor } from './conductor';
import { chordPcs, nearestRoot, quantize, snapToChord } from './theory';

/** An ore note waits for the next 16th when it is at most this far away (later: plays at once). */
export const SCORE_SYNC = { maxDelayS: 0.06 } as const;

const PCS: number[] = [];

/** Snap a melodic note to the chord at t and return its (possibly later) start time. */
export function syncOreNote(c: Conductor, n: NoteOut, t: number): number {
  if (!n.melodic) return t;
  const h = c.chordAt(t);
  if (!h) return t;
  chordPcs(h.chord, h.root, PCS);
  n.midi = snapToChord(n.midi, PCS);
  const g = c.gridAt(t);
  return g ? quantize(t, g.origin, g.stepS, SCORE_SYNC.maxDelayS) : t;
}

/**
 * Roadmap Phase 8: a Ride Catch pluck moves to the nearest tone of the chord playing at t (pitch
 * only: a catch sounds on the press, never waiting for the grid). Unchanged when nothing plays.
 */
export function syncPluck(c: Conductor, midi: number, t: number): number {
  const h = c.chordAt(t);
  if (!h) return midi;
  chordPcs(h.chord, h.root, PCS);
  return snapToChord(midi, PCS);
}

/** Move the cadence (dominant and tonic together) so it lands on the root of the chord at t. */
export function syncCadence(c: Conductor, cad: CadenceOut, t: number): void {
  const h = c.chordAt(t);
  if (!h) return;
  const d = nearestRoot(cad.tonic, h.chord, h.root) - cad.tonic;
  cad.tonic += d;
  cad.dominant += d;
}
