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
} as const;
