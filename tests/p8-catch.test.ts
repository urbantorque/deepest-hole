/**
 * Roadmap Phase 8: less waiting, more playing.
 *  - Ride Catch's rules (src/catch/schedule.ts): how many items a ride carries, when they cross,
 *    the press window, what a catch pays, and the sim's expected value;
 *  - Ride Catch itself (src/catch/catch.ts): it opens on a ride up once the Skip offer's hold is
 *    gone (a press while it holds asks the overlay to drop it), catches on fresh presses only,
 *    pays perfect catches more, locks presses after a whiff, lets items drift past, and clears;
 *  - the input's catch edge (Space and the other dig keys, never a held key or a key repeat);
 *  - the quicker surface visit: the ore sells on arrival, the big stamp only for the first and
 *    record trips (bestGradeScore, saved), the short stamp in the corner otherwise, and the hub's
 *    Buy and ride down;
 *  - the pacing sim: catches pay, visits are short, and control time is at least 75%.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { catchCount, catchValue, crossTimes, expectedCatchValue, judgeCatch } from '../src/catch/schedule';
import { createRideCatch, type CatchImpl } from '../src/catch/catch';
import type { Ctx } from '../src/core/context';
import type { ShopItemView } from '../src/core/contracts';
import { SPAWN_X, rowOfDepth } from '../src/core/field';
import { SDK_HOLD_RIDE } from '../src/core/ids';
import { createInitialState } from '../src/core/state';
import { deserializeState, serializeState } from '../src/core/save';
import { FakePlatform, createTestCtx, noopAudio, noopInput, noopRender, noopUi } from '../src/core/testing';
import { TestClock } from '../src/core/time';
import { createGame, type Game } from '../src/game';
import { createInput, type EventTargetLike } from '../src/input/input';
import { byClass, harness } from '../src/ui/dev/harness';
import { isShown } from '../src/ui/dev/fakeDom';
import { GradeFlow } from '../src/ui/logic/core';
import { p8Ui } from '../src/ui/i18n/en.p8';
import { runSim } from '../tools/sim';

const C = BALANCE.rideCatch;
const DT = 1 / 60;

describe('Phase 8: Ride Catch rules', () => {
  it('a ride carries 0 items under minRideS, then more as it lengthens, never past maxItems', () => {
    expect(catchCount(BALANCE, 0)).toBe(0);
    expect(catchCount(BALANCE, C.minRideS - 0.01)).toBe(0);
    expect(catchCount(BALANCE, C.minRideS)).toBe(1);
    let last = 0;
    for (let s = C.minRideS; s <= 20; s += 0.25) {
      const n = catchCount(BALANCE, s);
      expect(n).toBeGreaterThanOrEqual(last);
      expect(n).toBeLessThanOrEqual(C.maxItems);
      last = n;
    }
    expect(last).toBe(C.maxItems);
  });

  it('crossings sit between firstAtS and the end gap, in order, at least spacingS apart, and repeat per seed', () => {
    const out = [0, 0, 0];
    const again = [0, 0, 0];
    for (let s = C.minRideS; s <= 12; s += 0.37) {
      for (const seed of [1, 7919, 104729 * 3]) {
        const n = crossTimes(BALANCE, s, seed, out);
        expect(n).toBe(catchCount(BALANCE, s));
        for (let k = 0; k < n; k++) {
          expect(out[k]).toBeGreaterThanOrEqual(C.firstAtS - 1e-9);
          expect(out[k]).toBeLessThanOrEqual(Math.max(C.firstAtS, s - C.endGapS) + 1e-9);
          if (k > 0) expect(out[k] - out[k - 1]).toBeGreaterThanOrEqual(C.spacingS - 1e-9);
        }
        crossTimes(BALANCE, s, seed, again);
        expect(again.slice(0, n)).toEqual(out.slice(0, n));
      }
    }
    // One item: the middle of the span.
    const n1 = crossTimes(BALANCE, C.minRideS, 5, out);
    expect(n1).toBe(1);
    expect(out[0]).toBeCloseTo((C.firstAtS + Math.max(C.firstAtS, C.minRideS - C.endGapS)) / 2, 9);
  });

  it('the press window: perfect within perfectS, caught within windowS, nothing past it', () => {
    expect(judgeCatch(BALANCE, 0)).toBe(2);
    expect(judgeCatch(BALANCE, C.perfectS)).toBe(2);
    expect(judgeCatch(BALANCE, -C.perfectS)).toBe(2);
    expect(judgeCatch(BALANCE, C.perfectS + 0.01)).toBe(1);
    expect(judgeCatch(BALANCE, -C.windowS)).toBe(1);
    expect(judgeCatch(BALANCE, C.windowS + 0.01)).toBe(0);
  });

  it('a catch pays a few seconds of earnings (at least minValue), bags and perfect catches more', () => {
    expect(catchValue(BALANCE, 0, 0, false)).toBe(C.minValue);
    expect(catchValue(BALANCE, NaN, 0, false)).toBe(C.minValue);
    const rate = 100;
    const gem = catchValue(BALANCE, rate, 0, false);
    expect(gem).toBe(Math.round(rate * C.valueS));
    expect(catchValue(BALANCE, rate, 1, false)).toBe(Math.round(rate * C.valueS * C.bagMult));
    expect(catchValue(BALANCE, rate, 0, true)).toBe(Math.round(rate * C.valueS * C.perfectMult));
    // The sim's expected value: the mean over kinds, catches and perfect shares.
    const e = expectedCatchValue(BALANCE, rate, 0.8, 0.25);
    const want = rate * C.valueS * (1 + C.bagChance * (C.bagMult - 1)) * 0.8 * (1 + 0.25 * (C.perfectMult - 1));
    expect(e).toBeCloseTo(want, 6);
    expect(expectedCatchValue(BALANCE, rate, 0, 0.5)).toBe(0);
  });
});

/** A ride harness: the real Ride Catch over a test ctx with a scripted lift, input and Skip hold. */
function rideHarness(): {
  ctx: Ctx & { clock: TestClock };
  rc: CatchImpl;
  coins: { amount: number; source: string }[];
  ev: string[];
  press(): void;
  hold: { on: boolean };
  step(seconds: number): void;
  rideUp(durationS: number): void;
  arrive(): void;
} {
  const ctx = createTestCtx();
  ctx.bus.strict = false;
  const hold = { on: false };
  let pressed = false;
  ctx.input = { ...noopInput(), consumeCatch: () => {
    const p = pressed;
    pressed = false;
    return p;
  } };
  ctx.gameplay = { block: () => {}, unblock: () => {}, active: true, begin: () => {}, holds: (r: string) => r === SDK_HOLD_RIDE && hold.on };
  const coins: { amount: number; source: string }[] = [];
  ctx.economy.earningRatePerS = () => 40;
  ctx.economy.addCoins = (amount, source) => {
    coins.push({ amount, source });
    ctx.state.coins += amount;
  };
  const rc = createRideCatch(ctx);
  ctx.rideCatch = rc;
  const ev: string[] = [];
  ctx.bus.on('catch:spawn', (p) => ev.push('spawn' + p.slot + (p.first ? '!' : '')));
  ctx.bus.on('catch:caught', (p) => ev.push('caught' + p.slot + (p.perfect ? '*' : '')));
  ctx.bus.on('catch:missed', (p) => ev.push('missed' + p.slot));
  ctx.bus.on('catch:whiff', () => ev.push('whiff'));
  ctx.bus.on('catch:wanted', () => ev.push('wanted'));
  const lift = ctx.player.lift as { state: string; durationS: number; remainingS: number; t: number; cageY: number };
  return {
    ctx,
    rc,
    coins,
    ev,
    hold,
    press: () => {
      pressed = true;
    },
    step(seconds: number): void {
      for (let i = 0; i < Math.round(seconds / DT); i++) {
        ctx.clock.advance(DT);
        if (lift.state === 'up') {
          lift.remainingS = Math.max(0, lift.remainingS - DT);
          lift.t = lift.durationS > 0 ? 1 - lift.remainingS / lift.durationS : 1;
        }
        rc.update(DT);
      }
    },
    rideUp(durationS: number): void {
      lift.state = 'up';
      lift.durationS = durationS;
      lift.remainingS = durationS;
      lift.t = 0;
      ctx.bus.emit('lift:rideStart', { dir: 'up', durationS });
    },
    arrive(): void {
      lift.state = 'none';
      ctx.bus.emit('lift:arrived', { where: 'surface', depth: 0 });
    },
  };
}

