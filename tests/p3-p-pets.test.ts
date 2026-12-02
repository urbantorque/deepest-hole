/**
 * Roadmap Phase 3, lane P: pet merging (SPEC §7 P2: 3 identical pets -> 1 starred pet, +50% ability
 * strength per star) and egg tokens (a token buys any unlocked egg, no coins, same price after).
 * Real economy and pets over the FakeWorld (src/core/testing.ts).
 */
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import type { PetRarity } from '../src/core/ids';
import type { PetInstance } from '../src/core/state';
import { createTestCtx } from '../src/core/testing';
import { createEconomy } from '../src/economy/economy';
import { petStrengthOf } from '../src/pets/abilities';
import { createPets } from '../src/pets/pets';

function setup() {
  const ctx = createTestCtx();
  ctx.economy = createEconomy(ctx);
  ctx.pets = createPets(ctx);
  const said: string[] = [];
  ctx.inspector = { ...ctx.inspector, trigger: (id: string) => (said.push(id), true) };
  return { ctx, said };
}

function give(ctx: Ctx, species: number, rarity: PetRarity = 0, stars = 0, slot = -1): PetInstance {
  const pet: PetInstance = { id: ctx.state.nextId++, species, rarity, stars };
  ctx.state.pets.push(pet);
  if (slot >= 0) ctx.state.equipped[slot] = pet.id;
  return pet;
}

function record<K extends keyof GameEvents>(ctx: Ctx, name: K): GameEvents[K][] {
  const out: GameEvents[K][] = [];
  ctx.bus.on(name, (p) => out.push(JSON.parse(JSON.stringify(p)) as GameEvents[K]));
  return out;
}

describe('pet merging', () => {
  it('partners are the other pets of the same species, rarity and stars, spare ones first', () => {
    const { ctx } = setup();
    const a = give(ctx, 0, 2, 0, 0);
    const b = give(ctx, 0, 2, 0, 1);
    const c = give(ctx, 0, 2, 0);
    give(ctx, 0, 1, 0); // other rarity
    give(ctx, 7, 2, 0); // other species (same ability)
    give(ctx, 0, 2, 1); // other stars
    expect(ctx.pets.mergePartners(a.id)).toEqual([c.id, b.id]);
    expect(ctx.pets.mergePartners(c.id)).toEqual([a.id, b.id]);
    expect(ctx.pets.mergePartners(9999)).toEqual([]);
  });

  it('merges three into one with a star: the kept pet keeps its slot, the others leave theirs', () => {
    const { ctx, said } = setup();
    const merged = record(ctx, 'pet:merged');
    const equips = record(ctx, 'pet:equipped');
    const keep = give(ctx, 4, 1, 0, 0);
    const p2 = give(ctx, 4, 1, 0, 1);
    const p3 = give(ctx, 4, 1, 0);
    const other = give(ctx, 1, 0, 0, 2);
    const before = petStrengthOf(ctx.balance, keep);
    const price0 = ctx.pets.eggPrice('stone');
    const out = ctx.pets.merge(keep.id);
    expect(out).toBe(keep);
    expect(keep.stars).toBe(1);
    expect(petStrengthOf(ctx.balance, keep)).toBeCloseTo(before * (1 + ctx.balance.pets.starBonus));
    expect(ctx.state.pets.map((p) => p.id).sort()).toEqual([keep.id, other.id].sort());
    expect(ctx.state.equipped).toEqual([keep.id, -1, other.id]);
    expect(equips).toEqual([{ petId: -1, slot: 1 }]);
    expect(merged).toEqual([{ petId: keep.id, species: 4, rarity: 1, stars: 1, consumed: [p3.id, p2.id] }]);
    expect(ctx.state.stats.merges).toBe(1);
    expect(said).toEqual(['merge.first']);
    // Merging never makes eggs cheaper (a starred pet counts as the pets it was made of).
    expect(ctx.pets.eggPrice('stone')).toBe(price0);
    expect(ctx.pets.equippedPets().map((p) => p.id)).toEqual([keep.id, other.id]);
  });

  it('an unequipped pet merging with an equipped partner takes that slot', () => {
    const { ctx } = setup();
    const p1 = give(ctx, 2, 0, 0, 0);
    const p2 = give(ctx, 2, 0, 0);
    const keep = give(ctx, 2, 0, 0);
    ctx.pets.merge(keep.id);
    expect(ctx.state.equipped[0]).toBe(keep.id);
    expect(ctx.state.pets.some((p) => p.id === p1.id || p.id === p2.id)).toBe(false);
  });

  it('needs two partners and stops at the star cap', () => {
    const { ctx, said } = setup();
    const a = give(ctx, 3, 0);
    give(ctx, 3, 0);
    expect(ctx.pets.merge(a.id)).toBeNull();
    expect(ctx.state.pets.length).toBe(2);
    const cap = ctx.balance.p2.merge.maxStars;
    const top = give(ctx, 5, 4, cap);
    give(ctx, 5, 4, cap);
    give(ctx, 5, 4, cap);
    expect(ctx.pets.mergePartners(top.id)).toEqual([]);
    expect(ctx.pets.merge(top.id)).toBeNull();
    // Stars build up: three 1-star pets make a 2-star one; the first-merge line is said once.
    const s1 = [give(ctx, 6, 2, 1), give(ctx, 6, 2, 1), give(ctx, 6, 2, 1)];
    ctx.state.stats.merges = 4;
    expect(ctx.pets.merge(s1[0].id)!.stars).toBe(2);
    expect(said).toEqual([]);
  });
});

describe('egg tokens', () => {
  it('a token buys an unlocked egg with no coins and leaves its price alone', () => {
    const { ctx } = setup();
    const st = ctx.state;
    const bought = record(ctx, 'egg:bought');
    st.eggTokens = 2;
    st.coins = 0;
    const price = ctx.pets.eggPrice('dirt');
    expect(ctx.pets.buyEggWithToken('dirt')).toBe(true);
    expect(st.eggTokens).toBe(1);
    expect(st.coins).toBe(0);
    expect(st.eggs.map((e) => e.kind)).toEqual(['dirt']);
    expect(bought).toEqual([{ kind: 'dirt', token: true }]);
    expect(ctx.pets.eggPrice('dirt')).toBe(price);
    // Hatched, the pet still does not count against the coin price.
    ctx.pets.hatch(st.eggs[0].id);
    expect(ctx.pets.eggPrice('dirt')).toBe(price);
    // A coin purchase does raise it, as before.
    st.coins = 1e9;
    expect(ctx.pets.buyEgg('dirt')).toBe(true);
    expect(ctx.pets.eggPrice('dirt')).toBeGreaterThan(price);
  });

  it('is refused with no tokens, for locked eggs and for Fossil Eggs', () => {
    const { ctx } = setup();
    const st = ctx.state;
    st.eggTokens = 0;
    expect(ctx.pets.buyEggWithToken('dirt')).toBe(false);
    st.eggTokens = 3;
    st.recordDepth = 10;
    expect(ctx.pets.buyEggWithToken('stone')).toBe(false);
    expect(ctx.pets.buyEggWithToken('void')).toBe(false);
    expect(ctx.pets.buyEggWithToken('fossil')).toBe(false);
    expect(st.eggTokens).toBe(3);
    expect(st.eggs.length).toBe(0);
    st.recordDepth = 80;
    expect(ctx.pets.buyEggWithToken('stone')).toBe(true);
    expect(st.eggTokens).toBe(2);
  });
});
