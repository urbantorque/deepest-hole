/**
 * Lane E: global-clock events (SPEC §9, §20.2): schedule determinism (same slot -> same event,
 * never the same event twice in a row, 90 s live window), start/end events, trigger, and Wendy
 * (clears only diggable cells in her two rows, left to right, and drops Rare castings in your lane).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import type { RoomPlacement } from '../src/core/contracts';
import type { GameEvents } from '../src/core/events';
import { DIG_MAX_X, DIG_MIN_X, PLAYER_X0, PLAYER_X1 } from '../src/core/field';
import { EVENT_KINDS, type EventKind } from '../src/core/ids';
import { FakeWorld, createTestCtx, noopPlayer } from '../src/core/testing';
import { createEvents } from '../src/events/events';
import { eventForSlot, eventIndexForSlot, slotOf, wendyOffsetForSlot } from '../src/events/schedule';
import { WENDY_X0, WENDY_X1, wendyHeadX } from '../src/events/wendy';
import { createInspector } from '../src/characters/inspector';
import type { TestClock } from '../src/core/time';
import { byClass, harness } from '../src/ui/dev/harness';

const SLOT = BALANCE.events.slotMs;
const LIVE = BALANCE.events.activeMs;
const DT = 1 / 60;

function rig(wallMs?: number) {
  const ctx = createTestCtx();
  if (wallMs !== undefined) ctx.clock.wallMs = wallMs;
  const world = ctx.world as FakeWorld;
  const events = createEvents(ctx);
  const log: { name: string; p: unknown }[] = [];
  for (const n of ['event:start', 'event:end', 'wendy:start', 'wendy:end'] as const) {
    ctx.bus.on(n, (p: GameEvents[typeof n]) => log.push({ name: n, p: { ...p } }));
  }
  const step = (seconds: number) => {
    const n = Math.round(seconds / DT);
    for (let i = 0; i < n; i++) {
      ctx.clock.advance(DT);
      events.update(DT);
    }
  };
  return { ctx, world, events, log, step };
}

/** First wall ms at or after `from` whose slot holds `kind`, at the slot start. */
function slotStartFor(kind: EventKind, from = 1_700_000_000_000): number {
  let s = slotOf(from);
  while (eventForSlot(s) !== kind) s++;
  return s * SLOT;
}

describe('event schedule', () => {
  it('is deterministic: the same slot always gives the same event', () => {
    const base = slotOf(1_765_000_000_000);
    for (let s = base; s < base + 500; s++) {
      expect(eventForSlot(s)).toBe(eventForSlot(s));
      expect(EVENT_KINDS).toContain(eventForSlot(s));
    }
    // Two independent clients at the same instant agree.
    const t = base * SLOT + 12_345;
    const a = rig(t);
    const b = rig(t);
    expect(a.events.active()?.kind).toBe(b.events.active()?.kind);
    expect(a.events.next()).toEqual(b.events.next());
  });

  it('never repeats an event in two consecutive slots (10k slots, two eras)', () => {
    for (const start of [0, slotOf(1_765_000_000_000)]) {
      const counts = [0, 0, 0];
      let prev = eventIndexForSlot(start - 1);
      for (let s = start; s < start + 10_000; s++) {
        const k = eventIndexForSlot(s);
        expect(k).not.toBe(prev);
        counts[k]++;
        prev = k;
      }
      // Fair rotation: every kind gets a real share.
      for (const c of counts) expect(c).toBeGreaterThan(2500);
    }
  });

  it('is live only for the first 90 s of its slot', () => {
    const start = slotOf(1_765_000_000_000) * SLOT;
    const { ctx, events } = rig(start);
    const kind = eventForSlot(slotOf(start));
    expect(events.active()).toEqual({ kind, endsAt: start + LIVE });
    expect(events.isActive(kind)).toBe(true);
    for (const other of EVENT_KINDS) if (other !== kind) expect(events.isActive(other)).toBe(false);
    ctx.clock.wallMs = start + LIVE - 1;
    expect(events.active()?.kind).toBe(kind);
    ctx.clock.wallMs = start + LIVE;
    expect(events.active()).toBeNull();
    expect(events.isActive(kind)).toBe(false);
    ctx.clock.wallMs = start + SLOT - 1;
    expect(events.active()).toBeNull();
    expect(events.next()).toEqual({ kind: eventForSlot(slotOf(start) + 1), startsAt: start + SLOT });
  });

  it('emits event:start and event:end with endsAt on the live window', () => {
    const start = slotStartFor('goldRush');
    const { log, step } = rig(start - 1000);
    step(2);
    expect(log.filter((e) => e.name === 'event:start')).toEqual([{ name: 'event:start', p: { kind: 'goldRush', endsAt: start + LIVE } }]);
    step(LIVE / 1000);
    expect(log.filter((e) => e.name === 'event:end')).toEqual([{ name: 'event:end', p: { kind: 'goldRush' } }]);
  });

  it('trigger(kind) starts that event now for its normal duration', () => {
    const t0 = slotStartFor('goldRush') + LIVE + 10_000; // gap: nothing scheduled
    const { ctx, events, log, step } = rig(t0);
    expect(events.active()).toBeNull();
    events.trigger('crystalRain');
    expect(events.active()).toEqual({ kind: 'crystalRain', endsAt: t0 + LIVE });
    expect(events.isActive('crystalRain')).toBe(true);
    expect(log[0]).toEqual({ name: 'event:start', p: { kind: 'crystalRain', endsAt: t0 + LIVE } });
    step(LIVE / 1000 + 1);
    expect(events.isActive('crystalRain')).toBe(false);
    expect(log.some((e) => e.name === 'event:end')).toBe(true);
    void ctx;
    events.trigger('motherLode' as EventKind); // unknown kinds are ignored
    expect(events.isActive('crystalRain')).toBe(false);
  });
});

