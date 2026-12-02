/**
 * Lane C. Eggs and hatching (SPEC §7). Pure maths over Balance + GameState.
 *  - Dirt Egg always; Stone 75 m, Crystal 375 m, Void 1000 m (record depth).
 *  - Fossil Eggs are found in the rock (never bought), hatch with no Commons and draw from the
 *    species of every egg you have unlocked.
 *  - Price = base x eggPriceGrowth^(pets + unhatched eggs you own from that egg), so a greedy
 *    buyer cannot farm one cheap egg forever (DECISIONS: Lane C).
 *  - Roadmap Phase 3 (lane P): a merged pet counts as the 3^stars pets it was made of, so merging
 *    never makes eggs cheaper; and eggs paid with an egg token never raise that egg's coin price
 *    (they are counted in state.cooldowns under TOKEN_EGGS_KEY + kind and taken off the count).
 */
import type { Balance } from '../config/balance';
import { EGG_KINDS, type EggKind, type PetRarity } from '../core/ids';
import type { Rng } from '../core/rng';
import type { GameState } from '../core/state';
import { SPECIES } from './species';

export const BUYABLE_EGGS: readonly Exclude<EggKind, 'fossil'>[] = ['dirt', 'stone', 'crystal', 'void'];

export function eggUnlocked(b: Balance, kind: EggKind, recordDepth: number): boolean {
  if (kind === 'fossil') return true;
  return recordDepth >= b.pets.eggs[kind].unlockDepth;
}

/** Roadmap Phase 3: eggs of this kind paid with an egg token so far (state.tokenEggs, by EGG_KINDS index). */
export function tokenEggsOf(state: GameState, kind: EggKind): number {
  const v = state.tokenEggs ? state.tokenEggs[EGG_KINDS.indexOf(kind)] : 0;
  return typeof v === 'number' && v > 0 ? Math.floor(v) : 0;
}

/** How many pets (+ unhatched eggs) the player owns that came from this egg kind (a merged pet counts 3^stars). */
export function ownedFromEgg(state: GameState, kind: EggKind): number {
  let n = 0;
  const pets = state.pets;
  for (let i = 0; i < pets.length; i++) {
    const sp = SPECIES[pets[i].species];
    if (sp && sp.egg === kind) n += Math.pow(3, Math.max(0, Math.min(6, pets[i].stars | 0)));
  }
  const eggs = state.eggs;
  for (let i = 0; i < eggs.length; i++) if (eggs[i].kind === kind) n++;
  return n;
}

export function eggPrice(b: Balance, state: GameState, kind: EggKind): number {
  if (kind === 'fossil') return 0;
  const base = b.pets.eggs[kind].price;
  const n = Math.max(0, ownedFromEgg(state, kind) - tokenEggsOf(state, kind));
  return Math.round(base * Math.pow(b.pets.eggPriceGrowth, n));
}

/** Species indices an egg can hatch. Fossil: every species of the eggs unlocked at `recordDepth`. */
export function speciesPool(b: Balance, kind: EggKind, recordDepth: number, out: number[]): number[] {
  out.length = 0;
  for (let i = 0; i < SPECIES.length; i++) {
    const egg = SPECIES[i].egg;
    if (kind === 'fossil' ? eggUnlocked(b, egg, recordDepth) : egg === kind) out.push(i);
  }
  return out;
}

export interface HatchRoll {
  species: number;
  rarity: PetRarity;
}

const pool: number[] = [];
/** Roll species + rarity (Common 60 / Uncommon 25 / Rare 10 / Epic 4 / Legendary 1; fossil: no Commons). */
export function rollHatch(b: Balance, rng: Rng, kind: EggKind, recordDepth: number, out: HatchRoll): HatchRoll {
  const weights = kind === 'fossil' ? b.pets.fossilRarityWeights : b.pets.rarityWeights;
  const r = rng.weighted(weights);
  out.rarity = (r < 0 ? 0 : r) as PetRarity;
  speciesPool(b, kind, recordDepth, pool);
  out.species = pool.length > 0 ? pool[rng.int(0, pool.length - 1)] : 0;
  return out;
}
