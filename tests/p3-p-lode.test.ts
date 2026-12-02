/**
 * Roadmap Phase 3, lane P: the Mother Lode race (SPEC §9 P2). Schedule (1 slot in 4, never two in a
 * row, only once the player qualifies), the spawn rules (settled underground, a plain wall cell on
 * the nemesis's side 8-20 rows down, never a room or Gerald's cavern), the player's win (pays once
 * per race, happytime only the first time), the nemesis's win (the cell clears, the nemesis gains on
 * the board) and the lode() view the HUD reads.
 */
import { describe, expect, it } from 'vitest';
import type { Ctx } from '../src/core/context';
import type { GameEvents } from '../src/core/events';
import { BALANCE } from '../src/config/balance';
import { DIG_MAX_X, DIG_MIN_X, PLAYER_LANE, RIVAL_LANES, SPAWN_X, layerOfRow } from '../src/core/field';
import { RARITY, SPECIAL } from '../src/core/ids';
import { createTestCtx, noopPlayer } from '../src/core/testing';
import type { TestClock } from '../src/core/time';
import { createEconomy } from '../src/economy/economy';
import { createEvents, type EventsImpl } from '../src/events/events';
import { eventForSlot, eventIndexForSlot, isLodeSlot, slotKind, slotOf } from '../src/events/schedule';
import { createRivals } from '../src/rivals/rivals';
import { emptyCell } from '../src/core/contracts';
import { getPlacement } from '../src/world/placement';
import { createWorld } from '../src/world/world';

const DT = 1 / 60;
const SLOT = 300_000;
const c = emptyCell();

interface Rig {
  ctx: Ctx & { clock: TestClock };
  events: EventsImpl;
  log: { name: string; p: Record<string, unknown> }[];
  step(seconds: number): void;
  /** Move the clock to the start of the next Mother Lode slot (at or after now). */
  toLodeSlot(): number;
}

// Lead (Phase 3): races start from p2.lode.minDepthM (375 m), so the rig digs at 400 m by default.
function rig(row = 400): Rig {
  const ctx = createTestCtx();
  ctx.world = createWorld(ctx);
  ctx.economy = createEconomy(ctx);
  const rivals = createRivals(ctx, { render: false });
  ctx.rivals = rivals;
  rivals.rows();
  const player = noopPlayer();
  player.teleport(SPAWN_X, row);
  ctx.player = player;
  const st = ctx.state;
  st.playTimeS = 3600;
  st.fieldMaxDepth = row + 1;
  st.recordDepth = row + 1;
  const events = createEvents(ctx);
  ctx.events = events;
  const log: Rig['log'] = [];
  for (const n of ['event:start', 'event:end', 'lode:spawned', 'lode:ended', 'happytime', 'cell:changed'] as const) {
    ctx.bus.on(n, (p: GameEvents[typeof n]) => log.push({ name: n, p: { ...(p as object) } }));
  }
  return {
    ctx,
    events,
    log,
    step(seconds: number) {
      const n = Math.round(seconds / DT);
      for (let i = 0; i < n; i++) {
        ctx.clock.advance(DT);
        events.update(DT);
        rivals.update(DT);
      }
    },
    toLodeSlot() {
      let s = slotOf(ctx.clock.now());
      if (ctx.clock.now() > s * SLOT) s++;
      while (!isLodeSlot(s)) s++;
      ctx.clock.wallMs = s * SLOT;
      return s;
    },
  };
}

const names = (r: Rig, n: string) => r.log.filter((e) => e.name === n);

