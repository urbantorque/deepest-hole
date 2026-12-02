/**
 * Roadmap Phase 3, lane O: Inspector Work Orders (src/orders). The system on the lead's fakes:
 * calendar helpers, the unlock rule, rolling (determinism, variety, local-day and Monday
 * rollover with TestClock, clock changes), progress for several metrics, done / claim / reward /
 * stamp, double claims, filing finished orders at the roll, and a round trip through the real save.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { Ctx } from '../src/core/context';
import type { BrokenCell, EventName, GameEvents } from '../src/core/events';
import { LAYER, RARITY, type BreakCause, type LayerId } from '../src/core/ids';
import { deserializeState, serializeState } from '../src/core/save';
import { ORDER_DAILY, ORDER_SLOTS, STAMP_COUNT } from '../src/core/state';
import { createTestCtx } from '../src/core/testing';
import type { TestClock } from '../src/core/time';
import { dayBounds, dayKey, daysBetween, daysLeftInWeek, msToNextDay, weekKey, weekday } from '../src/orders/calendar';
import { METRIC, ORDER_DEFS, ORDER_STAMP, ORDER_TEXT, orderIndex } from '../src/orders/defs';
import { TOKEN_SLOT, WEEKLY_SLOT, createOrders, niceRound, type OrdersImpl } from '../src/orders/orders';

/** Local wall ms (the player's calendar). month is 1-based. */
function local(y: number, month: number, d: number, h = 12, min = 0): number {
  return new Date(y, month - 1, d, h, min).getTime();
}

/** 2026-11-30 is a Monday. */
const MONDAY = local(2026, 11, 30, 12);

interface Rig {
  ctx: Ctx & { clock: TestClock };
  orders: OrdersImpl;
  coins: { amount: number; source: string }[];
  events: { name: EventName; payload: unknown }[];
}

function rig(opts: { now?: number; unlock?: boolean; createdAt?: number; configure?: (ctx: Ctx) => void } = {}): Rig {
  const ctx = createTestCtx();
  ctx.clock.wallMs = opts.now ?? MONDAY;
  ctx.state.createdAt = opts.createdAt ?? 1_700_000_000_000;
  const coins: { amount: number; source: string }[] = [];
  ctx.economy.addCoins = (amount, source) => {
    coins.push({ amount, source });
    ctx.state.coins += amount;
    ctx.state.totalEarned += amount;
  };
  if (opts.configure) opts.configure(ctx);
  const events: { name: EventName; payload: unknown }[] = [];
  for (const n of ['orders:rolled', 'order:progress', 'order:done', 'order:claimed', 'toast', 'save:request'] as EventName[]) {
    ctx.bus.on(n, (p) => events.push({ name: n, payload: JSON.parse(JSON.stringify(p)) }));
  }
  const orders = createOrders(ctx);
  ctx.orders = orders;
  if (opts.unlock !== false) {
    ctx.state.stats.trips = BALANCE.orders.unlock.afterTrips;
    orders.init();
  }
  return { ctx, orders, coins, events };
}

function count(r: Rig, name: EventName): number {
  return r.events.filter((e) => e.name === name).length;
}

/** Put design `key` in slot `slot` with a target (tests drive the metrics directly). */
function force(r: Rig, slot: number, key: string, target: number): void {
  const s = r.ctx.state.orders.slots[slot];
  s.def = orderIndex(key);
  expect(s.def, key).toBeGreaterThanOrEqual(0);
  s.target = target;
  s.progress = 0;
  s.claimed = false;
}

function broken(ctx: Ctx, cause: BreakCause, o: Partial<BrokenCell> = {}): void {
  ctx.bus.emit('block:broken', {
    x: 25, y: 10, layer: 0 as LayerId, wall: false, special: 0, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1,
    fossilPiece: -1, roomId: -1, cause, ...o,
  } as BrokenCell);
}

function emit<K extends EventName>(ctx: Ctx, name: K, p: GameEvents[K]): void {
  ctx.bus.emit(name, p);
}