describe('Wendy (Worm Migration)', () => {
  function wendyRig(playerRow: number) {
    const r = rig(slotStartFor('goldRush') + LIVE + 5000);
    const player = noopPlayer();
    player.teleport(25, playerRow);
    r.ctx.player = player;
    return r;
  }

  it('maps her head from just off the left edge to just off the right', () => {
    expect(wendyHeadX(0)).toBe(WENDY_X0);
    expect(wendyHeadX(1)).toBe(WENDY_X1);
    for (let s = 0; s < 2000; s++) {
      const o = wendyOffsetForSlot(s);
      expect(o).toBeGreaterThanOrEqual(5);
      expect(o).toBeLessThanOrEqual(15);
    }
  });

  it('tunnels 5–15 rows below you, clears only diggable cells of her two rows, left to right', () => {
    const { ctx, world, events, log, step } = wendyRig(40);
    events.trigger('wormMigration');
    const start = log.find((e) => e.name === 'wendy:start')!.p as GameEvents['wendy:start'];
    expect(start.durationS).toBe(BALANCE.events.wendyDurationS);
    expect(start.y - 40).toBeGreaterThanOrEqual(5);
    expect(start.y - 40).toBeLessThanOrEqual(15);
    const w = events.wendy()!;
    expect(w.y).toBe(start.y);
    expect(w.t).toBe(0);

    // Her head reaches your area only part-way across.
    step(BALANCE.events.wendyDurationS * 0.3);
    expect(world.breaks.length).toBe(0);
    step(BALANCE.events.wendyDurationS * 0.8);
    expect(events.wendy()).toBeNull();

    const breaks = world.breaks;
    expect(breaks.length).toBe(18); // 9 columns x 2 rows of solid rock
    for (const b of breaks) {
      expect(b.cause).toBe('wendy');
      expect(b.x).toBeGreaterThanOrEqual(DIG_MIN_X);
      expect(b.x).toBeLessThanOrEqual(DIG_MAX_X);
      expect([start.y, start.y + 1]).toContain(b.y);
    }
    // Left to right.
    for (let i = 1; i < breaks.length; i++) expect(breaks[i].x).toBeGreaterThanOrEqual(breaks[i - 1].x);
    const end = log.find((e) => e.name === 'wendy:end')!.p as GameEvents['wendy:end'];
    expect(end).toEqual({ y: start.y, cleared: 18 });

    // Rare castings on the tunnel floor, in your lane only.
    const floor = start.y + 1;
    let castings = 0;
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) {
      for (const y of [start.y, floor]) {
        const r = world.takePickup(x, y);
        if (r < 0) continue;
        expect(r).toBe(2);
        expect(y).toBe(floor);
        expect(x).toBeGreaterThanOrEqual(PLAYER_X0);
        expect(x).toBeLessThanOrEqual(PLAYER_X1);
        castings++;
      }
    }
    expect(castings).toBe(3);
    void ctx;
  });

  it('skips cells the world refuses (finds, bedrock) and leaves no casting in solid rock', () => {
    const { ctx, world, events, log, step } = wendyRig(10);
    events.trigger('wormMigration');
    const y = (log.find((e) => e.name === 'wendy:start')!.p as GameEvents['wendy:start']).y;
    // Make x = 23 bedrock in both her rows: breakCell refuses it.
    const base = world.gen;
    world.gen = (x, yy, out) => {
      base(x, yy, out);
      if (x === 23 && (yy === y || yy === y + 1)) out.special = 13;
    };
    step(BALANCE.events.wendyDurationS + 0.5);
    expect(world.breaks.some((b) => b.x === 23)).toBe(false);
    expect(world.breaks.length).toBe(16);
    expect(world.takePickup(23, y + 1)).toBe(-1);
    expect(world.takePickup(25, y + 1)).toBe(2);
    void ctx;
  });

  it('runs on a scheduled Worm Migration once, and keeps clear of Buried Rooms', () => {
    const start = slotStartFor('wormMigration');
    const r = rig(start - 500);
    const player = noopPlayer();
    player.teleport(25, 30);
    r.ctx.player = player;
    // A room right where the slot hash would put her: she must shift to a free pair of rows.
    const slot = slotOf(start);
    const planned = 30 + wendyOffsetForSlot(slot);
    const room: RoomPlacement = { roomId: 0, x0: 22, y0: planned - 1, w: 7, h: 5 };
    (r.world as unknown as { rooms(): RoomPlacement[] }).rooms = () => [room];
    r.step(1);
    const starts = r.log.filter((e) => e.name === 'wendy:start');
    expect(starts.length).toBe(1);
    const y = (starts[0].p as GameEvents['wendy:start']).y;
    expect(y + 1 < room.y0 || y > room.y0 + room.h - 1).toBe(true);
    r.step(30);
    expect(r.log.filter((e) => e.name === 'wendy:start').length).toBe(1);
    expect(r.log.filter((e) => e.name === 'wendy:end').length).toBe(1);
  });

  // QA R3-05: this used to start her pass at once from the return point, off screen. Now the pass
  // waits until the miner is back underground and settled, and is placed below him then.
  it('at the surface her pass waits; it starts below the miner once he is underground and settled', () => {
    const { ctx, events, log, step } = wendyRig(-1);
    ctx.state.player.returnY = 120;
    events.trigger('wormMigration');
    step(2);
    expect(log.filter((e) => e.name === 'event:start').length).toBe(1);
    expect(log.some((e) => e.name === 'wendy:start')).toBe(false);
    ctx.player.teleport(25, 60);
    step(0.1);
    const y = (log.find((e) => e.name === 'wendy:start')!.p as GameEvents['wendy:start']).y;
    expect(y).toBeGreaterThanOrEqual(65);
    expect(y).toBeLessThanOrEqual(75);
  });

  it('waits while the miner is too shallow for the camera to reach her (FTUE floor at row 25)', () => {
    const { ctx, events, log, step } = wendyRig(2);
    events.trigger('wormMigration');
    step(1);
    expect(log.some((e) => e.name === 'wendy:start')).toBe(false);
    ctx.player.teleport(25, 6);
    step(0.1);
    const y = (log.find((e) => e.name === 'wendy:start')!.p as GameEvents['wendy:start']).y;
    expect(y).toBe(BALANCE.events.wendyMinRow);
    expect(y - 6).toBeLessThanOrEqual(BALANCE.events.wendyPanMaxRows);
  });

  // Review of QA R3-05: underground and settled is not enough while play is stopped. trigger() runs
  // between steps, so each gate is checked on its own: a full panel, an ad, the rebirth cinematic,
  // a paused sim, a gameplay block, the lift.
  it('underground, her pass still waits behind a full panel, an ad, a cinematic, a pause or the lift', () => {
    type Gate = 'panel' | 'ad' | 'cinematic' | 'paused' | 'blocked' | 'lift';
    for (const gate of ['panel', 'ad', 'cinematic', 'paused', 'blocked', 'lift'] as Gate[]) {
      const { ctx, events, log, step } = wendyRig(40);
      let on = true;
      ctx.ui.isFullPanelOpen = () => gate === 'panel' && on;
      Object.defineProperty(ctx.ads, 'busy', { get: () => gate === 'ad' && on, configurable: true });
      Object.defineProperty(ctx.characters, 'cinematic', { get: () => gate === 'cinematic' && on, configurable: true });
      Object.defineProperty(ctx.gameplay, 'active', { get: () => !(gate === 'blocked' && on), configurable: true });
      const lift = ctx.player.lift as { state: string };
      const pl = ctx.player as unknown as { mode: string };
      if (gate === 'paused') ctx.flags.paused = true;
      if (gate === 'lift') {
        lift.state = 'down';
        pl.mode = 'lift';
      }
      events.trigger('wormMigration');
      step(1);
      expect(log.some((e) => e.name === 'event:start'), gate).toBe(true);
      expect(log.some((e) => e.name === 'wendy:start'), gate).toBe(false);
      on = false;
      ctx.flags.paused = false;
      lift.state = 'none';
      pl.mode = 'idle';
      step(DT);
      const starts = log.filter((e) => e.name === 'wendy:start');
      expect(starts.length, gate).toBe(1);
      const y = (starts[0].p as GameEvents['wendy:start']).y;
      expect(y - 40, gate).toBeGreaterThanOrEqual(5);
      expect(y - 40, gate).toBeLessThanOrEqual(15);
    }
  });

  it('cancels a pass on world reset (rebirth)', () => {
    const { ctx, events, log, step } = wendyRig(20);
    events.trigger('wormMigration');
    step(1);
    ctx.world.reset(2);
    expect(events.wendy()).toBeNull();
    expect(log.filter((e) => e.name === 'wendy:end').length).toBe(1);
  });
});

