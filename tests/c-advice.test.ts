import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { ShopItemView } from '../src/core/contracts';
import { COMFORT_GAIN, PET_SLOT_GAIN, bestBuy, gainOf, scoreOf, type AdviceStats } from '../src/economy/advice';

/** A starting player: Shovel (power 1), 10-slot backpack, 5 m/s lift, lamp 3, no luck, row 0. */
function stats(over: Partial<AdviceStats> = {}): AdviceStats {
  return { power: 1, capacity: 10, liftSpeed: 5, lampRadius: 3, luck: 0, valueMult: 1, row: 0, fieldDepthM: 0, inMagma: false, benchPets: 0, ...over };
}

function item(kind: ShopItemView['kind'], cost: number, current: number, next: number, over: Partial<ShopItemView> = {}): ShopItemView {
  return { kind, nameKey: kind === 'tool' ? 'tool.pickaxe' : 'upgrade.' + kind, level: 0, maxed: false, locked: false, cost, affordable: true, current, next, ...over };
}

/** The first visit's shop (real costs from BALANCE at level 0). */
function firstShop(): ShopItemView[] {
  const u = BALANCE.upgrades;
  return [
    item('tool', BALANCE.tools.tiers[1].cost, 1, BALANCE.tools.tiers[1].power),
    item('backpack', u.backpack.base, 10, 15),
    item('liftSpeed', u.liftSpeed.base, 5, 6),
    item('lamp', u.lamp.base, 3, 4),
    item('luck', u.luck.base, 0, 1),
    item('supports', u.supports.base, 0, 2),
    item('cooling', u.cooling.base, 0, 6, { locked: true, affordable: false }),
    item('nightShift', u.nightShift.base, 2, 4),
    item('petSlots', u.petSlots.base, 3, 4),
  ];
}