describe('lane O: the local calendar', () => {
  it('keys days and weeks by the local date, Monday first', () => {
    expect(dayKey(MONDAY)).toBe(20261130);
    expect(weekday(MONDAY)).toBe(0);
    expect(weekKey(MONDAY)).toBe(20261130);
    // Sunday 6 Dec belongs to the week of Monday 30 Nov; Monday 7 Dec starts the next one.
    expect(weekKey(local(2026, 12, 6, 23, 59))).toBe(20261130);
    expect(weekKey(local(2026, 12, 7, 0, 1))).toBe(20261207);
    expect(daysLeftInWeek(MONDAY)).toBe(7);
    expect(daysLeftInWeek(local(2026, 12, 6))).toBe(1);
    // Shift (debug): whole days, across a month and a year.
    expect(dayKey(MONDAY, 1)).toBe(20261201);
    expect(dayKey(local(2026, 12, 31), 1)).toBe(20270101);
    expect(daysBetween(20261230, 20270102)).toBe(3);
    expect(daysBetween(20270102, 20261230)).toBe(-3);
  });

  it('knows the local midnights around now', () => {
    const now = local(2026, 11, 30, 23, 30);
    const b = dayBounds(now, [0, 0]);
    expect(b[0]).toBe(local(2026, 11, 30, 0, 0));
    expect(b[1]).toBe(local(2026, 12, 1, 0, 0));
    expect(msToNextDay(now)).toBe(30 * 60_000);
  });

  it('rounds rewards to two significant figures', () => {
    expect(niceRound(1234)).toBe(1200);
    expect(niceRound(987_654)).toBe(990_000);
    expect(niceRound(87)).toBe(85);
    expect(niceRound(1)).toBe(5);
    expect(niceRound(0)).toBe(0);
  });
});

describe('lane O: the designs', () => {
  it('fit the stamp book, have unique keys, and name real metrics', () => {
    expect(ORDER_DEFS.length).toBeLessThanOrEqual(STAMP_COUNT);
    expect(ORDER_DEFS.length).toBeGreaterThanOrEqual(20);
    expect(new Set(ORDER_DEFS.map((d) => d.key)).size).toBe(ORDER_DEFS.length);
    const metrics = new Set<number>(Object.values(METRIC));
    for (const d of ORDER_DEFS) expect(metrics.has(d.metric), d.key).toBe(true);
    expect(ORDER_DEFS.filter((d) => d.weekly).length).toBeGreaterThanOrEqual(5);
    expect(ORDER_TEXT[orderIndex('faults')]).toBe('orders.text.faults');
    expect(ORDER_STAMP[orderIndex('faults')]).toBe('orders.stamp.faults');
  });

  it('every design has a target and the targets are positive whole numbers', () => {
    const T = BALANCE.orders.targets as unknown as Record<string, number | number[]>;
    for (const d of ORDER_DEFS) {
      const v = d.key === 'sellCoins' ? T.sellCoinsMinutes : T[d.key];
      expect(v, d.key).toBeDefined();
      const list = Array.isArray(v) ? v : [v];
      if (Array.isArray(v)) expect(v.length, d.key).toBe(BALANCE.layers.length);
      for (const n of list) expect(Number.isInteger(n) && n > 0, d.key).toBe(true);
    }
  });
});

