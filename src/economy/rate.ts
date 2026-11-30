/**
 * Lane C. Analytic earning-rate model: how many coins per second a player with these stats earns
 * digging at a row, using the greedy pattern the pacing sim plays (dig a 1-wide shaft down the lane
 * centre; in every row dig sideways to each visible ore within `reach` cells, walk back; ride up
 * when the backpack and, once open, its half-value overflow are full; Roadmap Phase 2 ride caps
 * and tool gate). Used for `earningRatePerS()` (rewarded coin alternatives) and the
 * sim's best-value shop choice. Allocation-free: results go into a caller-owned object.
 */
import type { Balance } from '../config/balance';
import { DIG_MAX_X, SPAWN_X, layerOfRow } from '../core/field';
import { blockHpAt, expectedOreValueAt, oreChanceAt, shaftOreChanceAt } from './ores';
import { gateMultFor, rideSecondsFor } from './rhythm';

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
  /** Roadmap Phase 2: tool tier, for the tool gate of the row's layer (omitted = no gate). */
  toolTier?: number;
  /** Roadmap Phase 2: the overflow is open (adds capacityFrac x capacity at valueMult). */
  overflowOn?: boolean;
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
  // Roadmap Phase 2 tool gate: rock that needs a better tool takes gateMult x longer.
  const gate = inp.toolTier === undefined ? 1 : gateMultFor(b, inp.toolTier, layerOfRow(row));
  const tLane = breakSeconds(b, blockHpAt(b, row, false) * gate, inp.power, inp.speedMult);
  const tWall = breakSeconds(b, blockHpAt(b, row, true) * gate, inp.power, inp.speedMult);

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
  // Roadmap Phase 2: the overflow past a full backpack (half value), faster rides down.
  const extra = inp.overflowOn ? Math.floor(inp.capacity * b.economy.overflow.capacityFrac) : 0;
  const rows = (inp.capacity + extra) / Math.max(1e-6, orePerRow);
  const rides = rideSecondsFor(b, row + 1, inp.liftSpeed, 'up') + rideSecondsFor(b, row + 1, inp.liftSpeed, 'down');
  const tripS = rows * secondsPerRow + rides + inp.overheadS;
  const valuePerOre = expectedOreValueAt(b, row, inp.luck) * inp.valueMult;
  out.coinsPerS = ((inp.capacity + extra * b.economy.overflow.valueMult) * valuePerOre) / tripS;
  out.rowsPerS = rows / tripS;
  out.tripS = tripS;
  out.orePerRow = orePerRow;
  out.secondsPerRow = secondsPerRow;
  return out;
}
