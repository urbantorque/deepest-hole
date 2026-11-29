/**
 * Lane B. Shared helpers for the signature mechanics (SPEC §3.1).
 *
 * Timing: every mechanic timestamps with ctx.clock.gameS (game seconds, pauses with the game).
 * Comparisons use EPS so that "50 ms" at a 60 Hz fixed step lands on exactly the 3rd step and
 * "5 s" on exactly the 300th, regardless of float drift in the accumulated clock.
 */

/** Float tolerance for game-time comparisons (well below one 60 Hz step). */
export const EPS = 1e-6;

/**
 * Lane B tunables that are not (yet) in BALANCE. Requested in CONTRACT_CHANGES.md
 * ("Lane B · tunables"); once the lead adds them, read BALANCE instead of these.
 */
export const LANE_B_TUNING = {
  /** Gas: the player is shoved if within this Chebyshev distance of the blast centre (3x3 + adjacent ring). */
  gasShoveRange: 2,
  /** Heat: standing within this Chebyshev distance of a frost geode drains heat at heat.drainPerS. */
  frostDrainRange: 2,
  /** Rows of the lamp window the "first time a mechanic block is in the lamp" scan checks per step. */
  firstScanRowsPerStep: 3,
  /** How often the crystal lamp bonus / frost proximity are re-checked (s). */
  proximityScanS: 0.1,
} as const;