describe('lane O: unlock (not in the FTUE)', () => {
  it('stays locked through the first trips, then unlocks at 8 trips', () => {
    const r = rig({ unlock: false });
    const st = r.ctx.state;
    expect(r.orders.unlocked()).toBe(false);
    expect(r.orders.list()).toEqual([]);
    expect(r.orders.claim(0)).toBe(false);
    st.stats.trips = BALANCE.orders.unlock.afterTrips - 1;
    r.orders.update(BALANCE.orders.checkEveryS + 0.01);
    expect(r.orders.unlocked()).toBe(false);
    st.stats.trips = BALANCE.orders.unlock.afterTrips;
    // list() never latches the unlock: the hub may be open, the rule is judged in the sim.
    expect(r.orders.list()).toEqual([]);
    r.orders.update(BALANCE.orders.checkEveryS + 0.01);
    expect(r.orders.unlocked()).toBe(true);
    expect(st.orders.day).toBe(20261130);
    expect(st.orders.week).toBe(20261130);
    expect(r.orders.list()).toHaveLength(ORDER_SLOTS);
    expect(count(r, 'orders:rolled')).toBe(1);
  });

  it('unlocks sooner with a pet hatched, at once for a returning player, and on a trip’s end', () => {
    const pet = rig({ unlock: false });
    pet.ctx.state.stats.trips = BALANCE.orders.unlock.afterTripsWithPet;
    pet.ctx.state.pets.push({ id: 1, species: 0, rarity: 0, stars: 0 });
    emit(pet.ctx, 'surface:arrived', { depthGained: 5, oreValue: 10, finds: 0, maxDepth: 40 });
    expect(pet.orders.unlocked()).toBe(true);

    const back = rig({ unlock: false });
    back.ctx.state.sessionCount = 2;
    back.ctx.state.stats.trips = BALANCE.orders.unlock.returningTrips;
    back.orders.update(BALANCE.orders.checkEveryS);
    expect(back.orders.unlocked()).toBe(true);

    const fresh = rig({ unlock: false });
    fresh.ctx.state.stats.trips = BALANCE.orders.unlock.returningTrips;
    fresh.orders.update(BALANCE.orders.checkEveryS);
    expect(fresh.orders.unlocked()).toBe(false);
  });
});

describe('lane O: rolling', () => {
  it('is deterministic from (createdAt, day): two games roll the same set', () => {
    const a = rig();
    const b = rig();
    expect(a.ctx.state.orders).toEqual(b.ctx.state.orders);
    const c = rig({ createdAt: 1_700_123_456_789 });
    const sig = (r: Rig): string => r.ctx.state.orders.slots.map((s) => s.def).join(',');
    // A different save or day gives a different set (overwhelmingly likely; this pair differs).
    const days: string[] = [];
    for (let i = 0; i < 6; i++) {
      c.orders.debugAdvanceDays(1);
      days.push(sig(c));
    }
    expect(new Set(days).size).toBeGreaterThan(3);
  });

  it('the first weekly ever is “sign off N dailies”, sized to the days left', () => {
    const mon = rig();
    const w = mon.ctx.state.orders.slots[WEEKLY_SLOT];
    expect(ORDER_DEFS[w.def].key).toBe('signOff');
    expect(w.target).toBe(BALANCE.orders.targets.signOff);
    const fri = rig({ now: local(2026, 12, 4, 10) });
    expect(fri.ctx.state.orders.slots[WEEKLY_SLOT].target).toBe(ORDER_DAILY * 2);
    const sun = rig({ now: local(2026, 12, 6, 10) });
    expect(sun.ctx.state.orders.slots[WEEKLY_SLOT].target).toBe(ORDER_DAILY);
  });

  it('never rolls three of a kind, avoids yesterday’s designs, and varies over a month', () => {
    const r = rig({
      configure: (ctx) => {
        // A mid-game player in Stone with room left, crews ahead and a pet.
        ctx.state.fieldMaxDepth = 90;
        ctx.state.recordDepth = 90;
        ctx.state.rivals.depths = [120, 130, 140, 60, 50, 40, 30];
        ctx.state.pets.push({ id: 1, species: 0, rarity: 0, stars: 0 });
        ctx.state.stats.rumblesEscaped = 1;
      },
    });
    const seen = new Set<number>();
    let prev: number[] = [];
    let repeats = 0;
    for (let day = 0; day < 30; day++) {
      const defs = r.ctx.state.orders.slots.slice(0, ORDER_DAILY).map((s) => s.def);
      expect(new Set(defs).size, 'three different designs').toBe(ORDER_DAILY);
      const kinds = defs.map((d) => ORDER_DEFS[d].kind);
      for (const k of kinds) expect(kinds.filter((x) => x === k).length, 'never three of a kind').toBeLessThan(3);
      expect(new Set(kinds).size, 'three kinds while the pool allows it').toBe(ORDER_DAILY);
      for (const d of defs) {
        seen.add(d);
        if (prev.includes(d)) repeats++;
        expect(ORDER_DEFS[d].weekly).toBe(false);
        // Stone: no Clay pots, no Basalt gas, no Void floats.
        expect(['pots', 'gas', 'combo', 'frost', 'floats', 'rareClay', 'legendary']).not.toContain(ORDER_DEFS[d].key);
      }
      prev = defs;
      r.orders.debugAdvanceDays(1);
    }
    expect(repeats, 'yesterday’s designs come back only when nothing else fits').toBe(0);
    expect(seen.size).toBeGreaterThanOrEqual(10);
    expect(seen.has(orderIndex('faults'))).toBe(true);
  });

  it('layer mechanics only while working in that layer with room left', () => {
    const inClay = rig({ configure: (ctx) => (ctx.state.fieldMaxDepth = 30) });
    const keys = new Set<string>();
    for (let i = 0; i < 40; i++) {
      for (const s of inClay.ctx.state.orders.slots.slice(0, ORDER_DAILY)) keys.add(ORDER_DEFS[s.def].key);
      inClay.orders.debugAdvanceDays(1);
    }
    expect(keys.has('pots') || keys.has('rareClay')).toBe(true);
    expect(keys.has('faults')).toBe(false);
    // Near the bottom of Clay (fewer than layerRoomM metres left): no Clay-bound orders.
    const late = rig({ configure: (ctx) => (ctx.state.fieldMaxDepth = 70) });
    for (let i = 0; i < 40; i++) {
      for (const s of late.ctx.state.orders.slots.slice(0, ORDER_DAILY)) expect(['pots', 'rareClay']).not.toContain(ORDER_DEFS[s.def].key);
      late.orders.debugAdvanceDays(1);
    }
  });
});

