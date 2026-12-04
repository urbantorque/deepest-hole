/**
 * Roadmap Phase 8: Ride Catch (CatchApi). A ride up becomes a small skill moment: a few glinting
 * gems or coin bags drift across the shaft beside your cage, and a fresh press (Space or another
 * dig key, a click or a tap on the playfield: input.consumeCatch) as one crosses the cage catches
 * it. Optional and never needed: a catch pays a few seconds of earnings (src/catch/schedule.ts,
 * shared with the sim), a perfect one a little more.
 *
 *  - The catch opens on the first fixed step of a ride up that the ride's rewarded Skip offer does
 *    not hold (gameplay.holds(SDK_HOLD_RIDE): the ride overlay holds it while Skip is on screen, for
 *    the first lift.skipOfferS at most). Then crossTimes() spreads up to rideCatch.maxItems
 *    crossings over the rest of the ride. A press while the offer holds asks the overlay to drop it
 *    ('catch:wanted'). So the rewarded button and the catch are never on screen together.
 *  - Each item shows leadS before it crosses ('catch:spawn'), drifting across at driftCellsPerS.
 *    A press within windowS of a crossing catches the nearest one ('catch:caught': coins through
 *    economy.addCoins(…, 'catch'), stats.catches); within perfectS it is perfect. A press with
 *    nothing there ('catch:whiff') locks presses for whiffLockS, so mashing does not pay. An item
 *    windowS past its crossing is missed ('catch:missed') and drifts away.
 *  - Held keys never catch (edges only), so a hold-Space player rides as before.
 *  - The ride's end (arrival, a skipped ride, a new field) clears it.
 * Items, timing and kinds are hashed from the ride count: deterministic, no Math.random. No
 * allocation per step (fixed slots, pooled payloads).
 */
import type { Ctx } from '../core/context';
import type { CatchApi, CatchItemView } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { SDK_HOLD_RIDE } from '../core/ids';
import { catchKind, catchRarity, catchSide, catchValue, crossTimes, judgeCatch } from './schedule';

const SLOTS = 3;

export interface CatchInternals {
  /** The catch opened on this ride (tests). */
  readonly opened: () => boolean;
  /** Game second presses are locked until after a whiff (tests). */
  readonly lockedUntil: () => number;
}

export type CatchImpl = CatchApi & { readonly internals: CatchInternals };

function newItem(): CatchItemView {
  return { on: false, kind: 0, side: 1, crossAt: 0, shownAt: 0, state: 0, doneAt: 0, perfect: false, rarity: 1 };
}

