/**
 * Lane U (Phase 1 "Feel", ROADMAP opportunity 4). Shop advice: which affordable Tools/Upgrades
 * item is the best buy right now. Pure: the caller passes the balance, the player's current stats
 * and the shop views (EconomyApi.shopItems(), read immediately); nothing here touches ctx.
 *
 * The scoring ports the pacing sim's "greedy best value" shop (tools/sim.ts gainOf / shop()):
 * every candidate gets a relative earning-rate gain g (rate after / rate now - 1, from the same
 * analytic trip model, economy/rate.ts tripRate) and scores g / cost. The highest score wins.
 * Per kind, as in the sim:
 *  - tool:        dig power -> rate gain x 1.6 (a better tool also reaches richer layers sooner).
 *  - backpack:    capacity (the view's next value already counts Hauler pets).
 *  - liftSpeed:   m/s.
 *  - lamp:        0.6 x the relative gain in ore seen per row (reach = lamp radius, at most the
 *                 diggable half-width); past that width it is worth a small comfort value.
 *  - luck:        + upgrades.luck.step of bump chance (capped at economy.luckCap).
 *  - supports:    0.12 x step once rumbles can happen (deepest this field > 30 m), else 0.
 *  - cooling:     0.5 x step while working in Magma, else 0.
 *  - petSlots:    a flat pet's worth while a hatched pet waits on the bench, else 0.
 *  - nightShift:  the small comfort value (offline time is not simulated).
 * Allocation-free after module load (scratch inputs/results are reused).
 */
import type { Balance } from '../config/balance';
import type { ShopItemView } from '../core/contracts';
import { MAX_REACH, newRateResult, tripRate, type RateInputs } from './rate';

export type BuyKind = ShopItemView['kind'];

/** The player's stats right now (EconomyApi getters plus a few state facts). */
export interface AdviceStats {
  /** economy.digPower() */
  power: number;
  /** economy.backpackCapacity() */
  capacity: number;
  /** economy.liftSpeed() */
  liftSpeed: number;
  /** economy.lampRadius() */
  lampRadius: number;
  /** economy.luck() (0..luckCap) */
  luck: number;
  /** economy.permanentMult() */
  valueMult: number;
  /** Row the player works at (the return point; 0 on a fresh field). */
  row: number;
  /** Deepest metres reached in this field (rumbles start past 30 m). */
  fieldDepthM: number;
  /** The work row is in Magma. */
  inMagma: boolean;
  /** Hatched pets that are not equipped. */
  benchPets: number;
  /** Roadmap Phase 2: tool tier (state.tool.tier), for the tool gate. Omitted = no gate. */
  toolTier?: number;
  /** Roadmap Phase 2: the half-value overflow is open (economy.overflowCapacity() > 0). */
  overflowOn?: boolean;
}

/** Sim POLICY.comfortGain: the small value a player gives a purely comfort upgrade. */
export const COMFORT_GAIN = 0.015;
/** Sim: tools also speed descent into richer layers. */
export const TOOL_GAIN_MULT = 1.6;
/** Sim: the lamp is valued for the ore it reveals, at 0.6 of the extra ore per row. */
export const LAMP_GAIN_MULT = 0.6;
/** Sim: rumbles start below 30 m; supports are worth 0.12 x their step there. */
export const SUPPORTS_FROM_M = 30;
export const SUPPORTS_GAIN_MULT = 0.12;
export const COOLING_GAIN_MULT = 0.5;
/**
 * One more equipped pet: the sim scores the best benched pet by its ability; a flat 5% stands in
 * for it here (digger and magnet pets at strength 1 are worth about that).
 */
export const PET_SLOT_GAIN = 0.05;

const inp: RateInputs = { power: 1, speedMult: 1, capacity: 10, liftSpeed: 5, row: 0, reach: 3, luck: 0, valueMult: 1, overheadS: 16 };
const out = newRateResult();

