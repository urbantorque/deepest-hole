import { describe, expect, it } from 'vitest';
import { emptyCell, type CellInfo } from '../src/core/contracts';
import type { BrokenCell } from '../src/core/events';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS, PLAYER_LANE, RIVAL_LANES, SPAWN_X, fieldSeed } from '../src/core/field';
import { RARITY, SPECIAL } from '../src/core/ids';
import { createInitialState, ROOM_IDS } from '../src/core/state';
import { createTestCtx, noopRivals } from '../src/core/testing';
import { BALANCE } from '../src/config/balance';
import { SEAM, generateCell, isSeamRow } from '../src/world/generation';
import { getPlacement } from '../src/world/placement';
import { createWorld } from '../src/world/world';

function setup() {
  const ctx = createTestCtx();
  const world = createWorld(ctx);
  ctx.world = world;
  const broken: BrokenCell[] = [];
  ctx.bus.on('block:broken', (p) => broken.push({ ...p }));
  const rooms: { roomId: number; x: number; y: number }[] = [];
  ctx.bus.on('room:discovered', (p) => rooms.push({ ...p }));
  return { ctx, world, broken, rooms };
}

/** First cell in the diggable area matching `pred` (scanning rows from y0). */
function findCell(seed: number, y0: number, pred: (c: CellInfo) => boolean): { x: number; y: number } {
  const c = emptyCell();
  for (let y = y0; y < y0 + 2000; y++)
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) if (pred(generateCell(seed, x, y, c))) return { x, y };
  throw new Error('no cell');
}

describe('A WorldApi: breakCell', () => {
  it('clamps to the diggable area: never breaks rival lanes, edges, sky, air or the cavern', () => {
    const { ctx, world, broken } = setup();
    expect(world.breakCell(DIG_MIN_X - 1, 5, 'blast')).toBe(false); // rival lane
    expect(world.breakCell(DIG_MAX_X + 1, 5, 'blast')).toBe(false); // rival lane
    expect(world.breakCell(0, 5, 'dig')).toBe(false); // edge
    expect(world.breakCell(FIELD_COLS - 1, 5, 'dig')).toBe(false);
    expect(world.breakCell(-3, 5, 'dig')).toBe(false);
    expect(world.breakCell(SPAWN_X, -1, 'dig')).toBe(false); // surface
    expect(world.breakCell(SPAWN_X, BALANCE.gerald.cavernTopRow + 1, 'dig')).toBe(false); // cavern air
    expect(broken.length).toBe(0);
    expect(ctx.state.stats.blocksBroken).toBe(0);
    expect(world.isSolid(DIG_MIN_X - 1, 5)).toBe(true);
  });

  it('breaks a diggable cell once, marks state.dug, counts it, emits the pre-break snapshot', () => {
    const { ctx, world, broken } = setup();
    const before = world.getCell(SPAWN_X, BALANCE.ftue.commonOreRow, emptyCell());
    expect(before.solid).toBe(true);
    expect(world.breakCell(SPAWN_X, BALANCE.ftue.commonOreRow, 'dig')).toBe(true);
    expect(broken.length).toBe(1);
    const b = broken[0];
    expect(b).toEqual({
      x: SPAWN_X, y: BALANCE.ftue.commonOreRow, layer: before.layer, wall: before.wall, special: before.special,
      ore: RARITY.Common, crystalColor: -1, faultId: -1, findId: -1, fossilSet: -1, fossilPiece: -1, roomId: -1, cause: 'dig',
    });
    expect(ctx.state.dug.get(SPAWN_X, BALANCE.ftue.commonOreRow)).toBe(true);
    expect(ctx.state.stats.blocksBroken).toBe(1);
    expect(world.isSolid(SPAWN_X, BALANCE.ftue.commonOreRow)).toBe(false);
    const after = world.getCell(SPAWN_X, BALANCE.ftue.commonOreRow, emptyCell());
    expect(after.solid).toBe(false);
    expect(after.ore).toBe(-1);
    expect(after.hp).toBe(0);
    expect(world.hpAt(SPAWN_X, BALANCE.ftue.commonOreRow)).toBe(0);
    // second break: nothing
    expect(world.breakCell(SPAWN_X, BALANCE.ftue.commonOreRow, 'dig')).toBe(false);
    expect(broken.length).toBe(1);
  });

  it('snapshot carries find / worm / cause; debug breaks are not counted', () => {
    const { ctx, world, broken } = setup();
    world.breakCell(SPAWN_X, BALANCE.ftue.duckRow, 'chain');
    world.breakCell(SPAWN_X, BALANCE.ftue.wormRow, 'debug');
    expect(broken[0].special).toBe(SPECIAL.Find);
    expect(broken[0].findId).toBe(0);
    expect(broken[0].cause).toBe('chain');
    expect(broken[1].special).toBe(SPECIAL.Worm);
    expect(broken[1].cause).toBe('debug');
    expect(ctx.state.stats.blocksBroken).toBe(1);
  });

  it('pooled payloads survive a listener that breaks another cell synchronously', () => {
    const ctx = createTestCtx();
    const world = createWorld(ctx);
    const seen: string[] = [];
    let nested = false;
    ctx.bus.on('block:broken', (p) => {
      if (!nested) {
        nested = true;
        world.breakCell(p.x + 1, p.y, 'chain');
      }
    });
    ctx.bus.on('block:broken', (p) => seen.push(`${p.x},${p.y},${p.cause}`));
    world.breakCell(24, 10, 'dig');
    expect(seen).toEqual(['25,10,chain', '24,10,dig']);
  });

  it('Wendy never clears finds, fossils, eggs or room cells; other causes can', () => {
    const { world } = setup();
    expect(world.breakCell(SPAWN_X, BALANCE.ftue.duckRow, 'wendy')).toBe(false);
    const room = world.rooms()[0];
    expect(world.breakCell(room.x0, room.y0, 'wendy')).toBe(false);
    const egg = world.fossilEggCells()[0];
    expect(world.breakCell(egg.x, egg.y, 'wendy')).toBe(false);
    expect(world.breakCell(SPAWN_X, BALANCE.ftue.commonOreRow, 'wendy')).toBe(true);
    expect(world.breakCell(egg.x, egg.y, 'blast')).toBe(true);
  });
});

