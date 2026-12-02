/**
 * Roadmap Phase 3, lane P: the Crystal Temple puzzle (SPEC §10.3 P2: "break the crystals in
 * rising-note order to open it") and Gerald's Snack Cupboard snacks. src/mechanics/temple.ts on the
 * real world, economy and Museum (chest pay-out), and the real player for the dig itself.
 */
import { describe, expect, it } from 'vitest';
import type { InspectorApi } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import type { BrokenCell, GameEvents } from '../src/core/events';
import { SPAWN_X } from '../src/core/field';
import { LAYER, SPECIAL } from '../src/core/ids';
import { ROOM_IDS } from '../src/core/state';
import { createTestCtx } from '../src/core/testing';
import type { TestClock } from '../src/core/time';
import { createEconomy } from '../src/economy/economy';
import { createInput, type InputImpl } from '../src/input/input';
import { SNACK_ROOM_ID, TEMPLE_ROOM_ID, Temple, solveTemple, templeLayout } from '../src/mechanics/temple';
import { createMuseum } from '../src/museum/museum';
import { createPlayer, type PlayerImpl } from '../src/player/controller';
import { getPlacement, type RoomLayout } from '../src/world/placement';
import { createWorld } from '../src/world/world';

const DT = 1 / 60;

interface Rig {
  ctx: Ctx & { clock: TestClock };
  temple: Temple;
  t: RoomLayout;
  chimes: GameEvents['temple:chime'][];
  solved: GameEvents['temple:solved'][];
  chests: GameEvents['room:chest'][];
  broken: BrokenCell[];
  snacks: GameEvents['snack:found'][];
  toasts: string[];
  said: string[];
  /** Strike the chime of `note` (a fresh strike: the clock moves past the held-dig window first). */
  ring(note: number): void;
}

function rig(): Rig {
  const ctx = createTestCtx();
  ctx.world = createWorld(ctx);
  ctx.economy = { ...createEconomy(ctx), digPower: () => 100 };
  createMuseum(ctx);
  const said: string[] = [];
  const insp: InspectorApi = { update() {}, trigger: (id) => (said.push(id), true), current: () => null, grade: () => ({ grade: 'C', verdictKey: 'grade.C.0' }) };
  ctx.inspector = insp;
  const temple = new Temple(ctx);
  const t = templeLayout(ctx.world.seed)!;
  const r: Rig = {
    ctx,
    temple,
    t,
    chimes: [],
    solved: [],
    chests: [],
    broken: [],
    snacks: [],
    toasts: [],
    said,
    ring(note: number) {
      const ch = t.chimes.find((c) => c.note === note)!;
      ctx.clock.advance(1);
      ctx.bus.emit('block:hit', { x: ch.x, y: ch.y, layer: LAYER.Crystal, progress: 0.01, hp: 150 });
    },
  };
  ctx.bus.on('temple:chime', (p) => r.chimes.push({ ...p }));
  ctx.bus.on('temple:solved', (p) => r.solved.push({ ...p }));
  ctx.bus.on('room:chest', (p) => r.chests.push({ ...p }));
  ctx.bus.on('block:broken', (p) => r.broken.push({ ...p }));
  ctx.bus.on('snack:found', (p) => r.snacks.push({ ...p }));
  ctx.bus.on('toast', (p) => r.toasts.push(p.key));
  return r;
}

