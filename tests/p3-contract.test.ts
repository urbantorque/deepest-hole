/**
 * Roadmap Phase 3 contract: the new GameState fields survive a save round trip, and saves written
 * before Phase 3 load with the defaults.
 */
import { describe, expect, it } from 'vitest';
import { deserializeState, serializeState } from '../src/core/save';
import { EGG_KINDS } from '../src/core/ids';
import { EGG_KIND_COUNT, KEEPSAKE_COUNT, ORDER_SLOTS, STAMP_COUNT, createInitialState } from '../src/core/state';

const NOW = 1_700_000_000_000;

describe('Phase 3 state in saves', () => {
  it('round-trips orders, tokens, stamps, snacks, twists, keepsakes and the temple', () => {
    const s = createInitialState(NOW);
    s.orders.day = 20261130;
    s.orders.week = 20261130;
    s.orders.slots[0] = { def: 4, target: 3, progress: 2, claimed: false };
    s.orders.slots[1] = { def: 9, target: 1, progress: 1, claimed: true };
    s.orders.slots[ORDER_SLOTS - 1] = { def: 20, target: 50_000, progress: 12_345.5, claimed: false };
    s.eggTokens = 3;
    s.tokenEggs[2] = 4;
    s.stamps[4] = true;
    s.stamps[STAMP_COUNT - 1] = true;
    s.snacks = 2;
    s.twist = 'doubleWorms';
    s.twistPick = 'goldVeins';
    s.keepsakes[1] = true;
    s.templeSolved = true;
    s.stats.ordersClaimed = 5;
    const back = deserializeState(serializeState(s), NOW)!;
    expect(back.orders).toEqual(s.orders);
    expect(back.eggTokens).toBe(3);
    expect(back.tokenEggs).toEqual([0, 0, 4, 0, 0]);
    expect(back.stamps).toEqual(s.stamps);
    expect(back.snacks).toBe(2);
    expect(back.twist).toBe('doubleWorms');
    expect(back.twistPick).toBe('goldVeins');
    expect(back.keepsakes).toEqual(s.keepsakes);
    expect(back.templeSolved).toBe(true);
    expect(back.stats.ordersClaimed).toBe(5);
  });

  it('a pre-Phase 3 save loads with the defaults', () => {
    const raw = JSON.parse(serializeState(createInitialState(NOW))) as Record<string, unknown>;
    for (const k of ['orders', 'eggTokens', 'stamps', 'snacks', 'twist', 'twistPick', 'keepsakes', 'templeSolved']) delete raw[k];
    const back = deserializeState(JSON.stringify(raw), NOW)!;
    expect(back.orders.day).toBe(0);
    expect(back.orders.slots).toHaveLength(ORDER_SLOTS);
    expect(back.orders.slots.every((o) => o.def === -1)).toBe(true);
    expect(back.eggTokens).toBe(0);
    expect(back.stamps).toHaveLength(STAMP_COUNT);
    expect(back.keepsakes).toHaveLength(KEEPSAKE_COUNT);
    expect(back.twist).toBe('none');
    expect(back.templeSolved).toBe(false);
  });

  it('EGG_KIND_COUNT matches EGG_KINDS', () => {
    expect(EGG_KIND_COUNT).toBe(EGG_KINDS.length);
  });

  it('an unknown twist reads as none', () => {
    const raw = JSON.parse(serializeState(createInitialState(NOW))) as Record<string, unknown>;
    raw.twist = 'lavaFloor';
    expect(deserializeState(JSON.stringify(raw), NOW)!.twist).toBe('none');
  });
});
