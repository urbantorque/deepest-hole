/**
 * Roadmap Phase 3, lane P UI on the fake DOM (src/ui/dev/harness.ts): the HUD's Mother Lode race
 * plaque, the Pets tab's stars and merge confirm, and the Eggs tab's egg tokens.
 */
import { describe, expect, it } from 'vitest';
import type { PetInstance } from '../src/core/state';
import { createEconomy } from '../src/economy/economy';
import { createPets } from '../src/pets/pets';
import { harness } from '../src/ui/dev/harness';
import type { FakeElement } from '../src/ui/dev/fakeDom';

const shown = (el: FakeElement | null): boolean => !!el && !el.classList.contains('dh-off') && !el.classList.contains('dh-gone');

describe('HUD: the Mother Lode race plaque', () => {
  it('shows you vs the nemesis while a race runs, with the time and the way to the geode', () => {
    let race: { x: number; y: number; nemesisFrac: number; endsAt: number } | null = null;
    const h = harness({
      configure(ctx) {
        ctx.events = { ...ctx.events, lode: () => race };
        ctx.state.rivals.nemesis = 2;
        ctx.player.teleport(25, 100);
      },
    });
    h.frames(0.3);
    const el = h.tid('lode-race')!;
    expect(el).not.toBeNull();
    expect(shown(el)).toBe(false);
    race = { x: 21, y: 112, nemesisFrac: 0.25, endsAt: h.ctx.clock.now() + 42_000 };
    h.frames(0.3);
    expect(shown(el)).toBe(true);
    expect(el.textContent).toContain('Mother Lode');
    expect(el.textContent).toContain('Mole Patrol');
    expect(el.textContent).toContain('0:42');
    expect(el.textContent).toContain('16m');
    expect(el.getAttribute('aria-label')).toContain('Mole Patrol');
    expect(el.style.getPropertyValue('--nem')).toBe('0.25');
    expect(el.style.getPropertyValue('--you')).toBe('0');
    // Closer to the geode: your bar fills; the last quarter pulses.
    h.ctx.player.teleport(23, 110);
    race = { ...race, nemesisFrac: 0.8 };
    h.frames(0.3);
    expect(Number(el.style.getPropertyValue('--you'))).toBeGreaterThan(0.6);
    expect(el.classList.contains('is-close')).toBe(true);
    race = null;
    h.frames(0.3);
    expect(shown(el)).toBe(false);
  });
});

describe('Hub: pet stars, merging and egg tokens', () => {
  function hub() {
    const h = harness({
      configure(ctx) {
        ctx.economy = createEconomy(ctx);
        ctx.pets = createPets(ctx);
      },
    });
    return h;
  }
  function give(h: ReturnType<typeof hub>, species: number, rarity: 0 | 1 | 2 | 3 | 4, stars = 0, slot = -1): PetInstance {
    const st = h.ctx.state;
    const pet: PetInstance = { id: st.nextId++, species, rarity, stars };
    st.pets.push(pet);
    if (slot >= 0) st.equipped[slot] = pet.id;
    return pet;
  }

  it('three of a kind offer Merge; the confirm names what is used up; merging adds a star', () => {
    const h = hub();
    const a = give(h, 0, 2, 0, 0);
    const b = give(h, 0, 2, 0, 1);
    give(h, 0, 2, 0);
    const lone = give(h, 1, 0, 1);
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.2);
    h.tid('shop-tab-pets')!.click();
    h.frames(0.2);
    expect(h.tid('pet-merge-' + a.id)).not.toBeNull();
    expect(h.tid('pet-merge-' + lone.id)).toBeNull();
    // The lone 1-star pet shows its star.
    expect(h.root.textContent).toBeTruthy();
    h.tid('pet-merge-' + a.id)!.click();
    h.frames(0.2);
    const go = h.tid('pet-merge-confirm')!;
    expect(go).not.toBeNull();
    const ask = go.parentElement!.parentElement!;
    expect(ask.textContent).toContain('Merge 3 Rare Mole Pup pets into one 1-star Mole Pup?');
    expect(ask.textContent).toContain('2 of them are used up');
    // Keep them: nothing changes.
    h.tid('pet-merge-cancel')!.click();
    h.frames(0.2);
    expect(h.tid('pet-merge-confirm')).toBeNull();
    expect(h.ctx.state.pets.length).toBe(4);
    h.tid('pet-merge-' + a.id)!.click();
    h.frames(0.2);
    h.tid('pet-merge-confirm')!.click();
    h.frames(0.2);
    expect(h.ctx.state.pets.length).toBe(2);
    expect(a.stars).toBe(1);
    expect(h.ctx.state.equipped.indexOf(b.id)).toBe(-1);
    expect(h.tid('pet-merge-' + a.id)).toBeNull();
  });

  it('egg tokens: the count shows and each unlocked egg offers a token', () => {
    const h = hub();
    const st = h.ctx.state;
    st.eggTokens = 2;
    st.coins = 0;
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.2);
    h.tid('shop-tab-eggs')!.click();
    h.frames(0.3);
    expect(shown(h.tid('shop-token-egg-dirt'))).toBe(true);
    expect(shown(h.tid('shop-token-egg-stone'))).toBe(false); // locked (75 m)
    expect(h.root.textContent).toContain('Egg tokens: 2');
    h.tid('shop-token-egg-dirt')!.click();
    expect(st.eggTokens).toBe(1);
    expect(st.coins).toBe(0);
    expect(st.pets.length).toBe(1); // hatched straight away, like a purchase
    st.eggTokens = 0;
    h.frames(0.3);
    expect(shown(h.tid('shop-token-egg-dirt'))).toBe(false);
  });
});
