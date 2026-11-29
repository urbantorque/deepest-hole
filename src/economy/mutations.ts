/**
 * Lane C. Ore mutations (SPEC §4): max one per ore. Roll order (ARCHITECTURE §5):
 * Rainbow 0.1% -> Golden 1% -> (only while Crystal Rain is live) Crystal 20%.
 * Gold Rush's x2 is a separate tag that stacks with one mutation (see ores.ts).
 */
import type { Balance } from '../config/balance';
import { MUTATION, type MutationId } from '../core/ids';
import type { Rng } from '../core/rng';

/** Value multiplier of a mutation. */
export function mutationMult(b: Balance, m: MutationId): number {
  switch (m) {
    case MUTATION.Golden:
      return b.mutations.golden.mult;
    case MUTATION.Rainbow:
      return b.mutations.rainbow.mult;
    case MUTATION.Crystal:
      return b.mutations.crystal.mult;
    default:
      return 1;
  }
}

/**
 * Roll a mutation for one collected ore. One uniform roll decides Rainbow/Golden; a second roll
 * (only during Crystal Rain) decides Crystal. Deterministic for a given Rng state.
 */
export function rollMutation(b: Balance, rng: Rng, crystalRain: boolean): MutationId {
  const u = rng.next();
  const rainbow = b.mutations.rainbow.chance;
  if (u < rainbow) return MUTATION.Rainbow;
  if (u < rainbow + b.mutations.golden.chance) return MUTATION.Golden;
  if (crystalRain && rng.next() < b.mutations.crystal.chance) return MUTATION.Crystal;
  return MUTATION.None;
}

/** Expected value multiplier from mutations (sim / rate model). */
export function expectedMutationMult(b: Balance, crystalRain: boolean): number {
  const r = b.mutations.rainbow.chance;
  const g = b.mutations.golden.chance;
  const rest = 1 - r - g;
  const crystal = crystalRain ? b.mutations.crystal.chance : 0;
  return r * b.mutations.rainbow.mult + g * b.mutations.golden.mult + rest * (crystal * b.mutations.crystal.mult + (1 - crystal));
}