describe('A WorldApi: rooms', () => {
  it("room:discovered fires once, on the first room cell broken, only while !state.rooms[id]", () => {
    const { ctx, world, rooms } = setup();
    const camp = world.rooms().find((r) => r.roomId === ROOM_IDS.indexOf('minersCamp'));
    expect(camp).toBeDefined();
    if (!camp) return;
    // debug/wendy never discover
    expect(world.breakCell(camp.x0, camp.y0 + 1, 'debug')).toBe(true);
    expect(rooms.length).toBe(0);
    expect(world.breakCell(camp.x0 + 1, camp.y0, 'dig')).toBe(true);
    expect(rooms).toEqual([{ roomId: camp.roomId, x: camp.x0 + 1, y: camp.y0 }]);
    // The listener (Lane F) has not set state.rooms yet: still only once.
    expect(world.breakCell(camp.x0 + 2, camp.y0, 'dig')).toBe(true);
    expect(world.breakCell(camp.x0 + 3, camp.y0, 'blast')).toBe(true);
    expect(rooms.length).toBe(1);
    // A replaced state whose rooms[] says "discovered" never re-fires.
    ctx.state = createInitialState(ctx.clock.now());
    ctx.state.rooms[camp.roomId] = true;
    expect(world.breakCell(camp.x0 + 4, camp.y0, 'dig')).toBe(true);
    expect(rooms.length).toBe(1);
    // A replaced state where it is undiscovered fires again (new save / new field).
    ctx.state = createInitialState(ctx.clock.now());
    expect(world.breakCell(camp.x0 + 5, camp.y0, 'dig')).toBe(true);
    expect(rooms.length).toBe(2);
  });

  it('holding Space straight down the spawn column digs every room loot cell (QA R1-03)', () => {
    const { world, broken, rooms } = setup();
    const placed = getPlacement(fieldSeed(1)).roomLayouts;
    for (const r of placed) {
      // Roadmap Phase 3: the Crystal Temple's only loot is its sealed chest, a puzzle reward
      // (tests/p3-p-rooms.test.ts); the shaft still passes straight through it.
      if (r.chimes.length > 0) {
        for (let y = r.y0 - 1; y < r.y0 + r.h; y++) if (world.isSolid(SPAWN_X, y)) expect(world.breakCell(SPAWN_X, y, 'dig')).toBe(true);
        expect(world.isSolid(SPAWN_X, r.y0 + r.h - 1)).toBe(false);
        continue;
      }
      // Dig down x = SPAWN_X through the whole footprint the way the player does: break the cell
      // below while standing, fall through open cells.
      for (let y = r.y0 - 1; y < r.y0 + r.h; y++) if (world.isSolid(SPAWN_X, y)) expect(world.breakCell(SPAWN_X, y, 'dig')).toBe(true);
      const mine = broken.filter((b) => b.roomId === r.roomId);
      const wants: number[] = [];
      for (const row of r.def.template) {
        if (row.includes('C')) wants.push(SPECIAL.Chest);
        if (row.includes('E')) wants.push(SPECIAL.FossilEgg);
        if (row.includes('F') && r.def.fossil) wants.push(SPECIAL.FossilPiece);
      }
      expect(wants.length, `${r.def.key} has loot`).toBeGreaterThan(0);
      for (const sp of wants) expect(mine.some((b) => b.special === sp), `${r.def.key} loot ${sp}`).toBe(true);
      expect(rooms.filter((d) => d.roomId === r.roomId).length).toBe(1);
    }
  });

  it('room interiors are air; the chest is solid with HP 1', () => {
    const { world } = setup();
    for (const r of getPlacement(fieldSeed(1)).roomLayouts) {
      const def = r.def;
      for (let ry = 0; ry < r.h; ry++)
        for (let rx = 0; rx < r.w; rx++) {
          const ch = def.template[ry][rx];
          expect(world.isSolid(r.x0 + rx, r.y0 + ry)).toBe(ch !== '.');
          if (ch === 'C') expect(world.hpAt(r.x0 + rx, r.y0 + ry)).toBe(1);
        }
    }
  });
});