/** Step until `s` seconds before slot i crosses (game time). */
function stepTo(h: ReturnType<typeof rideHarness>, i: number, before = 0): void {
  const at = h.rc.items[i].crossAt - before;
  const left = at - h.ctx.clock.gameS;
  if (left > 0) h.step(left);
}

describe('Phase 8: Ride Catch in play', () => {
  it('opens on a ride up, announces each item before it crosses, and a press at the crossing catches it (perfect)', () => {
    const h = rideHarness();
    h.rideUp(8);
    h.step(DT);
    expect(h.rc.active()).toBe(true);
    expect(h.rc.internals.opened()).toBe(true);
    const n = h.rc.items.filter((it) => it.on).length;
    expect(n).toBe(catchCount(BALANCE, 8 - DT));
    stepTo(h, 0, C.leadS - 0.05);
    expect(h.ev).toContain('spawn0!');
    // The press on the step nearest the crossing: within perfectS.
    stepTo(h, 0, DT / 2);
    h.press();
    h.step(DT);
    expect(h.ev).toContain('caught0*');
    expect(h.ctx.state.stats.catches).toBe(1);
    expect(h.ctx.state.stats.catchesPerfect).toBe(1);
    expect(h.coins).toEqual([{ amount: catchValue(BALANCE, 40, h.rc.items[0].kind, true), source: 'catch' }]);
    expect(h.rc.items[0].state).toBe(1);
  });

  it('a late press inside the window still catches (not perfect); no press lets the item drift past', () => {
    const h = rideHarness();
    h.rideUp(9);
    h.step(DT);
    stepTo(h, 0, -(C.perfectS + 0.05));
    h.press();
    h.step(DT);
    expect(h.ev).toContain('caught0');
    expect(h.ev).not.toContain('caught0*');
    expect(h.ctx.state.stats.catchesPerfect).toBe(0);
    // Slot 1: never pressed.
    stepTo(h, 1, -(C.windowS + 0.05));
    expect(h.ev).toContain('missed1');
    expect(h.rc.items[1].state).toBe(2);
    expect(h.ctx.state.stats.catches).toBe(1);
  });

  it('a press with nothing there is a whiff and locks presses for whiffLockS (mashing does not pay)', () => {
    const h = rideHarness();
    h.rideUp(9);
    h.step(DT);
    // Well before the first item shows.
    h.press();
    h.step(DT);
    expect(h.ev).toEqual(['whiff']);
    expect(h.rc.internals.lockedUntil()).toBeCloseTo(h.ctx.clock.gameS + C.whiffLockS, 6);
    // Whiff right before the crossing: the press at the crossing is locked out.
    stepTo(h, 0, C.whiffLockS * 0.5 + C.windowS + 0.02);
    h.press();
    h.step(DT);
    stepTo(h, 0, DT / 2);
    h.press();
    h.step(DT);
    expect(h.ctx.state.stats.catches).toBe(0);
  });

  it('waits while the Skip offer holds the ride; a press asks to drop it; then opens with the ride left', () => {
    const h = rideHarness();
    h.hold.on = true;
    h.rideUp(9);
    h.step(1);
    expect(h.rc.internals.opened()).toBe(false);
    expect(h.rc.items.some((it) => it.on)).toBe(false);
    h.press();
    h.step(DT);
    expect(h.ev).toEqual(['wanted']);
    expect(h.ctx.state.stats.catches).toBe(0);
    // The overlay drops the hold: the catch opens with what is left of the ride.
    h.hold.on = false;
    h.step(DT);
    expect(h.rc.internals.opened()).toBe(true);
    const left = h.ctx.player.lift.remainingS + DT;
    expect(h.rc.items.filter((it) => it.on).length).toBe(catchCount(BALANCE, left));
    const first = h.rc.items[0];
    expect(first.crossAt - h.ctx.clock.gameS).toBeGreaterThan(C.firstAtS - 2 * DT);
  });

  it('a press made while walking is drained, rides down carry nothing, and the ride end clears it', () => {
    const h = rideHarness();
    h.press(); // on the lawn: consumed by the next step, never by the ride
    h.step(DT);
    h.rideUp(8);
    h.step(DT);
    expect(h.ev).toEqual([]);
    h.arrive();
    expect(h.rc.active()).toBe(false);
    expect(h.rc.items.some((it) => it.on)).toBe(false);
    const lift = h.ctx.player.lift as { state: string };
    lift.state = 'down';
    h.ctx.bus.emit('lift:rideStart', { dir: 'down', durationS: 5 });
    h.step(2);
    expect(h.rc.active()).toBe(false);
    expect(h.rc.items.some((it) => it.on)).toBe(false);
    // Too short a ride: nothing to catch.
    h.rideUp(C.minRideS - 0.2);
    h.step(DT);
    expect(h.rc.items.some((it) => it.on)).toBe(false);
  });

  it('each ride has its own items (hashed from the ride count), the same on a replay of the session', () => {
    const a = rideHarness();
    const b = rideHarness();
    const sig = (h: ReturnType<typeof rideHarness>) => h.rc.items.map((it) => `${it.on}:${it.kind}:${it.side}:${it.rarity}`).join('|');
    a.rideUp(9);
    a.step(DT);
    b.rideUp(9);
    b.step(DT);
    expect(sig(a)).toBe(sig(b));
    const first = sig(a);
    let differs = false;
    for (let r = 0; r < 6 && !differs; r++) {
      a.arrive();
      a.rideUp(9);
      a.step(DT);
      differs = sig(a) !== first;
    }
    expect(differs).toBe(true);
  });
});