function fill(b: Balance, s: AdviceStats): RateInputs {
  inp.power = s.power;
  inp.speedMult = 1;
  inp.capacity = s.capacity;
  inp.liftSpeed = s.liftSpeed;
  inp.row = Math.max(0, s.row | 0);
  inp.reach = Math.min(MAX_REACH, s.lampRadius);
  inp.luck = s.luck;
  inp.valueMult = s.valueMult > 0 ? s.valueMult : 1;
  inp.overheadS = b.economy.surfaceOverheadS;
  inp.toolTier = s.toolTier;
  inp.overflowOn = s.overflowOn === true;
  return inp;
}

/** The tool tier a dig power belongs to (levels add at most +75%, below the next tier's base power). */
export function tierOfPower(b: Balance, power: number): number {
  let t = 0;
  for (let i = 0; i < b.tools.tiers.length; i++) if (b.tools.tiers[i].power <= power + 1e-9) t = i;
  return t;
}

/** Relative earning-rate gain of buying `item` (0 when it adds nothing now). */
export function gainOf(b: Balance, s: AdviceStats, item: ShopItemView): number {
  const r = fill(b, s);
  const r0 = tripRate(b, r, out).coinsPerS;
  if (!(r0 > 0)) return 0;
  let g = 0;
  switch (item.kind) {
    case 'tool':
      r.power = item.next;
      // A new tier can also clear the tool gate of the work row's layer (Roadmap Phase 2).
      if (r.toolTier !== undefined) r.toolTier = Math.max(r.toolTier, tierOfPower(b, item.next));
      g = (tripRate(b, r, out).coinsPerS / r0 - 1) * TOOL_GAIN_MULT;
      break;
    case 'backpack':
      r.capacity = item.next;
      g = tripRate(b, r, out).coinsPerS / r0 - 1;
      break;
    case 'liftSpeed':
      r.liftSpeed = item.next;
      g = tripRate(b, r, out).coinsPerS / r0 - 1;
      break;
    case 'lamp': {
      const ore0 = tripRate(b, r, out).orePerRow;
      r.reach = Math.min(MAX_REACH, item.next);
      g = ore0 > 0 ? LAMP_GAIN_MULT * (tripRate(b, r, out).orePerRow / ore0 - 1) : 0;
      if (g <= 0) g = COMFORT_GAIN;
      break;
    }
    case 'luck':
      // One level's step from the balance (the view rounds luck to whole percent).
      r.luck = Math.min(b.economy.luckCap, r.luck + b.upgrades.luck.step);
      g = tripRate(b, r, out).coinsPerS / r0 - 1;
      break;
    case 'supports':
      g = s.fieldDepthM > SUPPORTS_FROM_M ? SUPPORTS_GAIN_MULT * b.upgrades.supports.step : 0;
      break;
    case 'cooling':
      g = s.inMagma ? COOLING_GAIN_MULT * b.upgrades.cooling.step : 0;
      break;
    case 'petSlots':
      g = s.benchPets > 0 ? PET_SLOT_GAIN : 0;
      break;
    case 'nightShift':
      g = COMFORT_GAIN;
      break;
  }
  return Number.isFinite(g) && g > 0 ? g : 0;
}

/** Score of one item: gain per coin (0 = not a candidate). */
export function scoreOf(b: Balance, s: AdviceStats, item: ShopItemView): number {
  if (!item.affordable || item.maxed || item.locked || !(item.cost > 0)) return 0;
  return gainOf(b, s, item) / item.cost;
}

/**
 * The best buy among the affordable items `allow` lets through (hidden cards never win), or null
 * when nothing affordable adds anything. Ties keep the first item in shop order (the tool first).
 */
export function bestBuy(
  b: Balance,
  s: AdviceStats,
  items: readonly ShopItemView[],
  allow?: (kind: BuyKind) => boolean,
): BuyKind | null {
  let best: BuyKind | null = null;
  let bestScore = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (allow && !allow(it.kind)) continue;
    const sc = scoreOf(b, s, it);
    if (sc > bestScore) {
      bestScore = sc;
      best = it.kind;
    }
  }
  return best;
}
