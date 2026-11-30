/**
 * Roadmap Phase 2 ("Rhythm"): the trip-loop rules the game, the earning-rate model and the pacing
 * sim share, as pure functions of BALANCE (so the three never disagree).
 *  - Rides: up at lift speed, capped at BALANCE.lift.maxRideS; down downSpeedMult x faster, capped
 *    at maxRideDownS.
 *  - Overflow: past a full backpack, ore goes into an overflow of capacityFrac x capacity at
 *    valueMult each, once afterTrips trips are done (the first trip still ends at a full backpack).
 *  - Tool gate: a block of a layer whose minTool is above the player's tool tier takes
 *    dig.underToolHpMult times longer.
 */
import type { Balance } from '../config/balance';

/** Seconds a ride takes from (or to) `depthM` at `liftSpeed` m/s. */
export function rideSecondsFor(b: Balance, depthM: number, liftSpeed: number, dir: 'up' | 'down' = 'up'): number {
  const d = Math.max(0, Number.isFinite(depthM) ? depthM : 0);
  const v = Math.max(0.1, Number.isFinite(liftSpeed) ? liftSpeed : 0.1);
  if (dir === 'down') return Math.min(b.lift.maxRideDownS, d / (v * b.lift.downSpeedMult));
  return Math.min(b.lift.maxRideS, d / v);
}

/** Overflow room past a backpack of `capacity`, after `trips` completed trips (0 while locked). */
export function overflowCapacityFor(b: Balance, capacity: number, trips: number): number {
  const o = b.economy.overflow;
  if (!(trips >= o.afterTrips)) return 0;
  return Math.max(0, Math.floor(capacity * o.capacityFrac));
}

/** The tool tier a layer needs (0 = no gate). */
export function minToolOf(b: Balance, layer: number): number {
  const L = b.layers[layer < 0 ? 0 : layer >= b.layers.length ? b.layers.length - 1 : layer];
  return L.minTool ?? 0;
}

/** Break-time multiplier for a block of `layer` with tool tier `tier` (1 = no gate). */
export function gateMultFor(b: Balance, tier: number, layer: number): number {
  return tier < minToolOf(b, layer) ? b.dig.underToolHpMult : 1;
}