describe('Phase 8: the catch press (input)', () => {
  type Fn = (e: Event) => void;
  class T implements EventTargetLike {
    readonly ls: { type: string; fn: Fn }[] = [];
    addEventListener(type: string, fn: Fn): void {
      this.ls.push({ type, fn });
    }
    removeEventListener(): void {}
    getBoundingClientRect() {
      return { left: 0, top: 0 };
    }
    setPointerCapture(): void {}
    fire(type: string, props: Record<string, unknown>): void {
      const ev = { cancelable: true, defaultPrevented: false, preventDefault() {}, ...props };
      for (const l of this.ls.slice()) if (l.type === type) l.fn(ev as unknown as Event);
    }
  }

  it('Space (or another dig key) gives one catch press; a key repeat or a second dig key while one is held does not', () => {
    const ctx = createTestCtx();
    const win = new T();
    const input = createInput(ctx, { win, doc: new T() });
    ctx.input = input;
    input.init(new T() as unknown as HTMLElement);
    win.fire('keydown', { code: 'Space', key: ' ' });
    expect(input.consumeCatch()).toBe(true);
    expect(input.consumeCatch()).toBe(false);
    win.fire('keydown', { code: 'Space', key: ' ', repeat: true });
    expect(input.consumeCatch()).toBe(false);
    win.fire('keydown', { code: 'KeyS', key: 's' }); // another dig key while Space is held
    expect(input.consumeCatch()).toBe(false);
    win.fire('keyup', { code: 'KeyS', key: 's' });
    win.fire('keyup', { code: 'Space', key: ' ' });
    win.fire('keydown', { code: 'ArrowDown', key: 'ArrowDown' });
    expect(input.consumeCatch()).toBe(true);
    win.fire('keyup', { code: 'ArrowDown', key: 'ArrowDown' });
    // The touch dig button's virtual press.
    input.setVirtual('dig', true);
    expect(input.consumeCatch()).toBe(true);
    input.setVirtual('dig', true);
    expect(input.consumeCatch()).toBe(false);
    input.setVirtual('dig', false);
  });
});