describe('Mother Lode schedule', () => {
  it('1 in p2.lode.evenSlotOneIn even slots only (never two in a row), and the base rotation is untouched', () => {
    let lode = 0;
    const base = slotOf(1_765_000_000_000);
    for (let s = base; s < base + 8000; s++) {
      if (isLodeSlot(s)) {
        lode++;
        expect(s % 2).toBe(0);
        expect(isLodeSlot(s + 1)).toBe(false);
        expect(slotKind(s, true)).toBe('motherLode');
        expect(slotKind(s, false)).toBe(eventForSlot(s));
      } else expect(slotKind(s, true)).toBe(eventForSlot(s));
      // Never the same event twice in a row, with or without Mother Lodes.
      expect(slotKind(s, true)).not.toBe(slotKind(s + 1, true));
      expect(eventIndexForSlot(s)).not.toBe(eventIndexForSlot(s + 1));
    }
    const share = 0.5 / BALANCE.p2.lode.evenSlotOneIn;
    expect(lode / 8000).toBeGreaterThan(share - 0.05);
    expect(lode / 8000).toBeLessThan(share + 0.05);
  });

  it('a player who does not qualify keeps the usual event in those slots', () => {
    const r = rig();
    r.ctx.state.playTimeS = 30;
    const s = r.toLodeSlot();
    r.step(2);
    expect(r.events.active()).toEqual({ kind: eventForSlot(s), endsAt: s * SLOT + 90_000 });
    expect(names(r, 'lode:spawned')).toEqual([]);
    r.ctx.clock.wallMs = (s - 1) * SLOT + 1000;
    expect(r.events.next().kind).toBe(eventForSlot(s));
    r.ctx.state.playTimeS = 3600;
    expect(r.events.next().kind).toBe('motherLode');
  });
});

