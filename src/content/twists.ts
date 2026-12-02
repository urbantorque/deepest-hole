/**
 * Roadmap Phase 3 (lane G): Field twists, the rebirth ladder that changes the game (ROADMAP
 * opportunity 3). From Field #2 on, every field has one twist; Field #1 is 'none'.
 *
 * Twists are RUNTIME effects only: the world is regenerated from the field seed and never knows
 * about them. Every place a twist applies reads it through one helper, twistFx(state), a frozen
 * table row (zero allocation), and multiplies or adds its own numbers:
 *  - crystalRich  economy/mutations.ts rollMutation (a Crystal mutation on a share of all ore),
 *                 economy/economy.ts (Crystal combos pay more)
 *  - goldVeins    mutations.ts (Golden more often), economy.ts collectOre (Golden worth more)
 *  - doubleWorms  mechanics/worms.ts (longer boost, a casting per worm), events/wendy.ts (Wendy
 *                 casts in every column of your lane)
 *  - secondWendy  events/wendy.ts WendyTwists (her twin passes on Gold Rush and Crystal Rain)
 *  - fossilBeds   economy.ts (plain dig breaks turn up Fossil eggs now and then)
 *  - potLuck      mechanics/pots.ts (pots pay more; stray pots below Clay)
 *
 * Offers: the Rebirth tab shows two twists for the NEXT field, twistOffers(fieldNumber + 1). The
 * pair is a pure function of the field number (stable across reloads), never 'none', never the
 * same pair two fields running, and every pair comes round once per PAIR_COUNT fields. The rebirth
 * applies the player's pick (state.twistPick) or, with no valid pick, the first offer.
 * Numbers: BALANCE.ladder.twists. Names and one-line effects: `twist.<id>.name` / `.desc` (en.p3g.ts).
 */
import { BALANCE } from '../config/balance';
import { TWIST_IDS, type TwistId } from '../core/ids';
import { Rng, hash1 } from '../core/rng';

/** What a twist changes. Neutral values (the 'none' row) leave the game exactly as it was. */
export interface TwistFx {
  readonly id: TwistId;
  /** Chance an ore with no other mutation turns Crystal (outside Crystal Rain too). */
  readonly crystalShare: number;
  /** A Crystal combo multiplier m pays 1 + (m - 1) x comboBoost. */
  readonly comboBoost: number;
  readonly goldenChanceMult: number;
  /** Golden ore value multiplier; 0 = BALANCE.mutations.golden.mult. */
  readonly goldenMult: number;
  readonly wormBoostMult: number;
  /** Rarity of the casting a broken worm block leaves (-1 = none). */
  readonly wormCasting: number;
  /** Wendy leaves a casting in every column of your lane (not every second one). */
  readonly wendyCastsAll: boolean;
  /** Wendy's twin passes on these event kinds (empty = never). */
  readonly sisterOn: readonly string[];
  readonly fossilEggChance: number;
  readonly fossilEggGapS: number;
  readonly potMult: number;
  readonly strayPotChance: number;
}

const T = BALANCE.ladder.twists;

const NONE: TwistFx = Object.freeze({
  id: 'none',
  crystalShare: 0,
  comboBoost: 1,
  goldenChanceMult: 1,
  goldenMult: 0,
  wormBoostMult: 1,
  wormCasting: -1,
  wendyCastsAll: false,
  sisterOn: Object.freeze([]) as readonly string[],
  fossilEggChance: 0,
  fossilEggGapS: 0,
  potMult: 1,
  strayPotChance: 0,
});

function row(id: TwistId, over: Partial<TwistFx>): TwistFx {
  return Object.freeze({ ...NONE, ...over, id });
}

