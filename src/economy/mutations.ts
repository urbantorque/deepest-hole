/**
 * Lane C (Roadmap Phase 3: lane G twist hooks). Ore mutations (SPEC §4): max one per ore. Roll
 * order (ARCHITECTURE §5): Rainbow 0.1% -> Golden 1% -> (only while Crystal Rain is live) Crystal 20%.
 * Gold Rush's x2 is a separate tag that stacks with one mutation (see ores.ts).
 * Field twists (src/content/twists.ts): goldVeins rolls Golden goldenChanceMult times as often
 * (economy.collectOre pays its goldenMult); crystalRich adds one more roll, after everything else, for
 * a Crystal mutation on crystalShare of the ore left (in every layer, with or without Crystal Rain).
 * With no twist the rolls (and the rng draws) are exactly as before.
 */
import type { Balance } from '../config/balance';
import { TWIST_FX, type TwistFx } from '../content/twists';
import { MUTATION, type MutationId } from '../core/ids';
import type { Rng } from '../core/rng';

/** Value multiplier of a mutation (a twist's Golden value is applied by economy.collectOre). */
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

/** Golden ore value multiplier under a twist (goldVeins pays more). */
export function goldenMultOf(b: Balance, fx: TwistFx = TWIST_FX.none): number {
  return fx.goldenMult > 0 ? fx.goldenMult : b.mutations.golden.mult;
}

/**
 * Roll a mutation for one collected ore. One uniform roll decides Rainbow/Golden; a second roll
 * (only during Crystal Rain) decides Crystal; a crystalRich field rolls once more. Deterministic for
 * a given Rng state.
 */
export function rollMutation(b: Balance, rng: Rng, crystalRain: boolean, fx: TwistFx = TWIST_FX.none): MutationId {
  const u = rng.next();
  const rainbow = b.mutations.rainbow.chance;
  if (u < rainbow) return MUTATION.Rainbow;
  if (u < rainbow + b.mutations.golden.chance * fx.goldenChanceMult) return MUTATION.Golden;
  if (crystalRain && rng.next() < b.mutations.crystal.chance) return MUTATION.Crystal;
  if (fx.crystalShare > 0 && rng.next() < fx.crystalShare) return MUTATION.Crystal;
  return MUTATION.None;
}

/** Expected value multiplier from mutations (sim / rate model), under a twist when given. */
export function expectedMutationMult(b: Balance, crystalRain: boolean, fx: TwistFx = TWIST_FX.none): number {
  const r = b.mutations.rainbow.chance;
  const g = Math.min(1 - r, b.mutations.golden.chance * fx.goldenChanceMult);
  const rest = 1 - r - g;
  const rain = crystalRain ? b.mutations.crystal.chance : 0;
  const crystal = rain + (1 - rain) * fx.crystalShare;
  return r * b.mutations.rainbow.mult + g * goldenMultOf(b, fx) + rest * (crystal * b.mutations.crystal.mult + (1 - crystal));
}