describe('lane O: local-day and Monday rollover (TestClock)', () => {
  it('rolls the dailies at local midnight, the weekly only on Monday', () => {
    const r = rig({ now: local(2026, 12, 1, 23, 59) }); // Tuesday 23:59
    const st = r.ctx.state;
    expect(st.orders.day).toBe(20261201);
    const week = st.orders.week;
    const weeklyDef = st.orders.slots[WEEKLY_SLOT].def;
    r.events.length = 0;
    // 23:59 -> 00:00:30 in one-second steps.
    for (let i = 0; i < 90; i++) {
      r.ctx.clock.advance(1);
      r.orders.update(1);
    }
    expect(st.orders.day).toBe(20261202);
    expect(st.orders.week).toBe(week);
    expect(st.orders.slots[WEEKLY_SLOT].def).toBe(weeklyDef);
    const rolled = r.events.filter((e) => e.name === 'orders:rolled');
    expect(rolled).toHaveLength(1);
    expect(rolled[0].payload).toEqual({ day: 20261202, week, daily: true, weekly: false });

    // Sunday 23:59 -> Monday: both roll.
    const s = rig({ now: local(2026, 12, 6, 23, 59, ) });
    s.events.length = 0;
    s.ctx.clock.advance(120);
    s.orders.update(1 / 60);
    expect(s.ctx.state.orders.day).toBe(20261207);
    expect(s.ctx.state.orders.week).toBe(20261207);
    expect(s.events.find((e) => e.name === 'orders:rolled')!.payload).toMatchObject({ daily: true, weekly: true });
  });

  it('a clock set back keeps today’s orders; a clock fixed by days rolls again', () => {
    const r = rig({ now: local(2026, 12, 3, 10) });
    const st = r.ctx.state;
    const before = JSON.stringify(st.orders);
    r.ctx.clock.wallMs = local(2026, 12, 2, 10);
    r.orders.update(1 / 60);
    expect(JSON.stringify(st.orders)).toBe(before);
    // An hour back across a Monday midnight leaves the weekly alone.
    const m = rig({ now: local(2026, 12, 7, 0, 30) });
    const w = JSON.stringify(m.ctx.state.orders.slots[WEEKLY_SLOT]);
    m.ctx.clock.wallMs = local(2026, 12, 6, 23, 30);
    m.orders.update(1 / 60);
    expect(JSON.stringify(m.ctx.state.orders.slots[WEEKLY_SLOT])).toBe(w);
    expect(m.ctx.state.orders.week).toBe(20261207);
    // Days back: a clock being fixed.
    r.ctx.clock.wallMs = local(2026, 11, 20, 10);
    r.orders.update(1 / 60);
    expect(st.orders.day).toBe(20261120);
  });

  it('debugAdvanceDays moves the calendar', () => {
    const r = rig();
    r.orders.debugAdvanceDays(1);
    expect(r.ctx.state.orders.day).toBe(20261201);
    r.orders.debugAdvanceDays(6);
    expect(r.ctx.state.orders.day).toBe(20261207);
    expect(r.ctx.state.orders.week).toBe(20261207);
    expect(r.orders.dayShift).toBe(7);
  });
});

