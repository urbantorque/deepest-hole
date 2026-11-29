/**
 * Lane E. The player's EXPECTED progress curve: hole depth (m) as a function of active play time
 * in a field, derived from the SPEC §4 pacing targets (75 m @ ~11 min, 175 m @ ~35 min,
 * 375 m @ ~80 min, 1000 m @ ~4 h; first metres fast for the FTUE, slow growth in the Void).
 * Rival crews follow it x their skill (SPEC §8). Piecewise linear, monotonic, invertible.
 * (CONTRACT_CHANGES: move to BALANCE.rivals.expectedCurve.)
 */

/** Seconds of active play in the field. */
export const CURVE_T: readonly number[] = [0, 45, 120, 300, 660, 1260, 2100, 3300, 4800, 7200, 10800, 14400, 21600, 36000];
/** Expected hole depth (m) at CURVE_T. */
export const CURVE_D: readonly number[] = [0, 6, 14, 32, 75, 120, 175, 270, 375, 560, 800, 1000, 1150, 1350];
const N = CURVE_T.length;
/** Past the last point (deep Void): keep the last segment's pace. */
const TAIL_SLOPE = (CURVE_D[N - 1] - CURVE_D[N - 2]) / (CURVE_T[N - 1] - CURVE_T[N - 2]);

/** Expected depth (m) after `t` seconds of active play. */
export function expectedDepth(t: number): number {
  if (!(t > 0)) return 0;
  if (t >= CURVE_T[N - 1]) return CURVE_D[N - 1] + (t - CURVE_T[N - 1]) * TAIL_SLOPE;
  let i = 1;
  while (CURVE_T[i] < t) i++;
  const t0 = CURVE_T[i - 1];
  const d0 = CURVE_D[i - 1];
  return d0 + ((t - t0) / (CURVE_T[i] - t0)) * (CURVE_D[i] - d0);
}

/** Inverse: active play seconds at which the expected depth reaches `d` metres. */
export function expectedTime(d: number): number {
  if (!(d > 0)) return 0;
  if (d >= CURVE_D[N - 1]) return CURVE_T[N - 1] + (d - CURVE_D[N - 1]) / TAIL_SLOPE;
  let i = 1;
  while (CURVE_D[i] < d) i++;
  const d0 = CURVE_D[i - 1];
  const t0 = CURVE_T[i - 1];
  return t0 + ((d - d0) / (CURVE_D[i] - d0)) * (CURVE_T[i] - t0);
}