function boot(): Game & { clock: TestClock } {
  const clock = new TestClock();
  const game = createGame({
    platform: new FakePlatform(),
    clock,
    debug: true,
    rngSeed: 7,
    overrides: { render: () => noopRender(), ui: () => noopUi(), audio: () => noopAudio(), input: () => noopInput() },
  });
  game.ctx.bus.strict = true;
  game.ctx.gameplay.begin();
  return Object.assign(game, { clock });
}

async function run(g: Game, seconds: number): Promise<void> {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    g.step(DT);
    if (i % 30 === 0) await Promise.resolve();
  }
}

describe('Phase 8: the quicker surface visit (game)', () => {
  it('the ore sells on arrival (before the hub), the first trip gets the big stamp, a worse one the short stamp, a better one a record', async () => {
    const g = boot();
    const { ctx } = g;
    const stamps: { full?: boolean; record?: boolean }[] = [];
    const order: string[] = [];
    ctx.bus.on('sell', (p) => order.push('sell ' + p.amount));
    ctx.bus.on('surface:arrived', () => order.push('arrived'));
    ctx.bus.on('grade:stamped', (p) => {
      stamps.push({ full: p.full, record: p.record });
      order.push('stamped');
    });
    const trip = async (m: number, ore: number): Promise<void> => {
      ctx.player.teleport(SPAWN_X, rowOfDepth(m));
      ctx.economy.debugFillBackpack();
      expect(ctx.state.backpack.count).toBeGreaterThan(0);
      ctx.state.trip.startDepth = 0;
      ctx.state.trip.maxDepth = m;
      ctx.state.trip.oreValue = ore;
      ctx.state.trip.finds = 0;
      expect(ctx.player.callLift()).toBe(true);
      await run(g, 25);
      expect(ctx.player.atSurface).toBe(true);
      expect(ctx.state.backpack.count).toBe(0);
    };
    await trip(6, 5);
    // The economy hears the arrival first: the sale comes before the stamp (and the hub).
    expect(order[0]).toMatch(/^sell [1-9]/);
    expect(order.indexOf('stamped')).toBeGreaterThan(0);
    expect(order).toContain('arrived');
    expect(stamps[0]).toEqual({ full: true, record: false });
    const best = ctx.state.bestGradeScore;
    expect(best).toBeGreaterThanOrEqual(0);
    await trip(2, 1);
    expect(stamps[1]).toEqual({ full: false, record: false });
    expect(ctx.state.bestGradeScore).toBe(best);
    await trip(30, 50_000);
    expect(stamps[2]).toEqual({ full: true, record: true });
    expect(ctx.state.bestGradeScore).toBeGreaterThan(best);
  });

  it('the best grade score and the catch counts are saved', () => {
    const s = createInitialState(1_700_000_000_000);
    expect(s.bestGradeScore).toBe(-1);
    s.bestGradeScore = 1.234567;
    s.stats.catches = 9;
    s.stats.catchesPerfect = 4;
    const back = deserializeState(serializeState(s), 1_700_000_000_000);
    expect(back).not.toBeNull();
    expect(back!.bestGradeScore).toBeCloseTo(1.235, 9);
    expect(back!.stats.catches).toBe(9);
    expect(back!.stats.catchesPerfect).toBe(4);
    // An old save (no field) reads as "no stamp yet".
    const raw = JSON.parse(serializeState(createInitialState(1_700_000_000_000)));
    delete raw.bestGradeScore;
    expect(deserializeState(JSON.stringify(raw), 1_700_000_000_000)!.bestGradeScore).toBe(-1);
  });
});