describe('A WorldApi: queries', () => {
  it('isSolid agrees with getCell().solid everywhere (incl. dug cells, rooms, cavern, edges)', () => {
    const { world } = setup();
    for (let y = 0; y < 60; y += 3) for (let x = DIG_MIN_X; x <= DIG_MAX_X; x += 2) world.breakCell(x, y, 'dig');
    const c = emptyCell();
    const rows = [-2, -1, 0, 1, 5, 39, 40, 42, 44, 45, 120, 122, 250, 252, 999, 1000, 1005, 1013, 1014];
    for (let y = 0; y < 60; y++) rows.push(y);
    for (const y of rows)
      for (let x = -1; x <= FIELD_COLS; x++) {
        const gs = world.getCell(x, y, c).solid;
        if (x < 0 || x >= FIELD_COLS) expect(gs).toBe(y >= 0);
        expect(world.isSolid(x, y), `${x},${y}`).toBe(gs);
      }
  });

  it('pullOre takes ore out without breaking; never from crystals or outside the area', () => {
    const { ctx, world } = setup();
    const pulled: number[] = [];
    ctx.bus.on('ore:pulled', (p) => pulled.push(p.rarity));
    const seed = world.seed;
    const cell = findCell(seed, 30, (c) => c.ore >= 0 && c.special === SPECIAL.None && !c.wall);
    const want = world.getCell(cell.x, cell.y, emptyCell()).ore;
    expect(world.pullOre(cell.x, cell.y, 'magnet')).toBe(want);
    expect(pulled).toEqual([want]);
    expect(world.isSolid(cell.x, cell.y)).toBe(true);
    expect(world.getCell(cell.x, cell.y, emptyCell()).ore).toBe(-1);
    expect(world.pullOre(cell.x, cell.y, 'magnet')).toBe(-1);
    const crystal = findCell(seed, 375, (c) => c.special === SPECIAL.Crystal);
    expect(world.pullOre(crystal.x, crystal.y, 'void')).toBe(-1);
    expect(world.pullOre(DIG_MIN_X - 1, 30, 'void')).toBe(-1);
    expect(pulled.length).toBe(1);
  });

  it('findNearest returns the closest matching solid cell in the diggable area', () => {
    const { world } = setup();
    const out = { x: -1, y: -1 };
    const c = emptyCell();
    for (const [x, y, r, f] of [
      [SPAWN_X, 0, 8, 'rarePlus'],
      [SPAWN_X, 100, 6, 'ore'],
      [24, 400, 10, 'crystal'],
      [26, 300, 15, 'rarePlus'],
    ] as const) {
      const ok = world.findNearest(x, y, r, f, out);
      // brute force
      let best = Infinity;
      for (let yy = Math.max(0, y - r); yy <= y + r; yy++)
        for (let xx = DIG_MIN_X; xx <= DIG_MAX_X; xx++) {
          const d2 = (xx - x) ** 2 + (yy - y) ** 2;
          if (d2 > r * r) continue;
          world.getCell(xx, yy, c);
          if (!c.solid) continue;
          const m = f === 'ore' ? c.ore >= 0 : f === 'crystal' ? c.special === SPECIAL.Crystal
            : c.ore >= 2 || c.special === SPECIAL.Find || c.special === SPECIAL.FossilPiece || c.special === SPECIAL.FossilEgg;
          if (m) best = Math.min(best, d2);
        }
      expect(ok).toBe(best !== Infinity);
      if (ok) expect((out.x - x) ** 2 + (out.y - y) ** 2).toBe(best);
    }
    // Finds count as rare+ (Sniffer, dark glints).
    expect(world.findNearest(SPAWN_X, BALANCE.ftue.duckRow, 0.5, 'rarePlus', out)).toBe(true);
    expect(out).toEqual({ x: SPAWN_X, y: BALANCE.ftue.duckRow });
    expect(world.findNearest(SPAWN_X, 50, -1, 'ore', out)).toBe(false);
  });

  it('faultLineCells returns only diggable cells of the line', () => {
    const { world } = setup();
    const f = findCell(world.seed, 75, (c) => c.special === SPECIAL.Fault);
    const id = world.getCell(f.x, f.y, emptyCell()).faultId;
    const out: number[] = [];
    const n = world.faultLineCells(id, out);
    expect(n).toBeGreaterThanOrEqual(BALANCE.mechanics.fault.minLen);
    for (let i = 0; i < n; i++) {
      const cell = world.getCell(out[2 * i], out[2 * i + 1], emptyCell());
      expect(cell.diggable).toBe(true);
      expect(cell.faultId).toBe(id);
    }
  });

  it('placement lists are exposed and stable', () => {
    const { world } = setup();
    expect(world.finds().length).toBe(40);
    expect(world.fossilCells().length).toBe(20);
    expect(world.fossilEggCells().length).toBeGreaterThan(10);
    expect(world.rooms().length).toBeGreaterThanOrEqual(3);
    expect(world.finds()).toBe(world.finds());
    expect(world.seed).toBe(fieldSeed(1));
    expect(world.fieldNumber).toBe(1);
  });
});

