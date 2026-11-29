/**
 * Lane C. Analytic earning-rate model: how many coins per second a player with these stats earns
 * digging at a row, using the greedy pattern the pacing sim plays (dig a 1-wide shaft down the lane
 * centre; in every row dig sideways to each visible ore within `reach` cells, walk back; ride up
 * when the backpack is full). Used for `earningRatePerS()` (rewarded coin alternatives) and the
 * sim's best-value shop choice. Allocation-free: results go into a caller-owned object.
 */
import type { Balance } from '../config/balance';
import { DIG_MAX_X, SPAWN_X } from '../core/field';
import { blockHpAt, expectedOreValueAt, oreChanceAt, shaftOreChanceAt } from './ores';

export interface RateInputs {
  power: number;
  /** Average dig speed multiplier (worm boosts, heat). */
  speedMult: number;
  capacity: number;
  liftSpeed: number;
  /** Row the player is working at. */
  row: number;
  /** Sideways reach in cells (lamp radius, clamped to the diggable area). */
  reach: number;
  luck: number;
  /** Multiplier on ore value (permanent, events...). */
  valueMult: number;
  /** Seconds per trip spent at the surface (walk to stand, sell, shop). */
  overheadS: number;
}

export interface RateResult {
  coinsPerS: number;
  rowsPerS: number;
  tripS: number;
  orePerRow: number;
  secondsPerRow: number;
}

export function newRateResult(): RateResult {
  return { coinsPerS: 0, rowsPerS: 0, tripS: 0, orePerRow: 0, secondsPerRow: 0 };
}

/** Max sideways distance from the spawn column inside the diggable area (4). */
export const MAX_REACH = DIG_MAX_X - SPAWN_X;
/** Distance from the shaft column at which wall columns start (3). */
export const WALL_FROM = 3;

export function breakSeconds(b: Balance, hp: number, power: number, speedMult: number): number {
  return Math.max(b.dig.minBreakS, hp / Math.max(1e-6, power * speedMult));
}

export function tripRate(b: Balance, inp: RateInputs, out: RateResult): RateResult {
  const row = Math.max(0, inp.row);
  const reach = Math.max(0, Math.min(MAX_REACH, Math.floor(inp.reach)));
  const pLane = oreChanceAt(b, row);
  // The shaft column carries the spawn-column vein (QA R1-01).
  const pShaft = shaftOreChanceAt(b, row);
  const pWall = Math.min(1, pLane * b.world.wallOreMult);
  const tLane = breakSeconds(b, blockHpAt(b, row, false), inp.power, inp.speedMult);
  const tWall = breakSeconds(b, blockHpAt(b, row, true), inp.power, inp.speedMult);

  // One side: expected farthest ore distance F; blocks broken = sum_d P(F >= d).
  let sideOre = 0;
  let sideBreakS = 0;
  let sideCells = 0;
  for (let d = 1; d <= reach; d++) {
    let none = 1;
    for (let k = d; k <= reach; k++) none *= 1 - (k >= WALL_FROM ? pWall : pLane);
    const pReach = 1 - none;
    sideCells += pReach;
    sideBreakS += pReach * (d >= WALL_FROM ? tWall : tLane);
    sideOre += d >= WALL_FROM ? pWall : pLane;
  }
  const orePerRow = pShaft + 2 * sideOre;
  const secondsPerRow = tLane + 1 / b.movement.fallCellsPerS + 2 * sideBreakS + (4 * sideCells) / b.movement.walkCellsPerS;
  const rows = inp.capacity / Math.max(1e-6, orePerRow);
  const ride = Math.min(b.lift.maxRideS, (row + 1) / Math.max(0.1, inp.liftSpeed));
  const tripS = rows * secondsPerRow + 2 * ride + inp.overheadS;
  const valuePerOre = expectedOreValueAt(b, row, inp.luck) * inp.valueMult;
  out.coinsPerS = (inp.capacity * valuePerOre) / tripS;
  out.rowsPerS = rows / tripS;
  out.tripS = tripS;
  out.orePerRow = orePerRow;
  out.secondsPerRow = secondsPerRow;
  return out;
}
