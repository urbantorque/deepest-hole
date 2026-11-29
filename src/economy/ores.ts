/**
 * Lane C. Ore value maths (SPEC §4, ARCHITECTURE §5 "Ore value"). Pure functions of Balance so the
 * pacing sim (tools/sim.ts) runs the exact same maths as the game.
 *
 * value = base[rarity] x layerMult x mutation x (goldRush ? 2 : 1) x extraMult (combo) x permanentMult x (oreBoost ? 2 : 1)
 * Luck (ARCHITECTURE §12): generation fixes each ore's rarity; on collection a `luck` chance bumps it
 * one tier ("Lucky!"). Secret is never reached above BALANCE.rarity.secretMinDepth.
 */
import type { Balance } from '../config/balance';
import { layerOfRow } from '../core/field';
import { RARITY, type LayerId, type MutationId, type RarityId } from '../core/ids';
import type { Rng } from '../core/rng';
import { mutationMult } from './mutations';

/** Exact (unrounded) ore value. */
export function oreValueRaw(
  b: Balance,
  rarity: RarityId,
  layer: LayerId,
  mutation: MutationId,
  goldRush: boolean,
  extraMult: number,
  permanentMult: number,
  boost: boolean,
): number {
  let v = b.rarity.baseValue[rarity] * b.layers[layer].valueMult * mutationMult(b, mutation);
  if (goldRush) v *= b.mutations.goldRushMult;
  v *= extraMult > 0 ? extraMult : 1;
  v *= permanentMult;
  if (boost) v *= b.ads.oreBoostMult;
  return v;
}

/** Ore value in whole coins (min 1): what pops, what goes in the backpack. */
export function oreValue(
  b: Balance,
  rarity: RarityId,
  layer: LayerId,
  mutation: MutationId,
  goldRush: boolean,
  extraMult: number,
  permanentMult: number,
  boost: boolean,
): number {
  return Math.max(1, Math.round(oreValueRaw(b, rarity, layer, mutation, goldRush, extraMult, permanentMult, boost)));
}

/** Highest rarity reachable at row y (Secret only below secretMinDepth). */
export function maxRarityAt(b: Balance, row: number): RarityId {
  return row >= b.rarity.secretMinDepth ? RARITY.Secret : RARITY.Mythic;
}

/** Luck roll: with probability `luck`, bump one tier (never past maxRarityAt). Consumes one roll only if luck > 0. */
export function luckBump(b: Balance, rng: Rng, rarity: RarityId, luck: number, row: number): RarityId {
  if (luck <= 0 || rarity >= maxRarityAt(b, row)) return rarity;
  return rng.next() < luck ? ((rarity + 1) as RarityId) : rarity;
}

/** Rarity weights for a row (Secret zeroed above secretMinDepth). Writes into `out`. */
export function rarityWeightsAt(b: Balance, row: number, out: number[]): number[] {
  const w = b.rarity.weightsByLayer[layerOfRow(row)];
  out.length = w.length;
  for (let i = 0; i < w.length; i++) out[i] = w[i];
  if (row < b.rarity.secretMinDepth && out.length > RARITY.Secret) out[RARITY.Secret] = 0;
  return out;
}

const tmpW: number[] = [];
/**
 * Expected base value (x layer mult) of one ore generated at row y, including the luck bump,
 * before mutations/events/permanent multipliers. Used by the rate model, offline rate and sim.
 */
export function expectedOreValueAt(b: Balance, row: number, luck: number): number {
  const w = rarityWeightsAt(b, row, tmpW);
  const maxR = maxRarityAt(b, row);
  const base = b.rarity.baseValue;
  let total = 0;
  let acc = 0;
  for (let r = 0; r < w.length; r++) {
    if (w[r] <= 0) continue;
    total += w[r];
    const up = r < maxR ? base[r + 1] : base[r];
    acc += w[r] * ((1 - luck) * base[r] + luck * up);
  }
  if (total <= 0) return 0;
  return (acc / total) * b.layers[layerOfRow(row)].valueMult;
}

/** Effective block HP at row y (layer HP, Void +10% per 50 m below its start), x wall multiplier. */
export function blockHpAt(b: Balance, row: number, wall: boolean): number {
  const layer = layerOfRow(Math.max(0, row));
  let hp = b.layers[layer].hp;
  if (layer === b.layers.length - 1) {
    const below = Math.max(0, row - b.layers[layer].startDepth);
    hp *= 1 + b.voidHpGrowthPer50m * Math.floor(below / 50);
  }
  return wall ? hp * b.world.wallHpMult : hp;
}

/** Ore chance of a normal (non-wall) cell at row y, following the FTUE density rules in BALANCE.ftue. */
export function oreChanceAt(b: Balance, row: number): number {
  if (row < b.ftue.denseRows) return b.ftue.denseOreChance;
  if (row < b.layers[1].startDepth) return b.ftue.topsoilOreChance;
  return b.world.oreChance;
}

/**
 * Expected ore chance of a spawn-column (shaft) cell at row y: one guaranteed vein ore per window
 * of `world.spawnVein.everyByLayer[layer]` rows plus the normal roll for the other rows
 * (src/world/generation.ts, QA R1-01). In Topsoil: the FTUE rows' guaranteed ore (BALANCE.ftue).
 */
export function shaftOreChanceAt(b: Balance, row: number): number {
  const top = b.layers[1].startDepth;
  if (row < top) return Math.max(oreChanceAt(b, row), b.ftue.spawnColumnOreRows.length / top);
  const p = oreChanceAt(b, row);
  const w = b.world.spawnVein.everyByLayer[layerOfRow(row)] | 0;
  if (w <= 0) return p;
  return 1 / w + (1 - 1 / w) * p;
}
