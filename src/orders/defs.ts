/**
 * Roadmap Phase 3, lane O: the Work Order designs (ROADMAP.md opportunity 3).
 *
 * ORDER_DEFS index = the order's id in the save (OrderSlot.def) AND its Museum stamp slot
 * (state.stamps[i]): append new designs at the end, never reorder or delete (retire one by making
 * it never eligible). At most STAMP_COUNT designs.
 *
 * Each design names:
 *  - its text, in the Inspector's voice: `orders.text.<key>` (params {n} target, {v} the target as a
 *    coin amount, {m} the combo multiplier); `orders.text.<key>.one` when the target is 1 and `one`;
 *  - its stamp's name in the Museum stamp book: `orders.stamp.<key>`;
 *  - the metric it counts (a bus event plus the filter fields below), see src/orders/orders.ts;
 *  - when it can be offered: `home` (a layer mechanic: only while the player works in that layer
 *    with BALANCE.orders.layerRoomM metres of it left), `from`/`to` (working-layer range) and
 *    `need` (a state check). The working layer is the layer of the field's deepest metre: the
 *    lift only goes back down there, so layers above it are out of reach.
 *  - its kind (the three dailies come from three different kinds when possible, never three of one).
 * Targets and pick weights live in BALANCE.orders (targets / weights, by key).
 */
import { LAYER, RARITY } from '../core/ids';

/** What an order counts. Plain numbers so the per-event dispatch is a cheap comparison. */
export const METRIC = {
  /** 'block:broken' by the player (dig, chain, blast); `wall` = wall cells only. */
  blocks: 0,
  /** 'depth:changed' past the field's deepest metre: metres of new ground. */
  metres: 1,
  /** 'sell' with a full backpack (count >= capacity). */
  fullPacks: 2,
  /** 'sell': coins. */
  sellCoins: 3,
  /** 'grade:stamped' with grade >= minGrade (GRADES index). */
  grade: 4,
  /** 'purchase' (tools and upgrades). */
  purchase: 5,
  /** 'pet:hatched'. */
  hatch: 6,
  /** 'rival:overtake' by the player. */
  overtake: 7,
  /** 'rumble:escaped'. */
  rumble: 8,
  /** 'ore:collected' with the filters: layer, minRarity, golden, goldRush. */
  ore: 9,
  /** 'block:broken' with cause 'pet' (Digger pets). */
  petDigs: 10,
  pot: 11,
  /** 'fault:chain' with more than one cell. */
  fault: 12,
  gas: 13,
  /** 'combo' reaching the combo multiplier (BALANCE.orders.targets.comboMult). */
  combo: 14,
  /** 'heat:cooled' by a blue frost rock. */
  frost: 15,
  float: 16,
  /** 'find:found' or 'fossil:found' (duplicates too: digging one up is the job). */
  finds: 17,
  /** Daily orders claimed this week (the weekly meta order). */
  signOff: 18,
  /** 'lode:ended' won by the player. */
  lode: 19,
  /** Roadmap Phase 7: 'fever:start' (the player fired Dig Fever). */
  fever: 20,
} as const;
export type MetricId = (typeof METRIC)[keyof typeof METRIC];

export type OrderKind = 'dig' | 'haul' | 'ore' | 'mech' | 'life' | 'week';

/** Extra eligibility checks (src/orders/orders.ts eligible()). */
export type OrderNeed = 'none' | 'pet' | 'digger' | 'crews' | 'rumble' | 'lode' | 'finds' | 'fever';

export interface OrderDef {
  key: string;
  weekly: boolean;
  kind: OrderKind;
  metric: MetricId;
  /** blocks: wall cells only. */
  wall: boolean;
  /** ore: only ore from this layer (-1 = any). */
  layer: number;
  /** ore: lowest rarity that counts (-1 = any). */
  minRarity: number;
  /** ore: Golden or Rainbow only. */
  golden: boolean;
  /** ore: only during a Gold Rush. */
  goldRush: boolean;
  /** grade: lowest GRADES index that counts (B = 2, A = 3). */
  minGrade: number;
  /** A layer mechanic: offered only while working in this layer with room left (-1 = none). */
  home: number;
  /** Working-layer range it is offered in. */
  from: number;
  to: number;
  need: OrderNeed;
  /** An `orders.text.<key>.one` exists for a target of 1. */
  one: boolean;
}

