/**
 * Roadmap Phase 8: Ride Catch rules as pure functions of BALANCE.rideCatch, shared by the game
 * (src/catch/catch.ts) and the pacing sim (tools/sim.ts), so both count the same items and pay the
 * same coins.
 */
import type { Balance } from '../config/balance';
import { hash01 } from '../core/rng';

/** Items a catch carries when it opens with `leftS` seconds of the ride left (0 below minRideS). */
export function catchCount(b: Balance, leftS: number): number {
  const c = b.rideCatch;
  if (!(leftS >= c.minRideS)) return 0;
  const span = Math.max(0, leftS - c.firstAtS - c.endGapS);
  return Math.max(0, Math.min(c.maxItems, Math.floor(span / c.spacingS + 1e-9) + 1));
}

/**
 * Crossing times (seconds after the catch opens) of the items, written into `out`; returns how
 * many. Evenly spread between firstAtS and leftS - endGapS (one item: the middle), each nudged by a
 * small hashed jitter that never brings two crossings closer than spacingS.
 */
export function crossTimes(b: Balance, leftS: number, seed: number, out: number[]): number {
  const c = b.rideCatch;
  const n = catchCount(b, leftS);
  if (n <= 0) return 0;
  const a = c.firstAtS;
  const z = Math.max(a, leftS - c.endGapS);
  if (n === 1) {
    out[0] = (a + z) * 0.5;
    return 1;
  }
  const gap = (z - a) / (n - 1);
  const jit = Math.max(0, Math.min(0.3, (gap - c.spacingS) * 0.5));
  for (let k = 0; k < n; k++) {
    const j = k === 0 || k === n - 1 ? 0 : (hash01(seed, k, 0x5ca7, 1) - 0.5) * 2 * jit;
    out[k] = a + k * gap + j;
  }
  return n;
}

/** 0 gem, 1 coin bag (hashed per ride and item). */
export function catchKind(b: Balance, seed: number, k: number): number {
  return hash01(seed, k, 0xba9, 2) < b.rideCatch.bagChance ? 1 : 0;
}

/** -1: the item drifts in from the left, 1: from the right. */
export function catchSide(seed: number, k: number): number {
  return hash01(seed, k, 0x51de, 3) < 0.5 ? -1 : 1;
}

/** A gem's colour: a rarity from Uncommon to Legendary (looks only; every gem pays the same). */
export function catchRarity(seed: number, k: number): number {
  return 1 + Math.floor(hash01(seed, k, 0x9e3, 4) * 4);
}

/** 2 perfect, 1 caught, 0 neither: a press `dtS` seconds from the crossing. */
export function judgeCatch(b: Balance, dtS: number): number {
  const d = Math.abs(dtS);
  if (d <= b.rideCatch.perfectS) return 2;
  if (d <= b.rideCatch.windowS) return 1;
  return 0;
}

/** Coins for a catch: valueS seconds of the earning rate (at least minValue), x bagMult, x perfectMult. */
export function catchValue(b: Balance, ratePerS: number, kind: number, perfect: boolean): number {
  const c = b.rideCatch;
  const base = Math.max(c.minValue, (Number.isFinite(ratePerS) && ratePerS > 0 ? ratePerS : 0) * c.valueS);
  return Math.round(base * (kind === 1 ? c.bagMult : 1) * (perfect ? c.perfectMult : 1));
}

/**
 * The sim's expected coins per item: a player who catches `catchRate` of the items, `perfectShare`
 * of those perfect, with bags at bagChance.
 */
export function expectedCatchValue(b: Balance, ratePerS: number, catchRate: number, perfectShare: number): number {
  const c = b.rideCatch;
  const base = Math.max(c.minValue, (Number.isFinite(ratePerS) && ratePerS > 0 ? ratePerS : 0) * c.valueS);
  const kindMult = 1 + c.bagChance * (c.bagMult - 1);
  const perfMult = 1 + perfectShare * (c.perfectMult - 1);
  return base * kindMult * catchRate * perfMult;
}