describe('Lane U: Best buy scoring (economy/advice.ts, the sim\'s greedy best value)', () => {
  it('a new player with coins for everything is pointed at the Pickaxe', () => {
    expect(bestBuy(BALANCE, stats(), firstShop())).toBe('tool');
  });

  it('only affordable, unlocked, unmaxed items with a real gain are candidates', () => {
    const s = stats();
    expect(scoreOf(BALANCE, s, item('backpack', 150, 10, 15, { affordable: false }))).toBe(0);
    expect(scoreOf(BALANCE, s, item('backpack', 150, 10, 15, { maxed: true }))).toBe(0);
    expect(scoreOf(BALANCE, s, item('backpack', 150, 10, 15, { locked: true }))).toBe(0);
    expect(scoreOf(BALANCE, s, item('backpack', 0, 10, 15))).toBe(0);
    expect(scoreOf(BALANCE, s, item('backpack', 150, 10, 15))).toBeGreaterThan(0);
    // Nothing affordable: no Best buy at all.
    const broke = firstShop().map((v) => ({ ...v, affordable: false }));
    expect(bestBuy(BALANCE, s, broke)).toBeNull();
    expect(bestBuy(BALANCE, s, [])).toBeNull();
  });

  it('the score is gain per coin: the same item at a lower price scores higher', () => {
    const s = stats({ power: 3, row: 20 });
    const cheap = item('backpack', 100, 10, 15);
    const dear = item('backpack', 400, 10, 15);
    expect(gainOf(BALANCE, s, cheap)).toBeCloseTo(gainOf(BALANCE, s, dear), 12);
    expect(scoreOf(BALANCE, s, cheap)).toBeCloseTo(4 * scoreOf(BALANCE, s, dear), 12);
  });

  it('the hub can hide cards: a hidden kind never wins', () => {
    const items = firstShop();
    const allow = (k: ShopItemView['kind']) => k !== 'tool';
    const best = bestBuy(BALANCE, stats(), items, allow);
    expect(best).not.toBe('tool');
    expect(best).not.toBeNull();
    // Without the tool, the winner is the best remaining gain per coin.
    let top: ShopItemView['kind'] | null = null;
    let topScore = 0;
    for (const v of items) {
      if (!allow(v.kind)) continue;
      const sc = scoreOf(BALANCE, stats(), v);
      if (sc > topScore) {
        topScore = sc;
        top = v.kind;
      }
    }
    expect(best).toBe(top);
  });

  it('tool gains carry the sim\'s 1.6 descent bonus and grow with the power step', () => {
    const s = stats({ power: 3, row: 30 });
    const small = gainOf(BALANCE, s, item('tool', 30, 3, 3.45));
    const big = gainOf(BALANCE, s, item('tool', 30, 3, 6));
    expect(small).toBeGreaterThan(0);
    expect(big).toBeGreaterThan(small);
  });

  it('a faster lift is worth more deeper down, until rides hit the lift.maxRideS cap', () => {
    const lift = item('liftSpeed', 60, 5, 6);
    // 41 m: 8.2 s up at 5 m/s, 6.8 s at 6 m/s (under the 12 s cap, Roadmap Phase 2), and the ride down shrinks too.
    expect(gainOf(BALANCE, stats({ power: 6, row: 40 }), lift)).toBeGreaterThan(gainOf(BALANCE, stats({ power: 6, row: 3 }), lift));
    // 201 m at 5 or 6 m/s is over 12 s up and 6 s down either way: the capped rides do not get shorter.
    expect(gainOf(BALANCE, stats({ power: 6, row: 200 }), lift)).toBe(0);
  });

  it('a bigger backpack pays: more slots, more gain', () => {
    const s = stats({ power: 3, row: 40 });
    const plus5 = gainOf(BALANCE, s, item('backpack', 150, 10, 15));
    const plus10 = gainOf(BALANCE, s, item('backpack', 150, 10, 20));
    expect(plus5).toBeGreaterThan(0);
    expect(plus10).toBeGreaterThan(plus5);
  });

  it('the lamp pays while it widens the dig; past the diggable width it is a comfort buy', () => {
    const s = stats({ power: 3, row: 30 });
    expect(gainOf(BALANCE, s, item('lamp', 40, 3, 4))).toBeGreaterThan(COMFORT_GAIN);
    expect(gainOf(BALANCE, stats({ power: 3, row: 30, lampRadius: 5 }), item('lamp', 70, 5, 6))).toBe(COMFORT_GAIN);
  });

  it('luck adds one balance step of bump chance and stops at the cap', () => {
    const s = stats({ power: 3, row: 60 });
    expect(gainOf(BALANCE, s, item('luck', 150, 0, 1))).toBeGreaterThan(0);
    expect(gainOf(BALANCE, stats({ power: 3, row: 60, luck: BALANCE.economy.luckCap }), item('luck', 150, 40, 41))).toBe(0);
  });

  it('situational upgrades: supports past 30 m, cooling in Magma, pet slots with a benched pet', () => {
    const supports = item('supports', 90, 0, 2);
    expect(gainOf(BALANCE, stats({ fieldDepthM: 12 }), supports)).toBe(0);
    expect(gainOf(BALANCE, stats({ fieldDepthM: 31 }), supports)).toBeCloseTo(0.12 * BALANCE.upgrades.supports.step, 12);
    const cooling = item('cooling', 200_000, 0, 6);
    expect(gainOf(BALANCE, stats(), cooling)).toBe(0);
    expect(gainOf(BALANCE, stats({ inMagma: true }), cooling)).toBeCloseTo(0.5 * BALANCE.upgrades.cooling.step, 12);
    const slots = item('petSlots', 2_500, 3, 4);
    expect(gainOf(BALANCE, stats(), slots)).toBe(0);
    expect(gainOf(BALANCE, stats({ benchPets: 1 }), slots)).toBe(PET_SLOT_GAIN);
    expect(gainOf(BALANCE, stats(), item('nightShift', 5_000, 2, 4))).toBe(COMFORT_GAIN);
  });

  it('is deterministic and leaves no state between calls', () => {
    const items = firstShop();
    const a = bestBuy(BALANCE, stats({ power: 3, row: 25, fieldDepthM: 40 }), items);
    bestBuy(BALANCE, stats({ power: 50, row: 400, capacity: 30 }), items);
    expect(bestBuy(BALANCE, stats({ power: 3, row: 25, fieldDepthM: 40 }), items)).toBe(a);
  });
});
