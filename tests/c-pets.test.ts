/**
 * Lane C: pets, eggs and abilities (SPEC §7, §20.2 "pet abilities fire on their cooldowns and Guard
 * absorbs one cave-in"). Real economy + pets over the FakeWorld from src/core/testing.ts.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { emptyCell, type PlayerApi } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { LAYER, RARITY, type AbilityId, type EggKind } from '../src/core/ids';
import { Rng } from '../src/core/rng';
import { COOLDOWN, type PetInstance } from '../src/core/state';
import { FakeWorld, createTestCtx, defaultFakeGen, noopMechanics } from '../src/core/testing';
import { createEconomy } from '../src/economy/economy';
import { expectedOreValueAt } from '../src/economy/ores';
import { diggerWorkS, magnetCooldownS, petStrengthOf } from '../src/pets/abilities';
import { rollHatch, speciesPool } from '../src/pets/eggs';
import { createPets } from '../src/pets/pets';
import { SPECIES } from '../src/pets/species';

const B = BALANCE;
const STEP = 1 / 60;

type MutablePlayer = { -readonly [K in keyof PlayerApi]: PlayerApi[K] };

function speciesOf(ability: AbilityId, egg?: EggKind): number {
  return SPECIES.findIndex((s) => s.ability === ability && (!egg || s.egg === egg));
}

function setup(gen = defaultFakeGen) {
  const ctx = createTestCtx();
  const world = new FakeWorld(ctx.bus, gen);
  ctx.world = world;
  ctx.economy = createEconomy(ctx);
  ctx.pets = createPets(ctx);
  const player = ctx.player as MutablePlayer;
  player.x = 25;
  player.y = 10;
  player.atSurface = false;
  player.mode = 'dig';
  return { ctx, world, player };
}

function givePet(ctx: Ctx, species: number, rarity: 0 | 1 | 2 | 3 | 4 = 0, slot = 0): PetInstance {
  const pet: PetInstance = { id: ctx.state.nextId++, species, rarity, stars: 0 };
  ctx.state.pets.push(pet);
  ctx.state.equipped[slot] = pet.id;
  return pet;
}

function record<K extends keyof GameEvents>(ctx: Ctx, name: K): GameEvents[K][] {
  const out: GameEvents[K][] = [];
  ctx.bus.on(name, (p) => out.push({ ...(p as object) } as GameEvents[K]));
  return out;
}

/** Run pets.update for `seconds` of fixed steps, advancing the test clock like main does. */
function run(ctx: Ctx & { clock: { advance(s: number): void } }, seconds: number): void {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    ctx.clock.advance(STEP);
    ctx.pets.update(STEP);
  }
}