function def(key: string, kind: OrderKind, metric: MetricId, o: Partial<OrderDef> = {}): OrderDef {
  return {
    key,
    weekly: kind === 'week',
    kind,
    metric,
    wall: false,
    layer: -1,
    minRarity: -1,
    golden: false,
    goldRush: false,
    minGrade: 0,
    home: -1,
    from: LAYER.Topsoil,
    to: LAYER.Void,
    need: 'none',
    one: false,
    ...o,
  };
}

export const ORDER_DEFS: readonly OrderDef[] = [
  // ---- daily: digging ---------------------------------------------------------------------
  def('blocks', 'dig', METRIC.blocks),
  def('walls', 'dig', METRIC.blocks, { wall: true }),
  def('metres', 'dig', METRIC.metres),
  // ---- daily: trips and selling -----------------------------------------------------------
  def('fullPacks', 'haul', METRIC.fullPacks),
  def('gradeB', 'haul', METRIC.grade, { minGrade: 2 }),
  def('sellCoins', 'haul', METRIC.sellCoins),
  // ---- daily: the rest of the game ----------------------------------------------------------
  def('upgrades', 'life', METRIC.purchase),
  def('hatch', 'life', METRIC.hatch, { need: 'pet', one: true }),
  def('overtakes', 'life', METRIC.overtake, { need: 'crews' }),
  def('rumble', 'life', METRIC.rumble, { need: 'rumble', one: true }),
  def('goldRush', 'ore', METRIC.ore, { goldRush: true }),
  def('petDigs', 'life', METRIC.petDigs, { need: 'digger' }),
  // ---- daily: ore ---------------------------------------------------------------------------
  def('rareClay', 'ore', METRIC.ore, { layer: LAYER.Clay, minRarity: RARITY.Rare, home: LAYER.Clay }),
  def('epicDeep', 'ore', METRIC.ore, { minRarity: RARITY.Epic, from: LAYER.Stone }),
  def('legendary', 'ore', METRIC.ore, { minRarity: RARITY.Legendary, from: LAYER.Crystal, one: true }),
  // ---- daily: layer mechanics (SPEC §3.1) ----------------------------------------------------
  def('pots', 'mech', METRIC.pot, { home: LAYER.Clay }),
  def('faults', 'mech', METRIC.fault, { home: LAYER.Stone }),
  def('gas', 'mech', METRIC.gas, { home: LAYER.Basalt }),
  def('combo', 'mech', METRIC.combo, { home: LAYER.Crystal, one: true }),
  def('frost', 'mech', METRIC.frost, { home: LAYER.Magma }),
  def('floats', 'mech', METRIC.float, { home: LAYER.Void }),
  // ---- weekly ---------------------------------------------------------------------------------
  def('signOff', 'week', METRIC.signOff),
  def('weekMetres', 'week', METRIC.metres),
  def('gradeA', 'week', METRIC.grade, { minGrade: 3 }),
  def('finds', 'week', METRIC.finds, { need: 'finds' }),
  def('golden', 'week', METRIC.ore, { golden: true, one: true }),
  def('mythic', 'week', METRIC.ore, { minRarity: RARITY.Mythic, from: LAYER.Crystal, one: true }),
  def('lode', 'week', METRIC.lode, { need: 'lode', one: true }),
  // Roadmap Phase 7: offered once the player has fired Dig Fever at least once.
  def('fever', 'life', METRIC.fever, { need: 'fever', one: true }),
];

/** Index of a design by key (tests, debug), or -1. */
export function orderIndex(key: string): number {
  for (let i = 0; i < ORDER_DEFS.length; i++) if (ORDER_DEFS[i].key === key) return i;
  return -1;
}

/** i18n keys, built once (list() runs at the HUD rate while the clipboard is open). */
export const ORDER_TEXT: readonly string[] = ORDER_DEFS.map((d) => 'orders.text.' + d.key);
export const ORDER_TEXT_ONE: readonly string[] = ORDER_DEFS.map((d) => 'orders.text.' + d.key + (d.one ? '.one' : ''));
export const ORDER_STAMP: readonly string[] = ORDER_DEFS.map((d) => 'orders.stamp.' + d.key);
