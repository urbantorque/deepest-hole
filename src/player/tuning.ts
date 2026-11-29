/**
 * Lane B player tunables that are not (yet) in BALANCE. Requested in CONTRACT_CHANGES.md
 * ("Lane B · tunables"); once the lead adds them, read BALANCE instead of these.
 */
export const PLAYER_TUNING = {
  /** 'block:hit' cadence while holding dig on one block (crack stages + dig-hit sfx), seconds. */
  hitIntervalS: 0.15,
  /** Gas-blast shove slide speed (cells/s). */
  shoveCellsPerS: 10,
  /** Safety cap when scanning a column for the deepest open cell (rows). */
  maxColumnScanRows: 20_000,
} as const;