describe('Phase 8: the quicker surface visit (UI)', () => {
  it('GradeFlow: a short stamp holds the hub back only its own hold', () => {
    const f = new GradeFlow(3.4, 2.5);
    f.onArrived();
    expect(f.onStamped('C', 'grade.C.0', BALANCE.inspector.shortHoldS)).toBe(true);
    expect(f.holdS).toBe(BALANCE.inspector.shortHoldS);
    expect(f.update(BALANCE.inspector.shortHoldS - 0.05)).toBe(false);
    expect(f.update(0.1)).toBe(true);
    const g = new GradeFlow(3.4, 2.5);
    g.onArrived();
    g.onStamped('A', 'grade.A.0');
    expect(g.holdS).toBe(3.4);
  });

  function surfaceHarness(items: ShopItemView[] | null, coins = 200) {
    return harness({
      configure: (ctx, calls) => {
        ctx.state.hints.pickaxe = true;
        ctx.state.tool.tier = 1;
        ctx.state.coins = coins;
        ctx.state.backpack.count = 0;
        ctx.state.player.returnY = 40; // a hole to ride back down to
        if (items) ctx.economy.shopItems = () => items;
        ctx.economy.buy = (k) => {
          calls.push('buy:' + k);
          return true;
        };
        ctx.player.rideDown = () => {
          calls.push('rideDown');
          return true;
        };
      },
    });
  }
  const item = (kind: ShopItemView['kind'], cost: number, affordable: boolean, current = 3, next = 4): ShopItemView => ({
    kind,
    nameKey: kind === 'tool' ? 'tool.pickaxe' : 'upgrade.' + kind,
    level: 1,
    maxed: false,
    locked: false,
    cost,
    affordable,
    current,
    next,
  });

  it('a short stamp: no big stamp, the hub opens after shortHoldS, and the chip shows in the corner, then goes', () => {
    const h = surfaceHarness([item('backpack', 50, true)]);
    let done = 0;
    h.ctx.bus.on('grade:done', () => done++);
    h.ctx.bus.emit('surface:arrived', { depthGained: 3, oreValue: 10, finds: 0, maxDepth: 3 });
    h.ctx.bus.emit('grade:stamped', { grade: 'C', verdictKey: 'grade.C.0', full: false, record: false });
    h.frames(0.1);
    expect(isShown(h.tid('grade-stamp')!)).toBe(false);
    expect(isShown(h.tid('grade-chip')!)).toBe(false);
    h.frames(BALANCE.inspector.shortHoldS);
    expect(done).toBe(1);
    const chip = h.tid('grade-chip')!;
    expect(isShown(chip)).toBe(true);
    expect(chip.textContent).toContain(p8Ui['grade.short'].replace('{grade}', 'C'));
    h.frames(BALANCE.inspector.shortStampS + 0.2);
    expect(isShown(chip)).toBe(false);
  });

  it('a record trip: the big stamp with its "Personal best" ribbon; the first stamp ever has no ribbon', () => {
    const h = surfaceHarness(null);
    h.ctx.bus.emit('surface:arrived', { depthGained: 30, oreValue: 900, finds: 0, maxDepth: 30 });
    h.ctx.bus.emit('grade:stamped', { grade: 'A', verdictKey: 'grade.A.0', full: true, record: true });
    h.frames(0.1);
    expect(isShown(h.tid('grade-stamp')!)).toBe(true);
    expect(isShown(h.tid('grade-best')!)).toBe(true);
    const h2 = surfaceHarness(null);
    h2.ctx.bus.emit('surface:arrived', { depthGained: 3, oreValue: 9, finds: 0, maxDepth: 3 });
    h2.ctx.bus.emit('grade:stamped', { grade: 'D', verdictKey: 'grade.D.0', full: true, record: false });
    h2.frames(0.1);
    expect(isShown(h2.tid('grade-stamp')!)).toBe(true);
    expect(isShown(h2.tid('grade-best')!)).toBe(false);
  });

  it('with the backpack sold, the hub offers the Best buy as one tap: Buy and ride down', () => {
    const h = surfaceHarness([item('lamp', 50, true), item('backpack', 900, false, 10, 15)]);
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.25);
    const buy = h.tid('buy-ride')!;
    expect(isShown(buy)).toBe(true);
    expect(isShown(h.tid('sell-all')!)).toBe(false);
    expect(byClass(buy, 'dh-sell__main')!.textContent).toBe(p8Ui['hub.buyRide']);
    expect(byClass(buy, 'dh-sell__sub')!.textContent).toContain('50');
    // Label in name (WCAG 2.5.3): the spoken name starts with the words on the button.
    expect(buy.getAttribute('aria-label')!.startsWith(p8Ui['hub.buyRide'])).toBe(true);
    buy.click();
    h.frames(0.1);
    expect(h.calls).toContain('buy:lamp');
    expect(h.calls.indexOf('rideDown')).toBeGreaterThan(h.calls.indexOf('buy:lamp'));
  });

  it('nothing affordable: the button waits, disabled, and says what is next and how far off it is', () => {
    const h = surfaceHarness([item('lamp', 500, false), item('backpack', 900, false, 10, 15)], 120);
    h.ctx.bus.emit('surface:ready', {});
    h.frames(0.25);
    const buy = h.tid('buy-ride')!;
    expect(isShown(buy)).toBe(true);
    expect((buy as unknown as { disabled: boolean }).disabled).toBe(true);
    expect(byClass(buy, 'dh-sell__main')!.textContent).toBe(p8Ui['hub.saving']);
    expect(byClass(buy, 'dh-sell__sub')!.textContent).toContain('380');
    expect(buy.getAttribute('aria-label')!.startsWith(p8Ui['hub.saving'])).toBe(true);
    buy.click();
    h.frames(0.1);
    expect(h.calls.filter((c) => c.startsWith('buy:'))).toEqual([]);
  });

  it('an arrival sale with the hub closed pops "+amount" over the sell stand', () => {
    const h = surfaceHarness(null);
    expect(byClass(h.root, 'is-sell')).toBeFalsy();
    h.ctx.bus.emit('sell', { amount: 420, count: 7 });
    h.frames(0.05);
    const pop = byClass(h.root, 'is-sell');
    expect(pop).toBeTruthy();
    expect(pop!.textContent).toContain('420');
  });
});

describe('Phase 8: the pacing sim', () => {
  it('catches pay, a surface visit is short, and control time is at least 75% (greedy, one seed)', () => {
    const r = runSim({ seed: 20261129, maxHours: 2, voidMinutes: 0, profile: 'greedy' });
    const control = r.rows.find((x) => x.key === 'control')!;
    expect(control.t).toBeGreaterThanOrEqual(75);
    const visit = r.rows.find((x) => x.key === 'visit')!;
    expect(visit.t).toBeLessThanOrEqual(10);
    expect(r.report).toMatch(/Ride Catch: [1-9]\d* items/);
  });
});