describe('eggs and hatching', () => {
  it('prices grow per owned pet/egg of that kind; Stone/Crystal/Void unlock by record depth; fossil never sold', () => {
    const { ctx } = setup();
    const base = B.pets.eggs.dirt.price;
    expect(ctx.pets.eggPrice('dirt')).toBe(base);
    expect(ctx.pets.eggUnlocked('dirt')).toBe(true);
    expect(ctx.pets.eggUnlocked('stone')).toBe(false);
    ctx.state.recordDepth = B.pets.eggs.stone.unlockDepth;
    expect(ctx.pets.eggUnlocked('stone')).toBe(true);
    expect(ctx.pets.eggUnlocked('crystal')).toBe(false);
    expect(ctx.pets.buyEgg('fossil')).toBe(false);
    expect(ctx.pets.eggPrice('fossil')).toBe(0);

    const bought = record(ctx, 'egg:bought');
    const purchases = record(ctx, 'purchase');
    expect(ctx.pets.buyEgg('dirt')).toBe(false); // no coins
    ctx.economy.addCoins(base, 'grant');
    expect(ctx.pets.buyEgg('dirt')).toBe(true);
    expect(ctx.state.coins).toBe(0);
    expect(ctx.state.eggs).toEqual([{ id: 1, kind: 'dirt' }]);
    expect(bought).toEqual([{ kind: 'dirt' }]);
    expect(purchases[0]).toMatchObject({ item: 'egg', cost: base });
    expect(ctx.pets.eggPrice('dirt')).toBe(Math.round(base * B.pets.eggPriceGrowth));
  });

  it('hatch odds are Common 60 / Uncommon 25 / Rare 10 / Epic 4 / Legendary 1; fossil eggs never Common', () => {
    const rng = new Rng(2024);
    const out = { species: 0, rarity: 0 as 0 | 1 | 2 | 3 | 4 };
    const N = 100_000;
    const n = [0, 0, 0, 0, 0];
    for (let i = 0; i < N; i++) n[rollHatch(B, rng, 'dirt', 0, out).rarity]++;
    const w = B.pets.rarityWeights;
    const tw = w.reduce((a, v) => a + v, 0);
    for (let r = 0; r < 5; r++) expect(n[r] / N).toBeCloseTo(w[r] / tw, 2);
    const f = [0, 0, 0, 0, 0];
    for (let i = 0; i < 20_000; i++) f[rollHatch(B, rng, 'fossil', 0, out).rarity]++;
    expect(f[0]).toBe(0);
    expect(f[1] + f[2] + f[3] + f[4]).toBe(20_000);
  });

  it('each egg holds its 4 species; fossil eggs draw from every unlocked egg', () => {
    const pool: number[] = [];
    for (const egg of ['dirt', 'stone', 'crystal', 'void'] as const) {
      speciesPool(B, egg, 0, pool);
      expect(pool.length).toBe(4);
      expect(pool.every((i) => SPECIES[i].egg === egg)).toBe(true);
    }
    expect(speciesPool(B, 'fossil', 0, pool).every((i) => SPECIES[i].egg === 'dirt')).toBe(true);
    expect(speciesPool(B, 'fossil', 400, pool).length).toBe(12);
    expect(speciesPool(B, 'fossil', 1000, pool).length).toBe(16);
  });

  it('hatch removes the egg, creates a pet, auto-equips into a free slot and emits the events', () => {
    const { ctx } = setup();
    ctx.state.eggs.push({ id: 50, kind: 'dirt' });
    ctx.state.nextId = 51;
    const hatched = record(ctx, 'pet:hatched');
    const starts = record(ctx, 'hatch:start');
    const equipped = record(ctx, 'pet:equipped');
    const pet = ctx.pets.hatch(50)!;
    expect(pet.id).toBe(51);
    expect(SPECIES[pet.species].egg).toBe('dirt');
    expect(ctx.state.eggs.length).toBe(0);
    expect(starts).toEqual([{ eggId: 50, kind: 'dirt' }]);
    expect(hatched).toEqual([{ petId: 51, species: pet.species, rarity: pet.rarity }]);
    expect(equipped).toEqual([{ petId: 51, slot: 0 }]);
    expect(ctx.state.equipped[0]).toBe(51);
    expect(ctx.pets.hatch(50)).toBeNull();
    expect(ctx.pets.equippedPets()).toBe(ctx.pets.equippedPets()); // cached, no per-frame allocation
  });

  it('equip/unequip respect the slot count and move a pet between slots', () => {
    const { ctx } = setup();
    const a = givePet(ctx, 0, 0, 0);
    const b2 = givePet(ctx, 1, 0, 1);
    expect(ctx.pets.equip(a.id, 3)).toBe(false); // only 3 slots
    expect(ctx.pets.equip(a.id, 2)).toBe(true);
    expect(ctx.state.equipped).toEqual([-1, b2.id, a.id]);
    ctx.pets.unequip(1);
    expect(ctx.state.equipped).toEqual([-1, -1, a.id]);
    expect(ctx.pets.equippedPets().map((p) => p.id)).toEqual([a.id]);
    expect(ctx.pets.equip(9999, 0)).toBe(false);
  });
});