describe('Crystal Temple puzzle', () => {
  it('ringing the chimes low to high solves it: the chest opens and a Crystal Egg is given', () => {
    const r = rig();
    const st = r.ctx.state;
    const coins0 = st.coins;
    const eggs0 = st.eggs.length;
    for (let n = 0; n < 4; n++) r.ring(n);
    expect(r.chimes.map((c) => [c.note, c.step, c.ok])).toEqual([[0, 1, true], [1, 2, true], [2, 3, true], [3, 4, true]]);
    expect(r.solved).toEqual([{ roomId: TEMPLE_ROOM_ID, x: r.t.sealed!.x, y: r.t.sealed!.y }]);
    expect(st.templeSolved).toBe(true);
    // The sealed chest broke through the usual path, so the Museum paid it like any chest.
    expect(r.broken.filter((b) => b.special === SPECIAL.Chest)).toEqual([expect.objectContaining({ x: r.t.sealed!.x, y: r.t.sealed!.y, roomId: TEMPLE_ROOM_ID, cause: 'dig' })]);
    expect(r.chests.length).toBe(1);
    expect(r.chests[0].roomId).toBe(TEMPLE_ROOM_ID);
    expect(st.coins).toBeGreaterThan(coins0);
    expect(st.eggs.length).toBe(eggs0 + 1);
    expect(st.eggs[st.eggs.length - 1].kind).toBe('crystal');
    expect(r.ctx.world.isSolid(r.t.sealed!.x, r.t.sealed!.y)).toBe(false);
    expect(r.toasts).toContain('toast.temple.solved');
    expect(r.said).toEqual(['temple.chime', 'temple.solved']);
    // Chimes keep ringing after (no more progress, no second solve).
    r.ring(2);
    expect(r.chimes[r.chimes.length - 1]).toMatchObject({ note: 2, step: 4, ok: true });
    expect(r.solved.length).toBe(1);
  });

  it('a wrong note resets the attempt; a lit chime may ring again harmlessly', () => {
    const r = rig();
    r.ring(0);
    r.ring(0); // lit already: rings, no reset
    r.ring(1);
    r.ring(3); // wrong: resets
    expect(r.chimes.map((c) => [c.note, c.step, c.ok])).toEqual([[0, 1, true], [0, 1, true], [1, 2, true], [3, 0, false]]);
    expect(r.temple.step).toBe(0);
    r.ring(1); // the attempt starts over: not the lowest
    expect(r.chimes[r.chimes.length - 1]).toMatchObject({ note: 1, step: 0, ok: false });
    for (let n = 0; n < 4; n++) r.ring(n);
    expect(r.ctx.state.templeSolved).toBe(true);
    expect(r.solved.length).toBe(1);
  });

  it('a held dig on one chime is one strike', () => {
    const r = rig();
    const ch = r.t.chimes[0];
    const hit = () => r.ctx.bus.emit('block:hit', { x: ch.x, y: ch.y, layer: LAYER.Crystal, progress: 0.2, hp: 150 });
    for (let i = 0; i < 20; i++) {
      hit();
      r.ctx.clock.advance(0.15);
    }
    expect(r.chimes.length).toBe(1);
    r.ctx.clock.advance(1);
    hit();
    expect(r.chimes.length).toBe(2);
  });

  it('the real miner rings a floor chime by digging on it, and it never breaks', () => {
    const r = rig();
    const ctx = r.ctx;
    const input: InputImpl = createInput(ctx);
    ctx.input = input;
    const player: PlayerImpl = createPlayer(ctx);
    ctx.player = player;
    const floor = r.t.chimes.find((c) => c.y === r.t.y0 + r.t.h - 1)!;
    player.teleport(floor.x, floor.y - 1);
    input.setVirtual('dig', true);
    for (let i = 0; i < 60 * 6; i++) {
      ctx.clock.advance(DT);
      input.update();
      player.update(DT);
    }
    input.setVirtual('dig', false);
    expect(ctx.world.isSolid(floor.x, floor.y)).toBe(true);
    expect(player.y).toBe(floor.y - 1);
    expect(r.chimes.length).toBe(1);
    expect(r.chimes[0].note).toBe(floor.note);
    expect(r.broken.some((b) => b.special === SPECIAL.Chime)).toBe(false);
  });

  it('a dig on the sealed chest explains itself (rate-limited) and changes nothing', () => {
    const r = rig();
    const s = r.t.sealed!;
    const hit = () => r.ctx.bus.emit('block:hit', { x: s.x, y: s.y, layer: LAYER.Crystal, progress: 0.1, hp: 50 });
    hit();
    r.ctx.clock.advance(1);
    hit();
    expect(r.toasts.filter((k) => k === 'toast.temple.sealed').length).toBe(1);
    expect(r.said).toEqual(['temple.sealed']);
    r.ctx.clock.advance(r.ctx.balance.p2.temple.sealedHintGapS);
    hit();
    expect(r.toasts.filter((k) => k === 'toast.temple.sealed').length).toBe(2);
    expect(r.ctx.world.isSolid(s.x, s.y)).toBe(true);
    expect(r.chimes.length).toBe(0);
  });

  it('solveTemple (shared with the pacing sim) solves once; a new field closes the temple again', () => {
    const r = rig();
    const st = r.ctx.state;
    expect(solveTemple(r.ctx.world, st, r.ctx.bus)).toBe(true);
    expect(solveTemple(r.ctx.world, st, r.ctx.bus)).toBe(false);
    expect(r.chests.length).toBe(1);
    expect(st.eggs.filter((e) => e.kind === 'crystal').length).toBe(r.ctx.balance.p2.temple.rewardEggs);
    r.ctx.bus.emit('rebirth:done', { rebirths: 1, fieldNumber: 2 });
    expect(st.templeSolved).toBe(false);
  });
});

describe('Gerald’s Snack Cupboard', () => {
  it('its chest holds snacks once per field, and the cupboard is back in the next field', () => {
    const r = rig();
    const ctx = r.ctx;
    const room = getPlacement(ctx.world.seed).roomLayouts.find((l) => l.roomId === SNACK_ROOM_ID)!;
    expect(ROOM_IDS[SNACK_ROOM_ID]).toBe('snackCupboard');
    const chest = room.y0 + 3;
    expect(ctx.world.breakCell(SPAWN_X, chest, 'dig')).toBe(true);
    const n = ctx.balance.p2.snacks.perCupboard;
    expect(n).toBeGreaterThanOrEqual(3);
    expect(r.snacks).toEqual([{ count: n, total: n }]);
    expect(ctx.state.snacks).toBe(n);
    expect(r.toasts).toContain('toast.snacks');
    expect(r.said).toContain('snack.found');
    // Dug: no second helping in this field.
    expect(ctx.world.breakCell(SPAWN_X, chest, 'dig')).toBe(false);
    expect(ctx.state.snacks).toBe(n);
    // Other chests hold no snacks.
    const camp = getPlacement(ctx.world.seed).roomLayouts.find((l) => l.def.key === 'minersCamp')!;
    ctx.world.breakCell(SPAWN_X, camp.y0 + 3, 'dig');
    expect(r.snacks.length).toBe(1);
    // A new field (the rebirth clears snacks, lane G): the cupboard is full again.
    ctx.state.snacks = 0;
    ctx.state.fieldNumber = 2;
    ctx.world.reset(2);
    expect(ctx.world.isSolid(SPAWN_X, chest)).toBe(true);
    expect(ctx.world.breakCell(SPAWN_X, chest, 'dig')).toBe(true);
    expect(ctx.state.snacks).toBe(n);
  });
});