/** One frozen row per twist id. */
export const TWIST_FX: Readonly<Record<TwistId, TwistFx>> = Object.freeze({
  none: NONE,
  crystalRich: row('crystalRich', { crystalShare: T.crystalRich.crystalShare, comboBoost: T.crystalRich.comboBoost }),
  goldVeins: row('goldVeins', { goldenChanceMult: T.goldVeins.goldenChanceMult, goldenMult: T.goldVeins.goldenMult }),
  doubleWorms: row('doubleWorms', { wormBoostMult: T.doubleWorms.boostMult, wormCasting: T.doubleWorms.castingRarity, wendyCastsAll: true }),
  secondWendy: row('secondWendy', { sisterOn: Object.freeze([...T.secondWendy.onEvents]) }),
  fossilBeds: row('fossilBeds', { fossilEggChance: T.fossilBeds.eggChance, fossilEggGapS: T.fossilBeds.minGapS }),
  potLuck: row('potLuck', { potMult: T.potLuck.potMult, strayPotChance: T.potLuck.strayChance }),
});

/** A known twist id, else 'none' (old or edited saves). */
export function validTwist(id: unknown): TwistId {
  return typeof id === 'string' && (TWIST_IDS as readonly string[]).indexOf(id) >= 0 ? (id as TwistId) : 'none';
}

/** The live twist's effects: read where they apply (allocation-free). */
export function twistFx(state: { twist: TwistId }): TwistFx {
  return TWIST_FX[state.twist] ?? NONE;
}

// ---- offers ------------------------------------------------------------------------------------

/** Twists that can be offered (everything but 'none'). */
export const OFFERABLE_TWISTS: readonly TwistId[] = TWIST_IDS.filter((id) => id !== 'none');

const OFFER_SEED = (BALANCE.world.seed ^ 0x7f15e3a1) >>> 0;

/** Every unordered pair of offerable twists, in a fixed shuffled order. */
const PAIRS: readonly (readonly [TwistId, TwistId])[] = (() => {
  const out: [TwistId, TwistId][] = [];
  const n = OFFERABLE_TWISTS.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) out.push([OFFERABLE_TWISTS[i], OFFERABLE_TWISTS[j]]);
  const rng = new Rng(OFFER_SEED);
  for (let i = out.length - 1; i > 0; i--) {
    const k = Math.floor(rng.next() * (i + 1));
    const tmp = out[i];
    out[i] = out[k];
    out[k] = tmp;
  }
  return out.map((p) => Object.freeze(p) as readonly [TwistId, TwistId]);
})();

export const PAIR_COUNT = PAIRS.length;

/**
 * Step through the shuffled pairs by a stride coprime with their count: neighbouring fields never
 * get the same pair, and every pair comes round once per PAIR_COUNT fields.
 */
const STRIDE = ((): number => {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  for (let s = 4; s < PAIRS.length; s++) if (gcd(s, PAIRS.length) === 1) return s;
  return 1;
})();

const offerCache: { field: number; pair: [TwistId, TwistId] } = { field: -1, pair: ['crystalRich', 'goldVeins'] };

/**
 * The two twists offered for `fieldNumber` (>= 2), first = the default. Reused tuple: copy it to
 * keep it. Field #1 (and below) has no twist: returns ['none', 'none'].
 */
export function twistOffers(fieldNumber: number): readonly [TwistId, TwistId] {
  const f = Math.floor(Number.isFinite(fieldNumber) ? fieldNumber : 1);
  if (f === offerCache.field) return offerCache.pair;
  offerCache.field = f;
  if (f < 2) {
    offerCache.pair[0] = 'none';
    offerCache.pair[1] = 'none';
    return offerCache.pair;
  }
  const k = f - 2;
  const idx = (((k * STRIDE) % PAIR_COUNT) + PAIR_COUNT) % PAIR_COUNT;
  const p = PAIRS[idx];
  // Which of the two leads (the default) is seeded too, so a pair seen again may read the other way.
  const flip = (hash1(OFFER_SEED, f) & 1) === 1;
  offerCache.pair[0] = flip ? p[1] : p[0];
  offerCache.pair[1] = flip ? p[0] : p[1];
  return offerCache.pair;
}

/**
 * The twist a field starts with: the pick when it is one of that field's offers, else the first
 * offer (the Rebirth tab shows that one as chosen until the player picks).
 */
export function resolveTwist(fieldNumber: number, pick: TwistId): TwistId {
  const o = twistOffers(fieldNumber);
  if (o[0] === 'none') return 'none';
  return pick === o[0] || pick === o[1] ? pick : o[0];
}