describe('abilities', () => {
  it('Digger breaks a block beside the player on its cooldown (never the shaft cell below)', () => {
    const { ctx, world, player } = setup();
    const pet = givePet(ctx, speciesOf('digger', 'dirt'));
    const fired = record(ctx, 'pet:ability');
    const hp = world.hpAt(26, 10);
    const need = diggerWorkS(B, hp, ctx.economy.digPower(), petStrengthOf(B, pet));
    run(ctx, need - 0.1);
    expect(fired.length).toBe(0);
    run(ctx, 0.2);
    expect(fired).toEqual([{ petId: pet.id, ability: 'digger', x: 26, y: 10 }]);
    expect((world as FakeWorld).breaks).toEqual([{ x: 26, y: 10, cause: 'pet' }]);
    // Next dive: the other side, after another full work time.
    run(ctx, need + 0.1);
    expect(fired.length).toBe(2);
    expect(fired[1]).toMatchObject({ x: 24, y: 10 });
    // Rarer pets are faster.
    expect(diggerWorkS(B, 1, 1, B.pets.rarityStrength[4])).toBeLessThan(need);
    // Then diagonals below; the cell straight below the player is never chosen.
    run(ctx, 4 * need);
    expect((world as FakeWorld).breaks.some((b) => b.x === player.x && b.y === player.y + 1)).toBe(false);
    // Nothing while riding the lift or at the surface.
    const before = fired.length;
    player.mode = 'lift';
    run(ctx, 3 * need);
    player.mode = 'dig';
    player.atSurface = true;
    run(ctx, 3 * need);
    expect(fired.length).toBe(before);
  });

  it('Magnet pulls ore within 2 cells of a break, then rests for its cooldown', () => {
    const ore = new Set(['24,12', '24,13', '23,14']);
    const { ctx, world } = setup((x, y, out) => {
      defaultFakeGen(x, y, out);
      if (ore.has(`${x},${y}`)) out.ore = RARITY.Rare;
    });
    const pet = givePet(ctx, speciesOf('magnet', 'stone'));
    const fired = record(ctx, 'pet:ability');
    world.breakCell(25, 12, 'dig');
    expect(fired).toEqual([{ petId: pet.id, ability: 'magnet', x: 24, y: 12 }]);
    expect(ctx.state.backpack.count).toBe(1);
    expect(world.getCell(24, 12, emptyCell()).solid).toBe(true); // block stays
    world.breakCell(25, 13, 'dig'); // still resting
    expect(ctx.state.backpack.count).toBe(1);
    ctx.clock.advance(magnetCooldownS(B, petStrengthOf(B, pet)) + 0.01);
    world.breakCell(25, 14, 'dig');
    expect(ctx.state.backpack.count).toBe(2);
    expect(fired.length).toBe(2);
    // Wendy/debug breaks never trigger it.
    ctx.clock.advance(100);
    world.breakCell(22, 14, 'wendy');
    expect(fired.length).toBe(2);
  });

  it('Magnet skips pulls while the backpack is full (no ore destroyed)', () => {
    const { ctx, world } = setup((x, y, out) => {
      defaultFakeGen(x, y, out);
      if (x === 24 && y === 12) out.ore = RARITY.Epic;
    });
    givePet(ctx, speciesOf('magnet', 'stone'));
    ctx.economy.debugFillBackpack();
    world.breakCell(25, 12, 'dig');
    expect(world.getCell(24, 12, emptyCell()).ore).toBe(RARITY.Epic);
  });

  it('Guard absorbs exactly one cave-in per 10 minutes', () => {
    const { ctx } = setup();
    expect(ctx.pets.guardReady()).toBe(false);
    expect(ctx.pets.consumeGuard()).toBe(false);
    const pet = givePet(ctx, speciesOf('guard', 'stone'));
    const fired = record(ctx, 'pet:ability');
    expect(ctx.pets.guardReady()).toBe(true);
    // A cave-in every 10 s for 30 minutes: the Guard takes one per 10 minutes.
    let absorbed = 0;
    for (let t = 0; t < 1800; t += 10) {
      if (ctx.pets.consumeGuard()) absorbed++;
      ctx.clock.advance(10);
    }
    expect(absorbed).toBe(3);
    expect(fired.every((f) => f.ability === 'guard' && f.petId === pet.id)).toBe(true);
    expect(ctx.state.cooldowns[COOLDOWN.guardReadyAt]).toBeGreaterThan(0);
  });

  it('Sniffer targets the nearest Rare+ ore within its radius, refreshing ~2x per second', () => {
    const { ctx, world } = setup((x, y, out) => {
      defaultFakeGen(x, y, out);
      if (x === 27 && y === 20) out.ore = RARITY.Rare;
    });
    let calls = 0;
    const orig = world.findNearest.bind(world);
    world.findNearest = (...a: Parameters<typeof orig>) => (calls++, orig(...a));
    expect(ctx.pets.sniffTarget()).toBeNull();
    givePet(ctx, speciesOf('sniffer', 'stone'));
    const fired = record(ctx, 'pet:ability');
    run(ctx, 1);
    expect(ctx.pets.sniffTarget()).toEqual({ x: 27, y: 20 });
    expect(calls).toBeGreaterThanOrEqual(2);
    expect(calls).toBeLessThanOrEqual(3);
    expect(fired.filter((f) => f.ability === 'sniffer').length).toBe(1);
  });

  it('Lucky sparkles on Rare+ drops only; Hauler adds capacity; Glow adds lamp', () => {
    const { ctx } = setup();
    givePet(ctx, speciesOf('lucky', 'dirt'), 0, 0);
    givePet(ctx, speciesOf('hauler', 'dirt'), 2, 1);
    givePet(ctx, speciesOf('glow', 'dirt'), 4, 2);
    const fired = record(ctx, 'pet:ability');
    ctx.state.upgrades.luck = 0;
    ctx.economy.collectOre(25, 10, RARITY.Common, LAYER.Topsoil);
    const luckyBefore = fired.filter((f) => f.ability === 'lucky').length;
    ctx.economy.collectOre(25, 10, RARITY.Rare, LAYER.Topsoil);
    expect(fired.filter((f) => f.ability === 'lucky').length).toBe(luckyBefore + 1);
    expect(ctx.economy.backpackCapacity()).toBeGreaterThan(B.upgrades.backpack.start);
    expect(ctx.economy.lampRadius()).toBeCloseTo(B.upgrades.lamp.start + B.pets.abilities.glow.lampBonus * B.pets.rarityStrength[4], 6);
    expect(ctx.pets.strength('lucky')).toBe(B.pets.rarityStrength[0]);
  });

  it('Cooler breathes frost while Magma heat builds', () => {
    const { ctx } = setup();
    let heat = 0;
    ctx.mechanics = { ...noopMechanics(), heat01: () => heat };
    givePet(ctx, speciesOf('cooler', 'crystal'));
    const fired = record(ctx, 'pet:ability');
    run(ctx, 10);
    expect(fired.length).toBe(0);
    heat = 0.6;
    run(ctx, B.pets.abilities.cooler.breathEveryS * 2 + 0.1);
    expect(fired.filter((f) => f.ability === 'cooler').length).toBe(2);
    expect(ctx.economy.heatGainMult()).toBeLessThan(1);
  });

  it('offline rate = sum over equipped pets of rateBase x strength x expected ore value of the layer', () => {
    const { ctx } = setup();
    expect(ctx.pets.offlineRatePerS()).toBe(0);
    givePet(ctx, 0, 0, 0);
    givePet(ctx, 1, 4, 1);
    ctx.state.fieldMaxDepth = 120;
    const per = B.offline.rateBase * expectedOreValueAt(B, 119, 0);
    expect(ctx.pets.offlineRatePerS()).toBeCloseTo(per * (B.pets.rarityStrength[0] + B.pets.rarityStrength[4]), 6);
    expect(ctx.economy.offlineEarnings(3600)).toBe(Math.floor(ctx.pets.offlineRatePerS() * 3600));
  });
});
