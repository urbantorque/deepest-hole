/**
 * World: Buried Room loot is taken when the miner enters any open cell of the room (QA R2-02),
 * whichever column they came in by, through the same breakCell path (and so the same events) as
 * digging it by hand, exactly once, across a save and reload too.
 */
import { describe, expect, it } from 'vitest';
import { emptyCell } from '../src/core/contracts';
import type { Ctx } from '../src/core/context';
import type { BrokenCell, GameEvents } from '../src/core/events';
import { SPAWN_X } from '../src/core/field';
import { SPECIAL } from '../src/core/ids';
import { deserializeState, serializeState } from '../src/core/save';
import { createTestCtx } from '../src/core/testing';
import type { TestClock } from '../src/core/time';
import { createEconomy } from '../src/economy/economy';
import { createInput, type InputImpl } from '../src/input/input';
import { createMuseum } from '../src/museum/museum';
import { createPlayer, type PlayerImpl } from '../src/player/controller';
import { ROOM_CELL, getPlacement, type RoomLayout } from '../src/world/placement';
import { collectRoomLoot } from '../src/world/roomLoot';
import { createWorld } from '../src/world/world';

const DT = 1 / 60;

interface Rig {
  ctx: Ctx & { clock: TestClock };
  player: PlayerImpl;
  input: InputImpl;
  broken: BrokenCell[];
  chests: GameEvents['room:chest'][];
  eggs: GameEvents['egg:found'][];
  fossils: GameEvents['fossil:found'][];
  rooms: number[];
  step(n?: number): void;
}

function rig(): Rig {
  const ctx = createTestCtx();
  ctx.world = createWorld(ctx);
  ctx.economy = { ...createEconomy(ctx), digPower: () => 100 };
  createMuseum(ctx);
  const input = createInput(ctx);
  ctx.input = input;
  const player = createPlayer(ctx);
  ctx.player = player;
  const r: Rig = {
    ctx,
    player,
    input,
    broken: [],
    chests: [],
    eggs: [],
    fossils: [],
    rooms: [],
    step(n = 1) {
      for (let i = 0; i < n; i++) {
        ctx.clock.advance(DT);
        ctx.input.update();
        ctx.player.update(DT);
      }
    },
  };
  ctx.bus.on('block:broken', (p) => r.broken.push({ ...p }));
  ctx.bus.on('room:chest', (p) => r.chests.push({ ...p }));
  ctx.bus.on('egg:found', (p) => r.eggs.push({ ...p }));
  ctx.bus.on('fossil:found', (p) => r.fossils.push({ ...p }));
  ctx.bus.on('room:discovered', (p) => r.rooms.push(p.roomId));
  return r;
}

function layout(r: Rig, key: string): RoomLayout {
  const L = getPlacement(r.ctx.world.seed).roomLayouts.find((l) => l.def.key === key);
  if (!L) throw new Error('no room ' + key);
  return L;
}

/** Loot cells of a room layout (chest / egg / fossil). */
function lootCells(L: RoomLayout): { x: number; y: number; code: number }[] {
  const out: { x: number; y: number; code: number }[] = [];
  for (let i = 0; i < L.cells.length; i++) {
    const code = L.cells[i];
    if (code === ROOM_CELL.Chest || code === ROOM_CELL.Egg || code === ROOM_CELL.Fossil) out.push({ x: L.x0 + (i % L.w), y: L.y0 + Math.floor(i / L.w), code });
  }
  return out;
}

/** Hold dig from (x, top) until the miner stands at row `row` or deeper. */
function digDownTo(r: Rig, x: number, top: number, row: number): void {
  r.player.teleport(x, top);
  r.input.setVirtual('dig', true);
  for (let n = 0; n < 60 * 120 && !(r.player.y >= row && r.player.mode !== 'fall'); n++) r.step(1);
  r.input.setVirtual('dig', false);
  r.step(1);
  expect(r.player.y).toBeGreaterThanOrEqual(row);
}

