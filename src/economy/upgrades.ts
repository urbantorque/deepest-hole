/**
 * Lane C. Tool and upgrade curves (SPEC §4 "Upgrades"). Pure functions of Balance.
 *
 * Tools are one linear track (DECISIONS: Lane C): Shovel -> Pickaxe -> Pickaxe +1..+5 -> Iron Drill
 * -> ... -> Void Laser +5. `buy('tool')` always buys the next step. The Shovel has no levels
 * (BALANCE.tools.starterLevels), so the first tool purchase is the Pickaxe (SPEC §13 FTUE).
 * Power = tier power x (1 + 0.15 x level). Upgrade cost = base x growth^level.
 */
import type { Balance } from '../config/balance';
import type { UpgradeKind } from '../core/ids';

export interface ToolStep {
  tier: number;
  level: number;
}

export function toolLevelsOf(b: Balance, tier: number): number {
  return tier === 0 ? b.tools.starterLevels : b.tools.levelsPerTier;
}

export function toolPower(b: Balance, tier: number, level: number): number {
  const t = b.tools.tiers[Math.max(0, Math.min(b.tools.tiers.length - 1, tier))];
  return t.power * (1 + b.tools.levelPowerBonus * level);
}

/** The step after (tier, level), written into `out`; false when maxed. */
export function nextToolStep(b: Balance, tier: number, level: number, out: ToolStep): boolean {
  if (level < toolLevelsOf(b, tier)) {
    out.tier = tier;
    out.level = level + 1;
    return true;
  }
  if (tier + 1 < b.tools.tiers.length) {
    out.tier = tier + 1;
    out.level = 0;
    return true;
  }
  return false;
}

function nextTierCost(b: Balance, tier: number): number {
  const tiers = b.tools.tiers;
  return tier + 1 < tiers.length ? tiers[tier + 1].cost : tiers[tier].cost * b.tools.lastTierNextCostMult;
}

/** Cost of the purchase that results in (tier, level). level 0 = buying the tier itself. */
export function toolStepCost(b: Balance, tier: number, level: number): number {
  if (level <= 0) return b.tools.tiers[tier].cost;
  return Math.round(b.tools.levelBaseFrac * nextTierCost(b, tier) * Math.pow(b.tools.costGrowth, level - 1));
}

export function upgradeMax(b: Balance, kind: UpgradeKind): number {
  return b.upgrades[kind].max;
}

/** Cost to go from `level` to `level + 1`. */
export function upgradeCost(b: Balance, kind: UpgradeKind, level: number): number {
  const u = b.upgrades[kind];
  return Math.round(u.base * Math.pow(u.growth, level));
}

/**
 * The upgrade's own effect at `level` (no pets):
 *  backpack: capacity (ore) · liftSpeed: m/s · lamp: radius (blocks) · luck: bump chance 0..1 ·
 *  supports: rumble reduction 0..1 · cooling: heat-gain reduction 0..1 · nightShift: offline cap (hours) ·
 *  petSlots: equip slots.
 */
export function upgradeValue(b: Balance, kind: UpgradeKind, level: number): number {
  const u = b.upgrades;
  switch (kind) {
    case 'backpack': {
      const p = u.backpack;
      if (level <= p.earlyLevels) return p.start + p.earlyStep * level;
      const early = p.start + p.earlyStep * p.earlyLevels;
      const late = level - p.earlyLevels;
      // Every level adds at least one slot (a purchase that rounds to nothing feels broken).
      return Math.max(early + late, Math.round(early * Math.pow(1 + p.lateStepFrac, late)));
    }
    case 'liftSpeed':
      return u.liftSpeed.start + u.liftSpeed.step * level;
    case 'lamp':
      return Math.min(u.lamp.cap, u.lamp.start + u.lamp.step * level);
    case 'luck':
      return u.luck.step * level;
    case 'supports':
      return Math.min(u.supports.cap, u.supports.step * level);
    case 'cooling':
      return Math.min(u.cooling.cap, u.cooling.step * level);
    case 'nightShift': {
      const caps = u.nightShift.capsHours;
      return caps[Math.max(0, Math.min(caps.length - 1, level))];
    }
    case 'petSlots':
      return Math.min(u.petSlots.cap, u.petSlots.start + level);
  }
}

/** Upgrades that are locked until a record depth (SPEC §4: Cooling Suit unlocks at 600 m). */
export function upgradeLocked(b: Balance, kind: UpgradeKind, recordDepth: number): boolean {
  return kind === 'cooling' && recordDepth < b.upgrades.cooling.unlockDepth;
}