describe('Mother Lode race', () => {
  it('spawns a geode in the nemesis’s wall 8-20 rows down, live only while the race runs', () => {
    const r = rig(400);
    const s = r.toLodeSlot();
    r.step(0.1);
    const sp = names(r, 'lode:spawned');
    expect(sp.length).toBe(1);
    const g = r.ctx.world.lodeCell()!;
    expect(g).not.toBeNull();
    const nem = r.ctx.state.rivals.nemesis;
    const left = RIVAL_LANES[nem] < PLAYER_LANE;
    expect(left ? [DIG_MIN_X, DIG_MIN_X + 1] : [DIG_MAX_X, DIG_MAX_X - 1]).toContain(g.x);
    expect(g.y - 400).toBeGreaterThanOrEqual(8);
    expect(g.y - 400).toBeLessThanOrEqual(20);
    r.ctx.world.getCell(g.x, g.y, c);
    expect(c.special).toBe(SPECIAL.MotherLode);
    expect(c.solid).toBe(true);
    expect(c.roomId).toBe(-1);
    expect(names(r, 'cell:changed')).toEqual([{ name: 'cell:changed', p: { x: g.x, y: g.y } }]);
    const endsAt = sp[0].p.endsAt as number;
    expect(endsAt - r.ctx.clock.now()).toBeGreaterThanOrEqual(r.ctx.balance.p2.lode.minRaceS * 1000 - 200);
    expect(endsAt - r.ctx.clock.now()).toBeLessThanOrEqual(r.ctx.balance.p2.lode.maxRaceS * 1000);
    expect(r.events.active()).toEqual({ kind: 'motherLode', endsAt });
    expect(names(r, 'event:start')).toEqual([{ name: 'event:start', p: { kind: 'motherLode', endsAt } }]);
    const v = r.events.lode()!;
    expect(v).toMatchObject({ x: g.x, y: g.y, endsAt });
    expect(v.nemesisFrac).toBeLessThan(0.05);
    r.step(((endsAt - r.ctx.clock.now()) / 1000) * 0.5);
    expect(r.events.lode()!.nemesisFrac).toBeCloseTo(0.5, 1);
    void s;
  });

  it('the player breaks it first: one Mythic ore of its layer x p2.lode.valueMult in coins, happytime the first time only', () => {
    const r = rig(400);
    const st = r.ctx.state;
    r.toLodeSlot();
    r.step(0.1);
    const g = { ...r.ctx.world.lodeCell()! };
    const layer = layerOfRow(g.y);
    const want = Math.max(1, Math.round(r.ctx.economy.oreValue(RARITY.Mythic, layer, 0, false) * BALANCE.p2.lode.valueMult));
    const coins: GameEvents['coins:changed'][] = [];
    r.ctx.bus.on('coins:changed', (p) => coins.push({ ...p }));
    expect(r.ctx.world.breakCell(g.x, g.y, 'dig')).toBe(true);
    expect(r.ctx.world.lodeCell()).toBeNull();
    expect(names(r, 'lode:ended')).toEqual([{ name: 'lode:ended', p: { byPlayer: true, coins: want, x: g.x, y: g.y } }]);
    expect(coins.filter((p) => p.source === 'lode').map((p) => p.delta)).toEqual([want]);
    expect(st.stats.lodesWon).toBe(1);
    expect(names(r, 'happytime')).toEqual([{ name: 'happytime', p: { reason: 'motherLode' } }]);
    expect(r.events.active()).toBeNull();
    expect(names(r, 'event:end')).toEqual([{ name: 'event:end', p: { kind: 'motherLode' } }]);
    expect(r.events.lode()).toBeNull();
    // One race per slot.
    r.step(5);
    expect(names(r, 'lode:spawned').length).toBe(1);
    // The platform's happytime gate sets the flag; the next win raises nothing.
    st.happy.motherLode = true;
    r.toLodeSlot();
    r.ctx.clock.wallMs += 1;
    r.step(0.6);
    const g2 = r.ctx.world.lodeCell()!;
    expect(g2).not.toBeNull();
    r.ctx.world.breakCell(g2.x, g2.y, 'pet');
    expect(st.stats.lodesWon).toBe(2);
    expect(names(r, 'happytime').length).toBe(1);
  });

  it('the nemesis gets there first: the cell clears and the nemesis gains on the board', () => {
    const r = rig(400);
    r.toLodeSlot();
    r.step(0.1);
    const g = { ...r.ctx.world.lodeCell()! };
    const nem = r.ctx.state.rivals.nemesis;
    const endsAt = names(r, 'lode:spawned')[0].p.endsAt as number;
    r.ctx.clock.wallMs = endsAt - 50;
    const before = r.ctx.state.rivals.depths[nem];
    r.step(0.2);
    expect(names(r, 'lode:ended')).toEqual([{ name: 'lode:ended', p: { byPlayer: false, coins: 0, x: g.x, y: g.y } }]);
    expect(r.ctx.world.lodeCell()).toBeNull();
    r.ctx.world.getCell(g.x, g.y, c);
    expect(c.special).toBe(SPECIAL.None);
    expect(c.solid).toBe(true);
    expect(names(r, 'cell:changed').length).toBe(2);
    expect(r.ctx.state.rivals.depths[nem]).toBeGreaterThanOrEqual(before + r.ctx.balance.p2.lode.nemesisBonusM - 1e-9);
    expect(r.ctx.state.stats.lodesWon).toBe(0);
    expect(r.events.active()).toBeNull();
    expect(names(r, 'happytime')).toEqual([]);
  });

  it('waits for a settled miner underground; never spawns in a room or Gerald’s cavern', () => {
    const r = rig(400);
    const p = r.ctx.player as ReturnType<typeof noopPlayer>;
    p.teleport(SPAWN_X, -1);
    const s = r.toLodeSlot();
    r.step(3);
    expect(names(r, 'lode:spawned')).toEqual([]);
    expect(r.events.active()).toBeNull();
    // Down the shaft within the window: the race starts then.
    p.teleport(SPAWN_X, 120);
    r.step(1);
    expect(names(r, 'lode:spawned').length).toBe(1);
    void s;
    // Just above Gerald's cavern and next to rooms: the geode avoids both.
    const cav = r.ctx.balance.gerald.cavernTopRow;
    const rooms = getPlacement(r.ctx.world.seed).rooms;
    for (const row of [cav - 12, cav - 9, rooms[3].y0 - 10, rooms[4].y0 - 9]) {
      const q = rig(row);
      q.toLodeSlot();
      q.step(1);
      const g = q.ctx.world.lodeCell();
      if (!g) continue;
      expect(g.y < cav - 1 || g.y > cav + q.ctx.balance.gerald.cavernRows, `row ${row}: ${g.y}`).toBe(true);
      for (const rm of rooms) expect(g.x >= rm.x0 && g.x < rm.x0 + rm.w && g.y >= rm.y0 && g.y < rm.y0 + rm.h).toBe(false);
    }
  });

  it('a new field or a reload drops a running race; the debug trigger starts one at once', () => {
    const r = rig(400);
    r.ctx.state.playTimeS = 0;
    r.events.trigger('motherLode');
    expect(names(r, 'lode:spawned').length).toBe(1);
    expect(r.events.isActive('motherLode')).toBe(true);
    r.ctx.world.reset(r.ctx.state.fieldNumber);
    expect(r.ctx.world.lodeCell()).toBeNull();
    expect(r.events.lode()).toBeNull();
    r.step(0.1);
    expect(names(r, 'event:end').length).toBe(1);
    expect(names(r, 'lode:ended')).toEqual([]);
  });
});
