/**
 * Lane C. Shop logic (SPEC §4 "Upgrades", §15 hub Tools/Upgrades tabs): item views and purchases.
 *
 * ShopItemView semantics (for Lane D):
 *  - kind 'tool': the NEXT tool step. nameKey = the tool you get (`tool.<id>`), level = its level
 *    after buying (0 = a new tier, 1..5 = "+1".."+5"). current/next = dig power now / after.
 *  - upgrades: nameKey `upgrade.<kind>`, level = levels owned now. current/next = effect now / after:
 *    backpack capacity (incl. Hauler pets), lift m/s, lamp radius (incl. Glow pets), luck/supports/
 *    cooling in whole percent (0..100), Night Shift cap in hours, pet slots.
 *  - maxed: nothing left to buy (cost 0). locked: Cooling Suit before record depth 600 m.
 */
import type { Balance } from '../config/balance';
import type { ShopItemView } from '../core/contracts';
import { UPGRADE_KINDS, type UpgradeKind } from '../core/ids';
import type { GameState } from '../core/state';
import { nextToolStep, toolPower, toolStepCost, upgradeCost, upgradeLocked, upgradeMax, type ToolStep } from './upgrades';

export type ShopKind = 'tool' | UpgradeKind;
export const SHOP_KINDS: readonly ShopKind[] = ['tool', ...UPGRADE_KINDS];

/** Display value of an upgrade at a level (lets the economy add pet bonuses). */
export type EffectFn = (kind: UpgradeKind, level: number) => number;

const step: ToolStep = { tier: 0, level: 0 };

/** Cost of the next purchase of `kind`, or -1 if maxed/locked. */
export function nextCost(b: Balance, state: GameState, kind: ShopKind): number {
  if (kind === 'tool') {
    if (!nextToolStep(b, state.tool.tier, state.tool.level, step)) return -1;
    return toolStepCost(b, step.tier, step.level);
  }
  if (upgradeLocked(b, kind, state.recordDepth)) return -1;
  const lvl = state.upgrades[kind] ?? 0;
  if (lvl >= upgradeMax(b, kind)) return -1;
  return upgradeCost(b, kind, lvl);
}

export function newShopItemView(kind: ShopKind): ShopItemView {
  return { kind, nameKey: '', level: 0, maxed: false, locked: false, cost: 0, affordable: false, current: 0, next: 0 };
}

function pct(v: number): number {
  return Math.round(v * 100);
}

/** Fill a reusable view for `kind`. */
export function fillShopItem(b: Balance, state: GameState, kind: ShopKind, effect: EffectFn, view: ShopItemView): ShopItemView {
  view.kind = kind;
  if (kind === 'tool') {
    const t = state.tool;
    const has = nextToolStep(b, t.tier, t.level, step);
    view.locked = false;
    view.maxed = !has;
    view.current = toolPower(b, t.tier, t.level);
    if (has) {
      view.nameKey = 'tool.' + b.tools.tiers[step.tier].id;
      view.level = step.level;
      view.cost = toolStepCost(b, step.tier, step.level);
      view.next = toolPower(b, step.tier, step.level);
    } else {
      view.nameKey = 'tool.' + b.tools.tiers[t.tier].id;
      view.level = t.level;
      view.cost = 0;
      view.next = view.current;
    }
  } else {
    const lvl = state.upgrades[kind] ?? 0;
    const max = upgradeMax(b, kind);
    view.nameKey = 'upgrade.' + kind;
    view.level = lvl;
    view.locked = upgradeLocked(b, kind, state.recordDepth);
    view.maxed = lvl >= max;
    view.cost = view.maxed ? 0 : upgradeCost(b, kind, lvl);
    const isPct = kind === 'luck' || kind === 'supports' || kind === 'cooling';
    const cur = effect(kind, lvl);
    const nxt = view.maxed ? cur : effect(kind, lvl + 1);
    view.current = isPct ? pct(cur) : cur;
    view.next = isPct ? pct(nxt) : nxt;
  }
  view.affordable = !view.maxed && !view.locked && state.coins >= view.cost;
  return view;
}

/** Apply a purchase that has already been paid for. Returns the new level (tool: level within the tier). */
export function applyPurchase(b: Balance, state: GameState, kind: ShopKind): number {
  if (kind === 'tool') {
    if (nextToolStep(b, state.tool.tier, state.tool.level, step)) {
      state.tool.tier = step.tier;
      state.tool.level = step.level;
    }
    return state.tool.level;
  }
  const lvl = (state.upgrades[kind] ?? 0) + 1;
  state.upgrades[kind] = lvl;
  if (kind === 'petSlots') {
    const slots = Math.min(b.upgrades.petSlots.cap, b.upgrades.petSlots.start + lvl);
    while (state.equipped.length < slots) state.equipped.push(-1);
  }
  return lvl;
}
