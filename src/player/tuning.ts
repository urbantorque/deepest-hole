/**
 * Lane B player tunables. Values live in BALANCE (applied by the lead from CONTRACT_CHANGES.md);
 * this alias keeps existing imports working.
 */
import { BALANCE } from '../config/balance';

export const PLAYER_TUNING = {
  /** 'block:hit' cadence while holding dig on one block (crack stages + dig-hit sfx), seconds. */
  hitIntervalS: BALANCE.dig.hitIntervalS,
  /** Gas-blast shove slide speed (cells/s). */
  shoveCellsPerS: BALANCE.movement.shoveCellsPerS,
  /** Safety cap when scanning a column for the deepest open cell (rows). */
  maxColumnScanRows: 20_000,
  /**
   * Arrival hold (QA R1-04): after a ride up, dig/walk/lift input is ignored until the hub has
   * opened and closed (or the player rides down). If no hub opens within this many seconds of
   * simulated time after the auto-walk (no UI, e.g. headless tests), control comes back anyway.
   */
  arrivalHoldMaxS: 8,
} as const;