export function createRideCatch(ctx: Ctx): CatchImpl {
  const b = ctx.balance;
  const items: CatchItemView[] = [];
  for (let i = 0; i < SLOTS; i++) items.push(newItem());
  const announced = new Uint8Array(SLOTS);
  const times: number[] = [0, 0, 0];
  /** A ride up is running (from 'lift:rideStart' up to its end). */
  let rideUp = false;
  let opened = false;
  /** Rides up so far this session: the hash seed of each ride's items. */
  let rides = 0;
  let lockUntil = -1;

  const spawnEv: GameEvents['catch:spawn'] = { slot: 0, kind: 0, side: 1, crossAt: 0, first: false };
  const caughtEv: GameEvents['catch:caught'] = { slot: 0, kind: 0, perfect: false, value: 0, x: 0, y: 0, n: 0 };
  const missedEv: GameEvents['catch:missed'] = { slot: 0, kind: 0 };
  const whiffEv: GameEvents['catch:whiff'] = {};
  const wantedEv: GameEvents['catch:wanted'] = {};

  function clear(): void {
    for (let i = 0; i < SLOTS; i++) {
      items[i].on = false;
      announced[i] = 0;
    }
  }

  function end(): void {
    rideUp = false;
    opened = false;
    lockUntil = -1;
    clear();
  }

  function held(): boolean {
    const g = ctx.gameplay;
    try {
      return !!g && typeof g.holds === 'function' && g.holds(SDK_HOLD_RIDE);
    } catch {
      return false;
    }
  }

  function seed(): number {
    return ((ctx.state.fieldNumber | 0) * 7919 + rides * 104729) | 0;
  }

  /** Schedule the items for the `leftS` seconds of ride that remain. */
  function open(nowS: number, leftS: number): void {
    opened = true;
    clear();
    const sd = seed();
    const n = crossTimes(b, leftS, sd, times);
    const lead = b.rideCatch.leadS;
    for (let k = 0; k < n && k < SLOTS; k++) {
      const it = items[k];
      it.on = true;
      it.kind = catchKind(b, sd, k);
      it.side = catchSide(sd, k);
      it.rarity = catchRarity(sd, k);
      it.crossAt = nowS + times[k];
      it.shownAt = it.crossAt - lead;
      it.state = 0;
      it.doneAt = 0;
      it.perfect = false;
    }
  }

  function cageX(): number {
    const p = ctx.player;
    return (Number.isFinite(p.x) ? p.x : 0) + 0.5;
  }

  function caught(i: number, nowS: number, perfect: boolean): void {
    const it = items[i];
    it.state = 1;
    it.doneAt = nowS;
    it.perfect = perfect;
    const s = ctx.state;
    s.stats.catches += 1;
    if (perfect) s.stats.catchesPerfect += 1;
    let rate = 0;
    try {
      rate = ctx.economy.earningRatePerS();
    } catch {
      rate = 0;
    }
    const value = catchValue(b, rate, it.kind, perfect);
    const x = cageX();
    const y = ctx.player.lift.cageY;
    ctx.economy.addCoins(value, 'catch', x, y);
    caughtEv.slot = i;
    caughtEv.kind = it.kind;
    caughtEv.perfect = perfect;
    caughtEv.value = value;
    caughtEv.x = x;
    caughtEv.y = y;
    caughtEv.n = s.stats.catches;
    ctx.bus.emit('catch:caught', caughtEv);
  }

  function press(nowS: number): void {
    if (nowS < lockUntil) return;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < SLOTS; i++) {
      const it = items[i];
      if (!it.on || it.state !== 0 || nowS < it.shownAt) continue;
      const d = Math.abs(nowS - it.crossAt);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    }
    const j = best >= 0 ? judgeCatch(b, nowS - items[best].crossAt) : 0;
    if (j > 0) {
      caught(best, nowS, j === 2);
      return;
    }
    lockUntil = nowS + b.rideCatch.whiffLockS;
    ctx.bus.emit('catch:whiff', whiffEv);
  }

  ctx.bus.on('lift:rideStart', (p) => {
    if (p.dir !== 'up') {
      end();
      return;
    }
    end();
    rideUp = true;
    rides += 1;
  });
  ctx.bus.on('lift:arrived', end);
  ctx.bus.on('lift:rideSkipped', end);
  ctx.bus.on('world:reset', end);

  const api: CatchImpl = {
    items,

    active(): boolean {
      return rideUp && opened;
    },

    offsetX(i: number, nowS: number): number {
      const it = items[i];
      if (!it) return 0;
      return it.side * b.rideCatch.driftCellsPerS * (it.crossAt - nowS);
    },

    update(): void {
      // Always drain the edge, so a press made while walking never fires on the next ride.
      const pressed = ctx.input.consumeCatch();
      const lift = ctx.player.lift;
      if (!rideUp) return;
      if (lift.state !== 'up') {
        end();
        return;
      }
      const now = ctx.clock.gameS;
      if (!opened) {
        if (held()) {
          if (pressed) ctx.bus.emit('catch:wanted', wantedEv);
          return;
        }
        open(now, lift.remainingS);
      }
      for (let i = 0; i < SLOTS; i++) {
        const it = items[i];
        if (!it.on) continue;
        if (!announced[i] && now >= it.shownAt) {
          announced[i] = 1;
          spawnEv.slot = i;
          spawnEv.kind = it.kind;
          spawnEv.side = it.side;
          spawnEv.crossAt = it.crossAt;
          spawnEv.first = i === 0;
          ctx.bus.emit('catch:spawn', spawnEv);
        }
      }
      if (pressed) press(now);
      for (let i = 0; i < SLOTS; i++) {
        const it = items[i];
        if (!it.on || it.state !== 0 || now <= it.crossAt + b.rideCatch.windowS) continue;
        it.state = 2;
        it.doneAt = now;
        missedEv.slot = i;
        missedEv.kind = it.kind;
        ctx.bus.emit('catch:missed', missedEv);
      }
    },

    internals: {
      opened: () => opened,
      lockedUntil: () => lockUntil,
    },
  };
  return api;
}
