/**
 * Deterministic hashing + PRNG (lead-owned).
 * World content is a pure function of (seed, x, y, salt): untouched cells need no storage (SPEC §3).
 */

/** 32-bit integer hash of (seed, x, y, salt). Fast, well mixed (murmur3 finaliser style). */
export function hash4(seed: number, x: number, y: number, salt: number): number {
  let h = seed ^ Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(salt | 0, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Uniform float in [0, 1) from (seed, x, y, salt). */
export function hash01(seed: number, x: number, y: number, salt: number): number {
  return hash4(seed, x, y, salt) / 4294967296;
}

/** Integer hash of a single number (e.g. event slot index). */
export function hash1(seed: number, n: number): number {
  return hash4(seed, n, 0x5bd1e995, 0x1b873593);
}

/** Small fast seeded PRNG (mulberry32). Use for gameplay rolls that need not be world-stable. */
export class Rng {
  private s: number;
  constructor(seed = 1) {
    this.s = seed >>> 0 || 1;
  }
  get state(): number {
    return this.s;
  }
  set state(v: number) {
    this.s = v >>> 0 || 1;
  }
  /** [0, 1) */
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }
  range(min: number, max: number): number {
    return min + this.next() * (max - min);
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
  /** Index into weights (non-negative). Returns -1 if all weights are 0. */
  weighted(weights: ArrayLike<number>): number {
    let total = 0;
    for (let i = 0; i < weights.length; i++) total += weights[i];
    if (total <= 0) return -1;
    let r = this.next() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r < 0) return i;
    }
    return weights.length - 1;
  }
}

/** Weighted pick using a fixed uniform u in [0,1) (deterministic world rolls). */
export function weightedPick(weights: ArrayLike<number>, u: number): number {
  let total = 0;
  for (let i = 0; i < weights.length; i++) total += weights[i];
  if (total <= 0) return -1;
  let r = u * total;
  for (let i = 0; i < weights.length; i++) {
    r -= weights[i];
    if (r < 0) return i;
  }
  return weights.length - 1;
}
