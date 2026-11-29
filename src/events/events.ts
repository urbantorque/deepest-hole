/**
 * Lane E. EventsApi: global-clock events (SPEC §9).
 *  - Schedule: schedule.ts (5-min UTC slots, deterministic hash, no kind twice in a row, live for
 *    the first 90 s of the slot). active()/isActive()/next() are computed live from ctx.clock.now(),
 *    so the HUD chip and economy are right even while the sim is paused.
 *  - update(dt) (fixed step) emits 'event:start' / 'event:end' on transitions and runs Wendy.
 *  - Worm Migration: Wendy passes once per live Worm Migration, as soon as the sim runs during it
 *    (at the slot start for a running game; on the first unpaused step for a game that was paused
 *    or booted mid-event). Her tunnel's top row = base row + 5..15 (hash of the slot), nudged off
 *    any Buried Room footprint; base row = the miner's row underground, else their return point.
 *  - trigger(kind) (debug/e2e) starts that event now for its normal 90 s.
 *  - Gold Rush / Crystal Rain effects are applied by Lane C through isActive().
 * Allocation-free per step: payload and view objects are reused (listeners copy what they keep).
 */
import type { Ctx } from '../core/context';
import type { EventsApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { EVENT_KINDS, type EventKind } from '../core/ids';
import { eventForSlot, slotOf, slotStartMs, wendyOffsetForSlot } from './schedule';
import { WendyPass, type WendyView } from './wendy';

export interface EventsImpl extends EventsApi {
  /** Wendy's pass with head x (render, characters). */
  wendy(): WendyView | null;
  /** Cells Wendy cleared in the last/current pass (debug, tests). */
  readonly wendyCleared: number;
}

interface Live {
  kind: EventKind;
  endsAt: number;
}

export function createEvents(ctx: Ctx): EventsImpl {
  const B = ctx.balance.events;
  const slotMs = B.slotMs;
  const activeMs = B.activeMs;

  /** Debug override (trigger): wins over the schedule until it ends. */
  let override: { kind: EventKind; startMs: number; endsAt: number; slot: number } | null = null;
  /** Instance key of the live event we announced (-1 none). */
  let liveKey = -1;
  let liveKind: EventKind | null = null;
  /** Instance key whose Wendy pass already ran. */
  let wendyKey = -1;
  /** Slot that seeds the current live instance (for Wendy's offset). */
  let liveSlot = 0;

  const wendy = new WendyPass();
  const liveOut: Live = { kind: 'goldRush', endsAt: 0 };
  const tmp: Live = { kind: 'goldRush', endsAt: 0 };
  const nextOut: { kind: EventKind; startsAt: number } = { kind: 'goldRush', startsAt: 0 };
  const startEv: GameEvents['event:start'] = { kind: 'goldRush', endsAt: 0 };
  const endEv: GameEvents['event:end'] = { kind: 'goldRush' };
  const wendyStartEv: GameEvents['wendy:start'] = { y: 0, durationS: B.wendyDurationS };
  const wendyEndEv: GameEvents['wendy:end'] = { y: 0, cleared: 0 };

  /** Fill `out` with the live event at `now`. Returns the seeding slot, or NaN if none is live. */
  function liveAt(now: number, out: Live): number {
    if (override) {
      if (now >= override.startMs && now < override.endsAt) {
        out.kind = override.kind;
        out.endsAt = override.endsAt;
        return override.slot;
      }
      if (now >= override.endsAt || now < override.startMs - slotMs) override = null;
    }
    const slot = slotOf(now, slotMs);
    const start = slotStartMs(slot, slotMs);
    if (now - start < activeMs) {
      out.kind = eventForSlot(slot);
      out.endsAt = start + activeMs;
      return slot;
    }
    return NaN;
  }

  function keyOf(l: Live): number {
    return l.endsAt * 4 + EVENT_KINDS.indexOf(l.kind);
  }

  /** Emit start/end on a change of the live instance; start Wendy when due. */
  function transition(): void {
    const slot = liveAt(ctx.clock.now(), tmp);
    const has = !Number.isNaN(slot);
    const key = has ? keyOf(tmp) : -1;
    if (key !== liveKey) {
      if (liveKind !== null) {
        endEv.kind = liveKind;
        liveKind = null;
        ctx.bus.emit('event:end', endEv);
      }
      liveKey = key;
      if (has) {
        liveKind = tmp.kind;
        liveSlot = slot;
        startEv.kind = tmp.kind;
        startEv.endsAt = tmp.endsAt;
        ctx.bus.emit('event:start', startEv);
      }
    }
    if (liveKind === 'wormMigration' && wendyKey !== liveKey && !wendy.active) {
      wendyKey = liveKey;
      startWendy(liveSlot);
    }
  }

  /** Row Wendy is measured from: the miner underground, else the point the lift returns to. */
  function baseRow(): number {
    const p = ctx.player;
    if (p && !p.atSurface && p.lift.state === 'none') return Math.max(0, p.y);
    const ry = ctx.state.player.returnY;
    return Math.max(0, Number.isFinite(ry) ? ry : 0);
  }

  function overlapsRoom(y: number, rows: number): boolean {
    const rooms = ctx.world.rooms();
    for (let i = 0; i < rooms.length; i++) {
      const r = rooms[i];
      if (y <= r.y0 + r.h - 1 && y + rows - 1 >= r.y0) return true;
    }
    return false;
  }

  function startWendy(slot: number): void {
    const rows = B.wendyTunnelRows;
    const base = baseRow();
    // FTUE: never cut through the guaranteed Topsoil column (DECISIONS.md, Phase 2).
    const minRow = B.wendyMinRow;
    let y = Math.max(minRow, base + wendyOffsetForSlot(slot));
    const [lo, hi] = B.wendyDepthOffset;
    const span = hi - lo + 1;
    for (let k = 0; k < span && overlapsRoom(y, rows); k++) y = Math.max(minRow, base + wendyOffsetForSlot(slot, k + 1));
    wendy.start(y, B.wendyDurationS, rows);
    wendyStartEv.y = y;
    wendyStartEv.durationS = wendy.durationS;
    ctx.bus.emit('wendy:start', wendyStartEv);
  }

  function endWendy(): void {
    wendyEndEv.y = wendy.y;
    wendyEndEv.cleared = wendy.cleared;
    ctx.bus.emit('wendy:end', wendyEndEv);
  }

  ctx.bus.on('world:reset', () => {
    if (!wendy.active) return;
    wendy.cancel();
    endWendy();
  });

  const api: EventsImpl = {
    update(dt: number): void {
      transition();
      if (wendy.active && wendy.update(dt, ctx.world)) endWendy();
    },

    active(): { kind: EventKind; endsAt: number } | null {
      const slot = liveAt(ctx.clock.now(), liveOut);
      return Number.isNaN(slot) ? null : liveOut;
    },

    next(): { kind: EventKind; startsAt: number } {
      const s = slotOf(ctx.clock.now(), slotMs) + 1;
      nextOut.kind = eventForSlot(s);
      nextOut.startsAt = slotStartMs(s, slotMs);
      return nextOut;
    },

    isActive(kind: EventKind): boolean {
      const slot = liveAt(ctx.clock.now(), tmp);
      return !Number.isNaN(slot) && tmp.kind === kind;
    },

    trigger(kind: EventKind): void {
      if (EVENT_KINDS.indexOf(kind) < 0) return;
      const now = ctx.clock.now();
      override = { kind, startMs: now, endsAt: now + activeMs, slot: slotOf(now, slotMs) };
      transition();
    },

    wendy(): WendyView | null {
      return wendy.active ? wendy.view : null;
    },

    get wendyCleared(): number {
      return wendy.cleared;
    },
  };
  return api;
}