describe('lane O: progress', () => {
  it('counts blocks (walls only for the wall order), never Wendy or debug breaks, and pets separately', () => {
    const r = rig();
    force(r, 0, 'blocks', 3);
    force(r, 1, 'walls', 2);
    force(r, 2, 'petDigs', 2);
    const st = r.ctx.state.orders.slots;
    broken(r.ctx, 'dig');
    broken(r.ctx, 'chain', { wall: true });
    broken(r.ctx, 'wendy', { wall: true });
    broken(r.ctx, 'debug');
    broken(r.ctx, 'pet');
    expect(st[0].progress).toBe(2);
    expect(st[1].progress).toBe(1);
    expect(st[2].progress).toBe(1);
    broken(r.ctx, 'blast', { wall: true }); // finishes both
    broken(r.ctx, 'dig'); // past the target: clamped
    broken(r.ctx, 'dig', { wall: true });
    expect(st[0].progress).toBe(3);
    expect(st[1].progress).toBe(2);
    const done = r.events.filter((e) => e.name === 'order:done').map((e) => (e.payload as { slot: number }).slot);
    expect(done).toEqual([0, 1]);
  });

  it('counts metres of new ground in the field, fault chains, combos, ore filters and sells', () => {
    const r = rig();
    const s = r.ctx.state;
    force(r, 0, 'metres', 10);
    force(r, 1, 'faults', 2);
    force(r, 2, 'combo', 2);
    force(r, 3, 'sellCoins', 500);
    s.fieldMaxDepth = 20;
    emit(r.ctx, 'depth:changed', { depth: 15, row: 14 }); // old ground
    emit(r.ctx, 'depth:changed', { depth: 21, row: 20 });
    s.fieldMaxDepth = 21;
    emit(r.ctx, 'depth:changed', { depth: 24, row: 23 });
    emit(r.ctx, 'depth:changed', { depth: 24, row: 23 });
    expect(s.orders.slots[0].progress).toBe(4);
    emit(r.ctx, 'fault:chain', { faultId: 1, cells: 1 });
    emit(r.ctx, 'fault:chain', { faultId: 2, cells: 5 });
    expect(s.orders.slots[1].progress).toBe(1);
    for (let step = 1; step <= 4; step++) emit(r.ctx, 'combo', { color: 1, mult: step, step });
    expect(s.orders.slots[2].progress).toBe(1);
    emit(r.ctx, 'sell', { amount: 320, count: 8 });
    emit(r.ctx, 'sell', { amount: 400, count: 8 });
    expect(s.orders.slots[3].progress).toBe(500);

    const o = rig();
    force(o, 0, 'rareClay', 2);
    force(o, 1, 'golden', 2);
    force(o, 2, 'goldRush', 2);
    force(o, 3, 'fullPacks', 2);
    const ore = (layer: number, rarity: number, mutation = 0, goldRush = false): void =>
      emit(o.ctx, 'ore:collected', { x: 25, y: 40, rarity: rarity as 0, mutation: mutation as 0, goldRush, value: 10, layer: layer as LayerId });
    ore(LAYER.Clay, RARITY.Common);
    ore(LAYER.Topsoil, RARITY.Epic);
    ore(LAYER.Clay, RARITY.Rare, 1, true);
    ore(LAYER.Clay, RARITY.Epic, 2);
    const sl = o.ctx.state.orders.slots;
    expect(sl[0].progress).toBe(2);
    expect(sl[1].progress).toBe(2);
    expect(sl[2].progress).toBe(1);
    emit(o.ctx, 'sell', { amount: 100, count: 9 }); // capacity 10 in the fake economy
    emit(o.ctx, 'sell', { amount: 100, count: 14 });
    expect(sl[3].progress).toBe(1);
  });

  it('grades, purchases, hatches, overtakes and rumbles', () => {
    const r = rig();
    force(r, 0, 'gradeB', 2);
    force(r, 1, 'upgrades', 2);
    force(r, 2, 'overtakes', 2);
    force(r, 3, 'gradeA', 2);
    const sl = r.ctx.state.orders.slots;
    emit(r.ctx, 'grade:stamped', { grade: 'C', verdictKey: 'x' });
    emit(r.ctx, 'grade:stamped', { grade: 'B', verdictKey: 'x' });
    emit(r.ctx, 'grade:stamped', { grade: 'S', verdictKey: 'x' });
    expect(sl[0].progress).toBe(2);
    expect(sl[3].progress).toBe(1);
    emit(r.ctx, 'purchase', { item: 'egg', level: 1, cost: 450 });
    emit(r.ctx, 'purchase', { item: 'backpack', level: 1, cost: 150 });
    expect(sl[1].progress).toBe(1);
    emit(r.ctx, 'rival:overtake', { crewId: 1, byPlayer: false, bonus: 0 });
    emit(r.ctx, 'rival:overtake', { crewId: 2, byPlayer: true, bonus: 5 });
    expect(sl[2].progress).toBe(1);
  });

  it('throttles order:progress, then emits order:done exactly once at the target', () => {
    const r = rig();
    force(r, 0, 'blocks', 5);
    r.events.length = 0;
    for (let i = 0; i < 4; i++) broken(r.ctx, 'dig');
    expect(count(r, 'order:progress')).toBe(0); // flushed from update()
    r.orders.update(1 / 60);
    expect(count(r, 'order:progress')).toBe(1);
    expect((r.events.find((e) => e.name === 'order:progress')!.payload as { progress: number }).progress).toBe(4);
    broken(r.ctx, 'dig');
    broken(r.ctx, 'dig');
    expect(count(r, 'order:done')).toBe(1);
    expect(r.events.filter((e) => e.name === 'order:progress').pop()!.payload).toMatchObject({ slot: 0, progress: 5, target: 5 });
    r.orders.update(1);
    expect(count(r, 'order:done')).toBe(1);
  });
});

