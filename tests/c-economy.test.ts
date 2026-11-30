/**
 * Lane C: economy maths and EconomyApi behaviour (SPEC §4, §12, §16, §20.2).
 * Built on src/core/testing.ts fakes; expected numbers are derived from BALANCE so tuning never
 * breaks the tests, only real behaviour changes do.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { SPAWN_X, SURFACE_Y } from '../src/core/field';
import { LAYER, MUTATION, RARITY, SPECIAL, UPGRADE_KINDS, type AbilityId, type EventKind, type UpgradeKind } from '../src/core/ids';
import { Rng } from '../src/core/rng';
import { COOLDOWN } from '../src/core/state';
import { FakeWorld, createTestCtx, noopEvents, noopMechanics, noopPets } from '../src/core/testing';
import { createEconomy } from '../src/economy/economy';
import { expectedMutationMult, mutationMult, rollMutation } from '../src/economy/mutations';
import { offlineCapSeconds, offlineCoins, offlineSeconds } from '../src/economy/offline';
import { expectedOreValueAt, luckBump, oreValue } from '../src/economy/ores';
import { permanentMultOf } from '../src/economy/rebirth';
import { toolPower, toolStepCost, upgradeCost, upgradeValue } from '../src/economy/upgrades';

const B = BALANCE;

function econCtx(over: Partial<Ctx> = {}) {
  const ctx = createTestCtx(over);
  ctx.economy = createEconomy(ctx);
  return ctx;
}

function record<K extends keyof GameEvents>(ctx: Ctx, name: K): GameEvents[K][] {
  const out: GameEvents[K][] = [];
  ctx.bus.on(name, (p) => out.push({ ...(p as object) } as GameEvents[K]));
  return out;
}

function petsWith(strengths: Partial<Record<AbilityId, number>>) {
  return { ...noopPets(), strength: (a: AbilityId) => strengths[a] ?? 0 };
}

describe('ore value maths', () => {
  it('multiplies base x layer x mutation x gold rush x combo x permanent x boost', () => {
    const base = B.rarity.baseValue[RARITY.Rare] * B.layers[LAYER.Stone].valueMult;
    expect(oreValue(B, RARITY.Rare, LAYER.Stone, MUTATION.None, false, 1, 1, false)).toBe(base);
    expect(oreValue(B, RARITY.Rare, LAYER.Stone, MUTATION.Golden, false, 1, 1, false)).toBe(base * B.mutations.golden.mult);
    expect(oreValue(B, RARITY.Rare, LAYER.Stone, MUTATION.Rainbow, false, 1, 1, false)).toBe(base * B.mutations.rainbow.mult);
    expect(oreValue(B, RARITY.Rare, LAYER.Stone, MUTATION.Crystal, false, 1, 1, false)).toBe(base * B.mutations.crystal.mult);
    // Gold Rush x2 stacks with one mutation; combo and permanent multiply on top; 2x Ore boost doubles.
    expect(oreValue(B, RARITY.Rare, LAYER.Stone, MUTATION.Golden, true, 3, 1.5, true)).toBe(
      base * B.mutations.golden.mult * B.mutations.goldRushMult * 3 * 1.5 * B.ads.oreBoostMult,
    );
  });

  it('never pays less than 1 coin and rounds to whole coins', () => {
    expect(oreValue(B, RARITY.Common, LAYER.Topsoil, MUTATION.None, false, 1, 1.05, false)).toBe(1);
    expect(Number.isInteger(oreValue(B, RARITY.Epic, LAYER.Clay, MUTATION.None, false, 1, 1.05, false))).toBe(true);
  });

  it('rolls Rainbow 0.1%, Golden 1%, and Crystal 20% only during Crystal Rain', () => {
    const rng = new Rng(99);
    const N = 400_000;
    const counts = [0, 0, 0, 0];
    for (let i = 0; i < N; i++) counts[rollMutation(B, rng, false)]++;
    expect(counts[MUTATION.Crystal]).toBe(0);
    expect(counts[MUTATION.Rainbow] / N).toBeCloseTo(B.mutations.rainbow.chance, 3);
    expect(counts[MUTATION.Golden] / N).toBeCloseTo(B.mutations.golden.chance, 2);
    const rain = [0, 0, 0, 0];
    for (let i = 0; i < N; i++) rain[rollMutation(B, rng, true)]++;
    const expected = (1 - B.mutations.rainbow.chance - B.mutations.golden.chance) * B.mutations.crystal.chance;
    expect(rain[MUTATION.Crystal] / N).toBeCloseTo(expected, 2);
    expect(mutationMult(B, MUTATION.None)).toBe(1);
    expect(expectedMutationMult(B, true)).toBeGreaterThan(expectedMutationMult(B, false));
  });

  it('luck bumps exactly one tier and never makes Secret above 375 m', () => {
    const rng = new Rng(3);
    expect(luckBump(B, rng, RARITY.Common, 0, 10)).toBe(RARITY.Common);
    expect(luckBump(B, rng, RARITY.Common, 1, 10)).toBe(RARITY.Uncommon);
    expect(luckBump(B, rng, RARITY.Mythic, 1, 100)).toBe(RARITY.Mythic);
    expect(luckBump(B, rng, RARITY.Mythic, 1, B.rarity.secretMinDepth)).toBe(RARITY.Secret);
    expect(luckBump(B, rng, RARITY.Secret, 1, 900)).toBe(RARITY.Secret);
    expect(expectedOreValueAt(B, 100, 0.3)).toBeGreaterThan(expectedOreValueAt(B, 100, 0));
  });

  it('collectOre applies gold rush, crystal rain, combo and permanent multipliers from live systems', () => {
    const live = new Set<EventKind>(['goldRush']);
    const ctx = econCtx({ events: { ...noopEvents(), isActive: (k: EventKind) => live.has(k) } });
    ctx.state.rebirths = 1;
    const got = record(ctx, 'ore:collected');
    expect(ctx.economy.collectOre(SPAWN_X, 80, RARITY.Rare, LAYER.Stone, 2)).toBe(true);
    const g = got[0];
    expect(g.goldRush).toBe(true);
    const expected = oreValue(B, g.rarity, LAYER.Stone, g.mutation, true, 2, 1 + B.rebirth.valueBonusPerRebirth, false);
    expect(g.value).toBe(expected);
    expect(ctx.state.backpack.value).toBe(expected);
    expect(ctx.state.backpack.count).toBe(1);
    expect(ctx.state.trip.oreValue).toBe(expected);
    // During Crystal Rain some ore turns Crystal; outside it never does.
    live.clear();
    live.add('crystalRain');
    let crystal = 0;
    for (let i = 0; i < 200; i++) {
      ctx.economy.clearBackpack();
      ctx.economy.collectOre(SPAWN_X, 80, RARITY.Common, LAYER.Stone);
      if (got[got.length - 1].mutation === MUTATION.Crystal) crystal++;
    }
    expect(crystal).toBeGreaterThan(15);
    live.clear();
    crystal = 0;
    for (let i = 0; i < 200; i++) {
      ctx.economy.clearBackpack();
      ctx.economy.collectOre(SPAWN_X, 80, RARITY.Common, LAYER.Stone);
      if (got[got.length - 1].mutation === MUTATION.Crystal) crystal++;
    }
    expect(crystal).toBe(0);
  });

  it('emits happytime for the first Mythic only while state.happy.mythic is unset', () => {
    const ctx = econCtx();
    const happy = record(ctx, 'happytime');
    ctx.economy.collectOre(SPAWN_X, 400, RARITY.Mythic, LAYER.Crystal);
    expect(happy).toEqual([{ reason: 'mythic' }]);
    ctx.state.happy.mythic = true; // Lane E marks it when it calls platform.happytime()
    ctx.economy.collectOre(SPAWN_X, 400, RARITY.Mythic, LAYER.Crystal);
    expect(happy.length).toBe(1);
  });
});

describe('backpack', () => {
  it('when full, ore is lost with ore:lost + backpack:full and the backpack is unchanged', () => {
    const ctx = econCtx();
    const cap = ctx.economy.backpackCapacity();
    expect(cap).toBe(B.upgrades.backpack.start);
    const full = record(ctx, 'backpack:full');
    const lost = record(ctx, 'ore:lost');
    for (let i = 0; i < cap; i++) expect(ctx.economy.collectOre(SPAWN_X, 5, RARITY.Common, LAYER.Topsoil)).toBe(true);
    expect(full.length).toBe(1); // the moment it fills
    const value = ctx.state.backpack.value;
    expect(ctx.economy.collectOre(SPAWN_X, 6, RARITY.Epic, LAYER.Topsoil)).toBe(false);
    expect(ctx.state.backpack.count).toBe(cap);
    expect(ctx.state.backpack.value).toBe(value);
    expect(lost).toEqual([{ x: SPAWN_X, y: 6, rarity: RARITY.Epic }]);
    expect(full.length).toBe(2);
    expect(full[1].capacity).toBe(cap);
  });

  it('Roadmap Phase 2 overflow: after the first trip, ore past a full backpack is kept at half value until the overflow fills', () => {
    const ctx = econCtx();
    const cap = ctx.economy.backpackCapacity();
    expect(ctx.economy.overflowCapacity()).toBe(0); // first trip: no overflow (FTUE ends at a full backpack)
    ctx.state.stats.trips = B.economy.overflow.afterTrips;
    const room = ctx.economy.overflowCapacity();
    expect(room).toBe(Math.floor(cap * B.economy.overflow.capacityFrac));
    expect(room).toBeGreaterThan(0);
    const got = record(ctx, 'ore:collected');
    const full = record(ctx, 'backpack:full');
    const ofull = record(ctx, 'overflow:full');
    const lost = record(ctx, 'ore:lost');
    for (let i = 0; i < cap; i++) ctx.economy.collectOre(SPAWN_X, 5, RARITY.Common, LAYER.Topsoil);
    expect(full.length).toBe(1);
    expect(got.every((g) => !g.overflow)).toBe(true);
    const before = ctx.state.backpack.value;
    for (let i = 0; i < room; i++) expect(ctx.economy.collectOre(SPAWN_X, 50, RARITY.Rare, LAYER.Clay)).toBe(true);
    expect(ctx.state.backpack.count).toBe(cap); // never past the capacity
    expect(ctx.state.backpack.extra).toBe(room);
    const over = got.slice(cap);
    expect(over.every((g) => g.overflow === true)).toBe(true);
    // Half value (the full value of a plain Rare in Clay, halved).
    const fullRare = oreValue(B, RARITY.Rare, LAYER.Clay, MUTATION.None, false, 1, 1, false);
    const plain = over.find((g) => g.mutation === MUTATION.None && g.rarity === RARITY.Rare)!;
    expect(plain.value).toBe(fullRare * B.economy.overflow.valueMult);
    expect(ctx.state.backpack.value).toBeCloseTo(before + over.reduce((a, g) => a + g.value, 0), 6);
    expect(ofull.length).toBe(1);
    expect(full.length).toBe(1); // backpack:full is not re-sent for overflow ore
    // Past the overflow: lost, as before.
    expect(ctx.economy.collectOre(SPAWN_X, 60, RARITY.Epic, LAYER.Clay)).toBe(false);
    expect(lost.length).toBe(1);
    expect(ctx.state.backpack.extra).toBe(room);
    // Selling pays it all and clears the overflow too; the sale counts every ore.
    const sells = record(ctx, 'sell');
    const v = Math.floor(ctx.state.backpack.value);
    expect(ctx.economy.sellAll()).toBe(v);
    expect(sells[0].count).toBe(cap + room);
    expect(ctx.state.backpack.extra).toBe(0);
  });

  it('Roadmap Phase 2: rides up cap at maxRideS, rides down are faster and cap at maxRideDownS; the tool gate', () => {
    const ctx = econCtx();
    expect(ctx.economy.rideSeconds(30)).toBeCloseTo(30 / B.lift.baseSpeed, 9);
    expect(ctx.economy.rideSeconds(30, 'down')).toBeCloseTo(30 / (B.lift.baseSpeed * B.lift.downSpeedMult), 9);
    expect(ctx.economy.rideSeconds(5000)).toBe(B.lift.maxRideS);
    expect(ctx.economy.rideSeconds(5000, 'down')).toBe(B.lift.maxRideDownS);
    expect(B.lift.maxRideDownS).toBeLessThanOrEqual(B.lift.skipRideMinS); // rides down never offer Skip
    // The gate: a layer whose minTool is above your tier takes underToolHpMult x longer.
    const gated = B.layers.findIndex((l) => (l.minTool ?? 0) > 0);
    expect(gated).toBeGreaterThan(0);
    ctx.state.tool.tier = B.layers[gated].minTool - 1;
    expect(ctx.economy.gateMult(gated as never)).toBe(B.dig.underToolHpMult);
    ctx.state.tool.tier = B.layers[gated].minTool;
    expect(ctx.economy.gateMult(gated as never)).toBe(1);
    expect(ctx.economy.gateMult(LAYER.Topsoil)).toBe(1);
  });

  it('sellAll pays the backpack value once, counts totalEarned, clears it and emits sell', () => {
    const ctx = econCtx();
    const sells = record(ctx, 'sell');
    for (let i = 0; i < 5; i++) ctx.economy.collectOre(SPAWN_X, 30, RARITY.Uncommon, LAYER.Clay);
    const v = ctx.state.backpack.value;
    expect(ctx.economy.sellAll()).toBe(v);
    expect(ctx.state.coins).toBe(v);
    expect(ctx.state.totalEarned).toBe(v);
    expect(ctx.state.backpack.count).toBe(0);
    expect(ctx.state.backpack.byRarity.every((n) => n === 0)).toBe(true);
    expect(sells).toEqual([{ amount: v, count: 5 }]);
    expect(ctx.economy.sellAll()).toBe(0);
    expect(sells.length).toBe(1);
  });

  it('debugFillBackpack fills to capacity with Common ore of the current layer', () => {
    const ctx = econCtx();
    ctx.state.player.y = 80;
    ctx.economy.debugFillBackpack();
    const cap = ctx.economy.backpackCapacity();
    expect(ctx.state.backpack.count).toBe(cap);
    expect(ctx.state.backpack.value).toBe(cap * oreValue(B, RARITY.Common, LAYER.Stone, 0, false, 1, 1, false));
  });

  it('Hauler pets add capacity, Glow lamp, Lucky luck, Cooler slower heat', () => {
    const ctx = econCtx({ pets: petsWith({ hauler: 2, glow: 1.5, lucky: 3.2, cooler: 2.2 }) });
    const base = upgradeValue(B, 'backpack', 0);
    expect(ctx.economy.backpackCapacity()).toBe(Math.round(base * (1 + B.pets.abilities.hauler.capacityBonusFrac * 2)));
    expect(ctx.economy.lampRadius()).toBeCloseTo(B.upgrades.lamp.start + B.pets.abilities.glow.lampBonus * 1.5, 6);
    expect(ctx.economy.luck()).toBeCloseTo(Math.min(B.economy.luckCap, B.pets.abilities.lucky.luckBonus * 3.2), 6);
    expect(ctx.economy.heatGainMult()).toBeCloseTo(1 - Math.min(B.pets.abilities.cooler.maxReduction, B.pets.abilities.cooler.heatReduction * 2.2), 6);
  });
});

describe('block and pull listeners', () => {
  function ctxWithCells(cells: Record<string, Partial<{ ore: number; special: number; crystalColor: number }>>) {
    let crystalCalls: number[] = [];
    const mech = { ...noopMechanics(), onCrystalBroken: (c: number) => (crystalCalls.push(c), 3) };
    const ctx = econCtx({ mechanics: mech });
    const world = new FakeWorld(ctx.bus, (x, y, out) => {
      out.solid = y >= 0;
      out.layer = y >= 375 ? LAYER.Crystal : LAYER.Stone;
      out.hp = 8;
      const c = cells[`${x},${y}`];
      if (c) Object.assign(out, c);
    });
    ctx.world = world;
    return { ctx, crystalCalls: () => crystalCalls, reset: () => (crystalCalls = []) };
  }

  it('collects ore from dig/chain/blast/pet breaks but never from wendy/debug', () => {
    const { ctx } = ctxWithCells({ '25,80': { ore: 2 }, '24,80': { ore: 2 }, '23,80': { ore: 2 }, '22,80': { ore: 2 }, '26,80': { ore: 2 }, '27,80': { ore: 2 } });
    ctx.world.breakCell(25, 80, 'dig');
    ctx.world.breakCell(24, 80, 'chain');
    ctx.world.breakCell(23, 80, 'blast');
    ctx.world.breakCell(22, 80, 'pet');
    expect(ctx.state.backpack.count).toBe(4);
    ctx.world.breakCell(26, 80, 'wendy');
    ctx.world.breakCell(27, 80, 'debug');
    expect(ctx.state.backpack.count).toBe(4);
  });

  it('calls mechanics.onCrystalBroken exactly once per crystal and applies its multiplier', () => {
    const h = ctxWithCells({ '25,400': { ore: 1, special: SPECIAL.Crystal, crystalColor: 2 } });
    const got = record(h.ctx, 'ore:collected');
    h.ctx.world.breakCell(25, 400, 'dig');
    expect(h.crystalCalls()).toEqual([2]);
    const g = got[0];
    expect(g.value).toBe(oreValue(B, g.rarity, LAYER.Crystal, g.mutation, false, 3, 1, false));
  });

  it('a Fossil Egg block adds a fossil egg and emits egg:found', () => {
    const { ctx } = ctxWithCells({ '25,90': { special: SPECIAL.FossilEgg } });
    const found = record(ctx, 'egg:found');
    ctx.world.breakCell(25, 90, 'dig');
    expect(ctx.state.eggs).toEqual([{ id: 1, kind: 'fossil' }]);
    expect(found).toEqual([{ x: 25, y: 90, kind: 'fossil' }]);
  });

  it('ore pulled out of a block (Void drift, Magnet) goes into the backpack', () => {
    const { ctx } = ctxWithCells({ '24,1010': { ore: 3 } });
    expect(ctx.world.pullOre(24, 1010, 'void')).toBe(3);
    expect(ctx.state.backpack.count).toBe(1);
    expect(ctx.state.backpack.byRarity[ctx.state.backpack.byRarity.findIndex((n) => n > 0)]).toBe(1);
  });
});

describe('coins, shop and upgrade curves', () => {
  it('upgrade cost = base x growth^level, strictly increasing', () => {
    for (const k of UPGRADE_KINDS) {
      const u = B.upgrades[k];
      let prev = 0;
      for (let l = 0; l < u.max; l++) {
        const c = upgradeCost(B, k, l);
        expect(c).toBe(Math.round(u.base * Math.pow(u.growth, l)));
        expect(c).toBeGreaterThan(prev);
        prev = c;
      }
    }
  });

  it('tool track: Shovel -> Pickaxe -> 5 levels at +15% each -> next tier', () => {
    expect(toolPower(B, 1, 0)).toBe(B.tools.tiers[1].power);
    expect(toolPower(B, 1, 5)).toBeCloseTo(B.tools.tiers[1].power * (1 + 5 * B.tools.levelPowerBonus), 9);
    expect(toolStepCost(B, 1, 0)).toBe(B.tools.tiers[1].cost);
    const ctx = econCtx();
    ctx.economy.addCoins(1e15, 'grant');
    const steps: string[] = [];
    for (let i = 0; i < 12; i++) {
      expect(ctx.economy.buy('tool')).toBe(true);
      steps.push(`${ctx.state.tool.tier}+${ctx.state.tool.level}`);
    }
    expect(steps).toEqual(['1+0', '1+1', '1+2', '1+3', '1+4', '1+5', '2+0', '2+1', '2+2', '2+3', '2+4', '2+5']);
    expect(ctx.economy.digPower()).toBeCloseTo(toolPower(B, 2, 5), 9);
    while (ctx.economy.buy('tool'));
    expect(ctx.state.tool).toEqual({ tier: B.tools.tiers.length - 1, level: B.tools.levelsPerTier });
    expect(ctx.economy.shopItems().find((v) => v.kind === 'tool')?.maxed).toBe(true);
  });

  it('FTUE: a first sell of 10 Common Topsoil ore always affords the Pickaxe (SPEC §13)', () => {
    const tenCommons = B.upgrades.backpack.start * oreValue(B, RARITY.Common, LAYER.Topsoil, 0, false, 1, 1, false);
    expect(tenCommons).toBeGreaterThanOrEqual(B.tools.tiers[1].cost);
    const ctx = econCtx();
    const view = ctx.economy.shopItems().find((v) => v.kind === 'tool')!;
    expect(view.nameKey).toBe('tool.pickaxe');
    expect(view.cost).toBe(B.tools.tiers[1].cost);
  });

  it('buy() spends exactly the shown cost, levels up, emits purchase; refuses when poor', () => {
    const ctx = econCtx();
    const purchases = record(ctx, 'purchase');
    expect(ctx.economy.buy('backpack')).toBe(false);
    const cost = upgradeCost(B, 'backpack', 0);
    ctx.economy.addCoins(cost, 'grant');
    const view = ctx.economy.shopItems().find((v) => v.kind === 'backpack')!;
    expect(view.cost).toBe(cost);
    expect(view.affordable).toBe(true);
    expect(view.next).toBe(upgradeValue(B, 'backpack', 1));
    expect(ctx.economy.buy('backpack')).toBe(true);
    expect(ctx.state.coins).toBe(0);
    expect(ctx.state.upgrades.backpack).toBe(1);
    expect(ctx.economy.backpackCapacity()).toBe(B.upgrades.backpack.start + B.upgrades.backpack.earlyStep);
    expect(purchases).toEqual([{ item: 'backpack', level: 1, cost }]);
  });

  it('caps: Cooling Suit locked until record depth 600 m, Night Shift 2h->4h->8h, pet slots 3->5', () => {
    const ctx = econCtx();
    ctx.economy.addCoins(1e15, 'grant');
    expect(ctx.economy.shopItems().find((v) => v.kind === 'cooling')!.locked).toBe(true);
    expect(ctx.economy.buy('cooling')).toBe(false);
    ctx.state.recordDepth = B.upgrades.cooling.unlockDepth;
    expect(ctx.economy.buy('cooling')).toBe(true);

    expect(ctx.economy.offlineCapS()).toBe(2 * 3600);
    expect(ctx.economy.buy('nightShift')).toBe(true);
    expect(ctx.economy.offlineCapS()).toBe(4 * 3600);
    expect(ctx.economy.buy('nightShift')).toBe(true);
    expect(ctx.economy.offlineCapS()).toBe(8 * 3600);
    expect(ctx.economy.buy('nightShift')).toBe(false);

    expect(ctx.state.equipped.length).toBe(3);
    expect(ctx.economy.buy('petSlots')).toBe(true);
    expect(ctx.state.equipped).toEqual([-1, -1, -1, -1]);
    expect(ctx.economy.buy('petSlots')).toBe(true);
    expect(ctx.state.equipped.length).toBe(5);
    expect(ctx.economy.buy('petSlots')).toBe(false);

    for (const k of ['lamp', 'supports', 'luck'] as UpgradeKind[]) while (ctx.economy.buy(k));
    const L = B.upgrades.lamp;
    expect(ctx.economy.lampRadius()).toBe(Math.min(L.cap, L.start + L.step * L.max));
    const S = B.upgrades.supports;
    expect(ctx.economy.rumbleReduction()).toBeCloseTo(Math.min(S.cap, S.step * S.max), 9);
    expect(ctx.economy.luck()).toBeLessThanOrEqual(B.economy.luckCap);
  });

  it('spend refuses when short and never goes negative; addCoins counts totalEarned', () => {
    const ctx = econCtx();
    ctx.economy.addCoins(50, 'pot', 1, 2);
    expect(ctx.state.totalEarned).toBe(50);
    expect(ctx.economy.spend(60)).toBe(false);
    expect(ctx.economy.spend(20)).toBe(true);
    expect(ctx.state.coins).toBe(30);
    expect(ctx.state.totalEarned).toBe(50);
  });

  it('ride time is depth / lift speed, capped at 25 s (SPEC §5)', () => {
    const ctx = econCtx();
    expect(ctx.economy.rideSeconds(10)).toBeCloseTo(10 / B.upgrades.liftSpeed.start, 9);
    expect(ctx.economy.rideSeconds(5000)).toBe(B.lift.maxRideS);
    expect(ctx.economy.rideSeconds(-5)).toBe(0);
  });

  it('shopItems reuses its view objects (zero allocation for the 10 Hz hub refresh)', () => {
    const ctx = econCtx();
    const a = ctx.economy.shopItems();
    const b = ctx.economy.shopItems();
    expect(a).toBe(b);
    expect(a.map((v) => v.kind)).toEqual(['tool', ...UPGRADE_KINDS]);
  });
});

describe('2x Ore boost (SPEC §16 placement 1)', () => {
  it('lasts 5 min, doubles ore value, then expires; 10 min cooldown after it ends; idempotent', () => {
    const ctx = econCtx();
    const changes = record(ctx, 'oreBoost:changed');
    const before = ctx.economy.oreValue(RARITY.Rare, LAYER.Stone, 0, false);
    ctx.economy.startOreBoost();
    const until = ctx.clock.now() + B.ads.oreBoostS * 1000;
    expect(ctx.state.cooldowns[COOLDOWN.oreBoostUntil]).toBe(until);
    expect(ctx.state.cooldowns[COOLDOWN.oreBoostReadyAt]).toBe(until + B.ads.oreBoostCooldownS * 1000);
    expect(ctx.economy.oreBoostActive()).toBe(true);
    expect(ctx.economy.oreValue(RARITY.Rare, LAYER.Stone, 0, false)).toBe(before * 2);
    ctx.economy.startOreBoost();
    expect(changes.length).toBe(1);
    ctx.clock.advance(B.ads.oreBoostS + 1);
    expect(ctx.economy.oreBoostActive()).toBe(false);
    expect(changes).toEqual([
      { active: true, until },
      { active: false, until },
    ]);
  });

  it('starts from reward:granted and the coin alternative is ~5 min of earnings', () => {
    const ctx = econCtx();
    ctx.bus.emit('reward:granted', { placement: 'oreBoost' });
    expect(ctx.economy.oreBoostActive()).toBe(true);
    ctx.state.fieldMaxDepth = 120;
    ctx.state.tool = { tier: 2, level: 2 };
    const perS = ctx.economy.earningRatePerS();
    expect(perS).toBeGreaterThan(0);
    expect(ctx.economy.oreBoostCoinCost()).toBe(Math.max(B.ads.oreBoostCoinMin, Math.round(perS * B.ads.oreBoostCoinMinutes * 60)));
  });
});

describe('offline earnings (SPEC §7, §17)', () => {
  it('offline time = clamp(now - lastSeen, 0, cap); clock rollback gives 0', () => {
    expect(offlineSeconds(10_000, 0, 7200)).toBe(10);
    expect(offlineSeconds(0, 10_000, 7200)).toBe(0); // now < lastSeen
    expect(offlineSeconds(1e12, 0, 7200)).toBe(7200);
    expect(offlineSeconds(Number.NaN, 0, 7200)).toBe(0);
    expect(offlineCapSeconds(B, 0)).toBe(2 * 3600);
  });

  it('pays equipped pets rate x min(away, cap), never more than the cap', () => {
    const ctx = econCtx({ pets: { ...noopPets(), offlineRatePerS: () => 2.5 } });
    const cap = ctx.economy.offlineCapS();
    expect(ctx.economy.offlineEarnings(100)).toBe(250);
    expect(ctx.economy.offlineEarnings(cap * 10)).toBe(Math.floor(2.5 * cap));
    expect(ctx.economy.offlineEarnings(-50)).toBe(0);
    expect(offlineCoins(0, 1000, cap)).toBe(0);
  });

  it('adds the collected return-card coins exactly once', () => {
    const ctx = econCtx();
    ctx.bus.emit('offline:collected', { coins: 1234, doubled: true });
    expect(ctx.state.coins).toBe(1234);
  });
});

describe('rebirth (SPEC §12 effect)', () => {
  it('resets coins/tools/upgrades/depth/backpack/field and keeps pets, eggs, finds, fossils, certificates, record', () => {
    const ctx = econCtx();
    const s = ctx.state;
    s.coins = 999_999;
    s.tool = { tier: 5, level: 3 };
    for (const k of UPGRADE_KINDS) s.upgrades[k] = 2;
    s.backpack = { count: 7, value: 7000, byRarity: [7, 0, 0, 0, 0, 0, 0], extra: 0 };
    s.player = { x: 24, y: 1010, returnX: 24, returnY: 1010 };
    s.recordDepth = 1011;
    s.fieldMaxDepth = 1011;
    s.dug.set(25, 500);
    s.oreTaken.set(24, 500);
    s.pickups.push({ x: 25, y: 600, rarity: 2 });
    s.pets.push({ id: 5, species: 3, rarity: 4, stars: 0 });
    s.eggs.push({ id: 6, kind: 'fossil' });
    s.equipped = [5, -1, -1, -1, -1];
    s.finds[0] = true;
    s.fossils[1][2] = true;
    s.certificates = [100, 250, 500, 1000];
    s.rooms[0] = true;
    s.geraldSeen = true;
    s.totalEarned = 5e9;
    ctx.economy.applyRebirth();
    expect(s.coins).toBe(0);
    expect(s.tool).toEqual({ tier: 0, level: 0 });
    expect(s.upgrades.backpack).toBe(0);
    expect(s.upgrades.liftSpeed).toBe(0);
    expect(s.upgrades.luck).toBe(0);
    expect(s.upgrades.petSlots).toBe(2); // kept with the pets (DECISIONS)
    expect(s.upgrades.nightShift).toBe(2);
    expect(s.backpack.count).toBe(0);
    expect(s.player).toEqual({ x: SPAWN_X, y: SURFACE_Y, returnX: SPAWN_X, returnY: SURFACE_Y });
    expect(s.fieldMaxDepth).toBe(0);
    expect(s.dug.count()).toBe(0);
    expect(s.oreTaken.count()).toBe(0);
    expect(s.pickups.length).toBe(0);
    expect(s.rooms.every((r) => !r)).toBe(true);
    expect(s.geraldSeen).toBe(false);
    expect(s.rebirths).toBe(1);
    expect(s.fieldNumber).toBe(2);
    // kept
    expect(s.recordDepth).toBe(1011);
    expect(s.pets.length).toBe(1);
    expect(s.eggs.length).toBe(1);
    expect(s.equipped[0]).toBe(5);
    expect(s.finds[0]).toBe(true);
    expect(s.fossils[1][2]).toBe(true);
    expect(s.certificates).toEqual([100, 250, 500, 1000]);
    expect(s.totalEarned).toBe(5e9);
    expect(ctx.economy.permanentMult()).toBe(1 + B.rebirth.valueBonusPerRebirth);
  });

  it('permanent multiplier is additive: +50% per rebirth, +5% per completed fossil set', () => {
    const ctx = econCtx();
    ctx.state.rebirths = 3;
    ctx.state.fossils[0] = [true, true, true, true, true];
    ctx.state.fossils[1] = [true, true, true, true, false];
    expect(permanentMultOf(ctx.state, B)).toBeCloseTo(1 + 3 * 0.5 + 0.05, 9);
  });
});