describe('collectRoomLoot (src/world/roomLoot.ts)', () => {
  it('takes every loot cell of the room the miner stands in, by any open cell, once', () => {
    const r = rig();
    const camp = layout(r, 'minersCamp');
    const scratch = emptyCell();
    const w = r.ctx.world;
    // Outside every room, or inside the rock of the shell: nothing.
    expect(collectRoomLoot(w, SPAWN_X - 1, camp.y0 - 3, scratch)).toBe(0);
    expect(collectRoomLoot(w, camp.x0, camp.y0 + 2, scratch)).toBe(0); // solid shell cell
    // A side wall dug through (template column 0, three columns from the chest) counts as inside.
    expect(w.breakCell(camp.x0, camp.y0 + 2, 'dig')).toBe(true);
    expect(r.rooms).toEqual([camp.roomId]);
    expect(collectRoomLoot(w, camp.x0, camp.y0 + 2, scratch)).toBe(1);
    const [chest] = lootCells(camp);
    expect(chest.x).toBe(SPAWN_X);
    expect(w.isSolid(chest.x, chest.y)).toBe(false); // the chest visibly goes
    expect(r.broken.filter((b) => b.special === SPECIAL.Chest)).toEqual([expect.objectContaining({ x: chest.x, y: chest.y, roomId: camp.roomId, cause: 'dig' })]);
    expect(r.chests.length).toBe(1);
    expect(r.chests[0].coins).toBeGreaterThan(0);
    // Again, from an interior cell: nothing left.
    expect(collectRoomLoot(w, camp.x0 + 1, camp.y0 + 1, scratch)).toBe(0);
    expect(r.chests.length).toBe(1);
  });
});

describe('the miner takes room loot from any column (QA R2-02)', () => {
  it('one column over, falling through the Miner\x27s Camp pays its chest', () => {
    const r = rig();
    const camp = layout(r, 'minersCamp');
    const coins0 = r.ctx.state.coins;
    digDownTo(r, SPAWN_X - 1, camp.y0 - 3, camp.y0 + camp.h - 1);
    expect(r.rooms).toContain(camp.roomId);
    expect(r.chests.length).toBe(1);
    expect(r.chests[0].roomId).toBe(camp.roomId);
    expect(r.ctx.state.coins - coins0).toBeGreaterThanOrEqual(r.chests[0].coins);
    for (const l of lootCells(camp)) expect(r.ctx.world.isSolid(l.x, l.y)).toBe(false);
  });

  for (const dx of [1, 2, -2]) {
    it(`x = ${SPAWN_X + dx}: the Dino Nest\x27s Fossil Egg and fossil piece are taken`, () => {
      const r = rig();
      const nest = layout(r, 'dinoNest');
      const eggs0 = r.ctx.state.eggs.length;
      digDownTo(r, SPAWN_X + dx, nest.y0 - 3, nest.y0 + 1);
      expect(r.eggs.length).toBe(1);
      expect(r.ctx.state.eggs.length).toBe(eggs0 + 1);
      expect(r.fossils).toEqual([expect.objectContaining({ set: nest.fossilSet, piece: nest.fossilPiece, duplicate: false })]);
      expect(r.ctx.state.fossils[nest.fossilSet][nest.fossilPiece]).toBe(true);
      for (const l of lootCells(nest)) expect(r.ctx.world.isSolid(l.x, l.y)).toBe(false);
    });
  }

  it('never pays twice: not on re-entry, not after a save and reload', () => {
    const r = rig();
    const camp = layout(r, 'minersCamp');
    digDownTo(r, SPAWN_X + 1, camp.y0 - 3, camp.y0 + camp.h - 1);
    expect(r.chests.length).toBe(1);
    // Back into the room in the same session.
    r.player.teleport(SPAWN_X + 2, camp.y0 + 2);
    r.step(5);
    expect(r.chests.length).toBe(1);
    // Save, reload (a new state object), walk the room again.
    const loaded = deserializeState(serializeState(r.ctx.state), r.ctx.clock.now());
    expect(loaded).not.toBeNull();
    r.ctx.state = loaded!;
    r.ctx.world.reset(loaded!.fieldNumber);
    r.step(1);
    r.player.teleport(SPAWN_X - 1, camp.y0 + 2);
    r.step(5);
    expect(collectRoomLoot(r.ctx.world, SPAWN_X, camp.y0 + 1, emptyCell())).toBe(0);
    expect(r.chests.length).toBe(1);
    const [chest] = lootCells(camp);
    expect(r.ctx.world.isSolid(chest.x, chest.y)).toBe(false);
  });
});