describe('A WorldApi: pickups, reset, fresh state', () => {
  it('addPickup/takePickup store Wendy castings in state.pickups', () => {
    const { ctx, world } = setup();
    world.addPickup(24, 50, RARITY.Rare);
    world.addPickup(24, 50, RARITY.Uncommon); // keeps the better one
    world.addPickup(25, 50, RARITY.Rare);
    world.addPickup(DIG_MIN_X - 1, 50, RARITY.Rare); // rival lane: ignored
    expect(ctx.state.pickups.length).toBe(2);
    expect(world.takePickup(24, 50)).toBe(RARITY.Rare);
    expect(world.takePickup(24, 50)).toBe(-1);
    expect(ctx.state.pickups).toEqual([{ x: 25, y: 50, rarity: RARITY.Rare }]);
  });

  it('reset(new field) clears dug/oreTaken/pickups, switches the seed and emits world:reset', () => {
    const { ctx, world } = setup();
    const resets: number[] = [];
    ctx.bus.on('world:reset', (p) => resets.push(p.fieldNumber));
    world.breakCell(24, 10, 'dig');
    world.addPickup(25, 10, RARITY.Rare);
    const ore = findCell(world.seed, 30, (c) => c.ore >= 0 && c.special === SPECIAL.None);
    world.pullOre(ore.x, ore.y, 'void');
    const finds1 = world.finds();
    world.reset(2);
    expect(resets).toEqual([2]);
    expect(ctx.state.fieldNumber).toBe(2);
    expect(ctx.state.dug.count()).toBe(0);
    expect(ctx.state.oreTaken.count()).toBe(0);
    expect(ctx.state.pickups.length).toBe(0);
    expect(world.seed).toBe(fieldSeed(2));
    expect(world.finds()).not.toEqual(finds1);
    // Same field again = reload: keep the cells.
    world.breakCell(24, 11, 'dig');
    world.reset(2);
    expect(resets).toEqual([2, 2]);
    expect(ctx.state.dug.get(24, 11)).toBe(true);
  });

  it('reset() after a state replacement on the same field keeps the loaded cells', () => {
    const { ctx, world } = setup();
    world.breakCell(24, 9, 'dig');
    const loaded = createInitialState(ctx.clock.now());
    loaded.fieldNumber = 4;
    loaded.dug.set(23, 14, true);
    ctx.state = loaded;
    world.reset(4);
    expect(loaded.dug.get(23, 14)).toBe(true);
    expect(world.isSolid(23, 14)).toBe(false);
    expect(world.seed).toBe(fieldSeed(4));
    // ...and a real rebirth (same state object, next field) clears.
    loaded.fieldNumber = 5;
    world.reset(5);
    expect(loaded.dug.count()).toBe(0);
  });

  it('P2 seams: a rival deeper than a seam has mined out only its half of the wall', () => {
    const { ctx, world } = setup();
    const seed = world.seed;
    const cols = [DIG_MIN_X, DIG_MIN_X + 1, DIG_MAX_X - 1, DIG_MAX_X];
    const plain = (x: number, yy: number) => {
      const cell = world.getCell(x, yy, emptyCell());
      return cell.solid && cell.roomId < 0 && cell.special === SPECIAL.None;
    };
    let y = SEAM.startRow;
    while (!(isSeamRow(seed, y) && cols.every((x) => plain(x, y)))) y++;
    const ore = (x: number) => world.getCell(x, y, emptyCell()).ore;
    for (const x of cols) expect(ore(x)).toBeGreaterThanOrEqual(RARITY.Uncommon);
    const left = RIVAL_LANES.indexOf(PLAYER_LANE - 1);
    const right = RIVAL_LANES.indexOf(PLAYER_LANE + 1);
    ctx.rivals = { ...noopRivals(), depthOf: (i: number) => (i === left ? y + 50 : i === right ? y - 5 : 0) };
    expect(ore(DIG_MIN_X)).toBe(-1); // left crew passed: its half is gone
    expect(ore(DIG_MIN_X + 1)).toBeGreaterThanOrEqual(RARITY.Uncommon); // player's half stays
    expect(ore(DIG_MAX_X - 1)).toBeGreaterThanOrEqual(RARITY.Uncommon);
    expect(ore(DIG_MAX_X)).toBeGreaterThanOrEqual(RARITY.Uncommon); // right crew still above it
    // breaking the mined-out cell gives no ore
    const got: number[] = [];
    ctx.bus.on('block:broken', (p) => got.push(p.ore));
    world.breakCell(DIG_MIN_X, y, 'dig');
    expect(got).toEqual([-1]);
  });

  it('reads ctx.state fresh (state replaced on load)', () => {
    const { ctx, world } = setup();
    const loaded = createInitialState(ctx.clock.now());
    loaded.dug.set(24, 12, true);
    loaded.fieldNumber = 3;
    ctx.state = loaded;
    expect(world.isSolid(24, 12)).toBe(false);
    expect(world.fieldNumber).toBe(3);
    expect(world.seed).toBe(fieldSeed(3));
    expect(world.breakCell(24, 12, 'dig')).toBe(false);
    expect(world.breakCell(24, 13, 'dig')).toBe(true);
    expect(loaded.dug.get(24, 13)).toBe(true);
    expect(loaded.stats.blocksBroken).toBe(1);
  });

  it('isSolid is fast (chunk mesher calls it per cell)', () => {
    const { world } = setup();
    for (let y = 0; y < 100; y++) for (let x = 0; x < FIELD_COLS; x++) world.isSolid(x, y);
    const t0 = performance.now();
    let n = 0;
    for (let y = 0; y < 2000; y++) for (let x = 0; x < FIELD_COLS; x++) if (world.isSolid(x, y)) n++;
    expect(n).toBeGreaterThan(100000);
    expect(performance.now() - t0).toBeLessThan(250);
  });
});
