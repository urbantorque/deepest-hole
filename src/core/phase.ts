/**
 * Void phasing timing (SPEC §3.1), lead-owned so logic (Lane B) and visuals (Lane A shader)
 * agree exactly. A Phase block cycles: translucent + unbreakable for `phaseOnS`, then solid for
 * the rest of `phaseCycleS`, offset per cell by a world-stable hash.
 */
import { BALANCE } from '../config/balance';
import { hash01 } from './rng';

/** Per-cell phase offset in [0, 1) of a cycle (also usable as a vertex attribute). */
export function phaseOffset(seed: number, x: number, y: number): number {
  return hash01(seed, x, y, 0x9a5e);
}

/** True while a Phase block at (x, y) is translucent/unbreakable at game time tS. */
export function isPhasedAt(seed: number, x: number, y: number, tS: number): boolean {
  const { phaseOnS, phaseCycleS } = BALANCE.mechanics.void;
  const p = (tS / phaseCycleS + phaseOffset(seed, x, y)) % 1;
  return p < phaseOnS / phaseCycleS;
}