/**
 * QA R3-05: Wendy passed off screen when her slot started during a ride or a hub visit, while the
 * banner and the Inspector still announced her. The whole chain on one ctx: events, the real
 * Inspector and the real UI (fake DOM). The event itself stays on the slot clock.
 */
describe('Wendy only passes where you can see her (QA R3-05)', () => {
  type Mutable = { x: number; y: number; atSurface: boolean; mode: string; lift: { state: string } };

  function flow(from: number) {
    const h = harness();
    const ctx = h.ctx;
    const clock = ctx.clock as TestClock;
    clock.wallMs = from;
    const player = noopPlayer();
    ctx.player = player;
    const events = createEvents(ctx);
    ctx.events = events;
    const insp = createInspector(ctx, { seed: 3 });
    ctx.inspector = insp;
    const log: string[] = [];
    let wendyY = -1;
    for (const n of ['event:start', 'event:end', 'wendy:start', 'wendy:end'] as const) ctx.bus.on(n, () => log.push(n));
    ctx.bus.on('wendy:start', (p) => (wendyY = p.y));
    const lines: string[] = [];
    ctx.bus.on('inspector:say', (p) => lines.push(p.key));
    const banners: string[] = [];
    const bannerEl = byClass(h.root, 'dh-banner__main');
    let lastBanner = '';
    // Game loop: sim steps only while gameplay runs (the hub pauses game time; the UTC clock the
    // schedule runs on keeps going), UI every frame.
    const step = (seconds: number, simRuns = true) => {
      for (let i = 0; i < Math.round(seconds * 60); i++) {
        if (simRuns) {
          clock.advance(DT);
          events.update(DT);
          insp.update(DT);
        } else clock.wallMs += DT * 1000;
        h.ui.update(DT);
        const b = bannerEl ? bannerEl.textContent : '';
        if (b !== lastBanner) {
          lastBanner = b;
          if (b) banners.push(b);
        }
      }
    };
    const p = player as unknown as Mutable;
    const at = (x: number, y: number) => player.teleport(x, y);
    const ride = (dir: 'up' | 'down' | 'none') => {
      p.lift.state = dir;
      p.mode = dir === 'none' ? 'idle' : 'lift';
    };
    // A first dig long ago: the Inspector's opener is done and its 20 s gap has run out.
    at(25, 60);
    ctx.bus.emit('block:broken', { x: 25, y: 59, layer: 1, wall: false, special: 0, ore: -1, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig' });
    return { h, ctx, events, log, lines, banners, step, at, ride, p, wendyY: () => wendyY };
  }

  const WENDY_BANNER = 'HERE COMES WENDY';
  const wendyLines = (lines: string[]) => lines.filter((k) => k.startsWith('insp.event.wormMigration.'));

  it('slot starts during a ride up, then the hub, then the ride down: she passes once the ride down settles, below the miner', () => {
    const start = slotStartFor('wormMigration');
    const f = flow(start - 30_000);
    f.step(29.5); // the Inspector's gap runs out before the slot
    // Riding up from 80 m when the slot starts.
    f.at(25, 80);
    f.ride('up');
    f.step(2);
    expect(f.log).toContain('event:start');
    expect(f.log).not.toContain('wendy:start');
    // Arrive and shop: the hub is a full panel and the sim is paused behind it.
    f.at(25, -1);
    f.ride('none');
    f.h.ui.openPanel('hub');
    f.step(0.5); // a sim step with the hub up
    f.step(15, false);
    expect(f.log).not.toContain('wendy:start');
    f.h.ui.closePanel('hub');
    // Ride back down to 80 m.
    f.at(25, 40);
    f.ride('down');
    f.step(3);
    expect(f.log).not.toContain('wendy:start');
    expect(f.banners).not.toContain(WENDY_BANNER);
    // Settled at the bottom: her pass starts now, 5..15 rows below him, with the banner.
    f.at(25, 80);
    f.ride('none');
    f.step(0.05);
    expect(f.log.filter((n) => n === 'wendy:start').length).toBe(1);
    expect(f.wendyY() - 80).toBeGreaterThanOrEqual(5);
    expect(f.wendyY() - 80).toBeLessThanOrEqual(15);
    expect(f.banners).toContain(WENDY_BANNER);
    f.step(BALANCE.events.wendyDurationS + 1);
    expect(f.log.filter((n) => n === 'wendy:end').length).toBe(1);
    expect(wendyLines(f.lines).length).toBe(1);
    // Once per slot: the rest of the window brings no second pass.
    f.step(60);
    expect(f.log.filter((n) => n === 'wendy:start').length).toBe(1);
  });

  it('slot starts while the miner digs underground: she passes at once, as before', () => {
    const start = slotStartFor('wormMigration');
    const f = flow(start - 30_000);
    f.step(29.5);
    f.at(25, 50);
    f.step(1);
    const i = f.log.indexOf('event:start');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(f.log[i + 1]).toBe('wendy:start'); // the same step
    expect(f.banners.filter((b) => b === WENDY_BANNER).length).toBe(1);
    f.step(BALANCE.events.wendyDurationS + 1);
    expect(wendyLines(f.lines).length).toBe(1);
  });

  it('the window ends while the player stays in the hub: no pass, no banner, no Wendy line', () => {
    const start = slotStartFor('wormMigration');
    const f = flow(start - 30_000);
    f.step(29.5);
    f.at(25, -1);
    f.h.ui.openPanel('hub');
    f.step(2); // the slot starts while shopping
    expect(f.log).toContain('event:start');
    f.step(LIVE / 1000, false); // the whole window behind the hub (sim paused)
    f.step(1); // a step with the hub still up
    f.h.ui.closePanel('hub');
    f.at(25, 40);
    f.ride('down');
    f.step(3);
    f.at(25, 80);
    f.ride('none');
    f.step(30);
    expect(f.log).toContain('event:end');
    expect(f.log).not.toContain('wendy:start');
    expect(f.log).not.toContain('wendy:end');
    expect(f.banners).not.toContain(WENDY_BANNER);
    expect(wendyLines(f.lines)).toEqual([]);
  });
});
