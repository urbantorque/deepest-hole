/**
 * Lane E. The nemesis (SPEC §8): one crew in an ADJACENT lane is kept 5–15% deeper than the
 * player, with some lag, so someone is always just ahead. Not on the expected curve: it tracks
 * the player's own hole depth.
 *  - It eases toward player x (1 + lead(t)) with time constant lagS (lead drifts inside the band).
 *  - Hard band: [max(p x 1.05, p + minLeadM), max(p x 1.15, p + maxLeadM)] (the absolute part
 *    keeps it visibly ahead in the first metres, where 5% of the depth is under a block).
 *  - Monotonic: a hole never gets shallower.
 */

export interface NemesisTuning {
  leadMin: number;
  leadMax: number;
  lagS: number;
  minLeadM: number;
  maxLeadM: number;
  /** Period of the lead drift inside the band. */
  leadPeriodS: number;
}

/** Lower and upper bound of the nemesis depth for player hole depth `p`. */
export function nemesisBand(p: number, t: NemesisTuning, out: { lo: number; hi: number }): { lo: number; hi: number } {
  out.lo = Math.max(p * (1 + t.leadMin), p + t.minLeadM);
  out.hi = Math.max(p * (1 + t.leadMax), p + t.maxLeadM);
  return out;
}

/** Smoothly drifting lead fraction inside (leadMin, leadMax). */
export function nemesisLead(timeS: number, phase: number, t: NemesisTuning): number {
  const mid = (t.leadMin + t.leadMax) * 0.5;
  const amp = (t.leadMax - t.leadMin) * 0.4;
  return mid + amp * Math.sin((timeS / t.leadPeriodS) * Math.PI * 2 + phase);
}

const band = { lo: 0, hi: 0 };

/** One step: new nemesis depth from the current one and the player's hole depth `p`. */
export function nemesisStep(cur: number, p: number, lead: number, dt: number, t: NemesisTuning): number {
  const target = p * (1 + lead);
  const k = t.lagS > 0 ? 1 - Math.exp(-dt / t.lagS) : 1;
  let d = cur + (target - cur) * k;
  nemesisBand(p, t, band);
  if (d < band.lo) d = band.lo;
  if (d > band.hi) d = band.hi;
  return d > cur ? d : cur;
}
