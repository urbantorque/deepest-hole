/**
 * Lane C. Pet ability maths (SPEC §7 table). Rarity scales strength (BALANCE.pets.rarityStrength);
 * each P2 merge star adds BALANCE.pets.starBonus. What each ability does in the game:
 *  - Digger: every few seconds breaks a solid block beside/below the player (world.breakCell 'pet').
 *  - Sniffer: points at the nearest Rare+ ore / find / fossil within its radius (refreshed ~2x/s).
 *  - Glow: + lamp radius.          - Hauler: + backpack capacity.     - Lucky: + rarity-bump luck.
 *  - Magnet: pulls ore out of unbroken blocks within 2 cells of a break (world.pullOre 'magnet').
 *  - Guard: absorbs one cave-in, then rests 10 minutes (state.cooldowns.guardReadyAt, wall clock).
 *  - Cooler: slower Magma heat gain.
 * The derived-stat effects (glow, hauler, lucky, cooler) are applied by the economy.
 */
import type { Balance } from '../config/balance';
import type { PetInstance } from '../core/state';

export function petStrengthOf(b: Balance, pet: PetInstance): number {
  const base = b.pets.rarityStrength[pet.rarity] ?? 1;
  return base * (1 + b.pets.starBonus * Math.max(0, pet.stars | 0));
}

/** Seconds between Digger dives for one pet of `strength` (Common 6 s ... Legendary 2 s). */
export function diggerIntervalS(b: Balance, strength: number): number {
  return b.pets.abilities.digger.intervalS / (0.5 + 0.5 * Math.max(0, strength));
}

/**
 * Seconds a Digger pet of `strength` needs for a block of `hp` when your tool has `digPower`:
 * its rest interval, or hp / (digPower x powerFrac x strength) if that is longer.
 */
export function diggerWorkS(b: Balance, hp: number, digPower: number, strength: number): number {
  const d = b.pets.abilities.digger;
  return Math.max(diggerIntervalS(b, strength), hp / Math.max(1e-6, digPower * d.powerFrac * Math.max(0.1, strength)));
}

/** Seconds a Magnet pet rests after a pull. */
export function magnetCooldownS(b: Balance, strength: number): number {
  return b.pets.abilities.magnet.cooldownS / (0.5 + 0.5 * Math.max(0, strength));
}

/** Sniffer search radius (blocks) for the total Sniffer strength. */
export function snifferRadius(b: Balance, strength: number): number {
  const s = b.pets.abilities.sniffer;
  return s.radius + s.radiusPerStrength * Math.max(0, strength - 1);
}

/** Backpack capacity including Hauler pets. */
export function haulerCapacity(b: Balance, baseCapacity: number, haulerStrength: number): number {
  return Math.round(baseCapacity * (1 + b.pets.abilities.hauler.capacityBonusFrac * haulerStrength));
}