describe('lane O: claim, rewards and stamps', () => {
  it('pays coins (source order), stamps the design, counts the claim and saves; never twice', () => {
    const r = rig({ configure: (ctx) => (ctx.state.totalEarned = 1_000_000) });
    const st = r.ctx.state;
    force(r, 0, 'faults', 1);
    expect(r.orders.claim(0)).toBe(false); // not done yet
    emit(r.ctx, 'fault:chain', { faultId: 1, cells: 4 });
    const v = r.orders.list()[0];
    expect(v.done).toBe(true);
    expect(v.reward.stamp).toBe(true);
    // Fake economy: 1 coin/s -> 3 minutes = 180, under the cap; two significant figures.
    expect(v.reward).toEqual({ coins: 180, eggTokens: 0, stamp: true });
    r.events.length = 0;
    expect(r.orders.claim(0)).toBe(true);
    expect(r.coins).toEqual([{ amount: 180, source: 'order' }]);
    expect(st.stamps[orderIndex('faults')]).toBe(true);
    expect(st.stats.ordersClaimed).toBe(1);
    expect(r.events.find((e) => e.name === 'order:claimed')!.payload).toEqual({ slot: 0, def: orderIndex('faults'), coins: 180, eggTokens: 0, stampNew: true });
    expect(count(r, 'save:request')).toBeGreaterThan(0);
    expect(r.orders.claim(0)).toBe(false);
    expect(r.orders.claim(-1)).toBe(false);
    expect(r.orders.claim(ORDER_SLOTS)).toBe(false);
    expect(r.coins).toHaveLength(1);
    expect(r.orders.list()[0].reward.stamp).toBe(false);
  });

  it('the third daily pays an egg token, the weekly two, and the weekly counts claimed dailies', () => {
    const r = rig({ configure: (ctx) => (ctx.state.totalEarned = 1_000_000) });
    const st = r.ctx.state;
    expect(r.orders.rewardOf(TOKEN_SLOT)).toEqual({ coins: 120, eggTokens: BALANCE.orders.reward.dailyTokens });
    expect(r.orders.rewardOf(WEEKLY_SLOT)).toEqual({ coins: 1200, eggTokens: BALANCE.orders.reward.weeklyTokens });
    force(r, WEEKLY_SLOT, 'signOff', 2);
    for (let i = 0; i < ORDER_DAILY; i++) r.orders.debugComplete(i);
    expect(r.orders.claim(0)).toBe(true);
    expect(st.orders.slots[WEEKLY_SLOT].progress).toBe(1);
    expect(r.orders.claim(TOKEN_SLOT)).toBe(true);
    expect(st.eggTokens).toBe(BALANCE.orders.reward.dailyTokens);
    expect(r.orders.list()[WEEKLY_SLOT].done).toBe(true);
    expect(r.orders.claim(WEEKLY_SLOT)).toBe(true);
    expect(st.eggTokens).toBe(BALANCE.orders.reward.dailyTokens + BALANCE.orders.reward.weeklyTokens);
  });

  it('caps coins by everything earned so far (early game), with a floor', () => {
    const r = rig();
    r.ctx.economy.earningRatePerS = () => 50; // 3 min = 9,000
    r.ctx.state.totalEarned = 4_000;
    expect(r.orders.rewardOf(0).coins).toBe(niceRound(4_000 * BALANCE.orders.reward.dailyCapFrac));
    r.ctx.state.totalEarned = 0;
    expect(r.orders.rewardOf(0).coins).toBe(BALANCE.orders.reward.dailyMin);
    expect(r.orders.rewardOf(WEEKLY_SLOT).coins).toBe(BALANCE.orders.reward.weeklyMin);
    r.ctx.state.totalEarned = 1e9;
    expect(r.orders.rewardOf(0).coins).toBe(9_000);
    expect(r.orders.rewardOf(TOKEN_SLOT).coins).toBe(6_000);
    expect(r.orders.rewardOf(WEEKLY_SLOT).coins).toBe(60_000);
  });

  it('files finished but unclaimed orders when their day ends; unfinished ones lapse', () => {
    const r = rig({ now: local(2026, 12, 2, 23, 0) });
    const st = r.ctx.state;
    r.orders.debugComplete(1);
    st.orders.slots[0].progress = 0;
    const lapsedDef = st.orders.slots[0].def;
    r.events.length = 0;
    r.ctx.clock.advance(3600);
    r.orders.update(1 / 60);
    expect(st.orders.day).toBe(20261203);
    expect(r.coins).toHaveLength(1);
    expect(st.stats.ordersClaimed).toBe(1);
    const toast = r.events.find((e) => e.name === 'toast')!.payload as GameEvents['toast'];
    expect(toast.key).toBe('orders.toast.filed');
    expect(st.orders.slots.slice(0, ORDER_DAILY).every((s) => !s.claimed && s.progress === 0)).toBe(true);
    void lapsedDef;
  });
});

describe('lane O: save round trip', () => {
  it('orders, tokens and stamps survive serializeState / deserializeState, and the day does not re-roll', () => {
    const r = rig();
    const st = r.ctx.state;
    force(r, 0, 'blocks', 100);
    for (let i = 0; i < 7; i++) broken(r.ctx, 'dig');
    r.orders.debugComplete(1);
    expect(r.orders.claim(1)).toBe(true);
    st.eggTokens = 3;
    const back = deserializeState(serializeState(st), r.ctx.clock.now());
    expect(back).not.toBeNull();
    expect(back!.orders).toEqual(st.orders);
    expect(back!.stamps).toEqual(st.stamps);
    expect(back!.eggTokens).toBe(3);
    expect(back!.stats.ordersClaimed).toBe(1);
    // A new session on the same day: same orders, progress kept.
    const again = rig({ unlock: false, configure: (ctx) => (ctx.state = back!) });
    expect(again.orders.unlocked()).toBe(true);
    const before = JSON.stringify(again.ctx.state.orders);
    again.orders.update(1 / 60);
    expect(again.orders.list()[0].progress).toBe(7);
    expect(JSON.stringify(again.ctx.state.orders)).toBe(before);
    expect(count(again, 'orders:rolled')).toBe(0);
  });
});
