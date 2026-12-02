import { describe, expect, it } from 'vitest';
import { emptyCell } from '../src/core/contracts';
import { DIG_COLS, DIG_MIN_X, FIELD_COLS, SPAWN_X, fieldSeed, isDiggable, layerOfRow, layerStartRow } from '../src/core/field';
import { LAYER, SPECIAL } from '../src/core/ids';
import { FIND_COUNT, FOSSIL_PIECES, FOSSIL_SET_COUNT, ROOM_IDS } from '../src/core/state';
import { BALANCE } from '../src/config/balance';
import { FINDS } from '../src/content/finds';
import { FOSSIL_SETS } from '../src/content/fossils';
import { ROOM_DEFS } from '../src/content/rooms';
import { generateCell } from '../src/world/generation';
import { computePlacement, getPlacement, inCavern, type WorldPlacement } from '../src/world/placement';

const c = emptyCell();

function inRoom(p: WorldPlacement, x: number, y: number): boolean {
  return p.rooms.some((r) => x >= r.x0 && x < r.x0 + r.w && y >= r.y0 && y < r.y0 + r.h);
}

describe('A world placement: rooms (SPEC §10.3)', () => {
  // Roadmap Phase 3 (lane P): centred for any width, so the 9-wide Crystal Temple sits at DIG_MIN_X.
  it('places every enabled room centred in the diggable area (7-wide: x0 = DIG_MIN_X + 1), y0 = def.depth, with its roomId', () => {
    const p = getPlacement(fieldSeed(1));
    const enabled = ROOM_DEFS.filter((d) => d.enabled);
    expect(p.rooms.length).toBe(enabled.length);
    for (const def of enabled) {
      const r = p.rooms.find((q) => q.roomId === ROOM_IDS.indexOf(def.key as (typeof ROOM_IDS)[number]));
      expect(r, def.key).toBeDefined();
      if (!r) continue;
      expect(r.x0).toBe(DIG_MIN_X + ((DIG_COLS - def.w) >> 1));
      if (def.w === 7) expect(r.x0).toBe(DIG_MIN_X + 1);
      expect(r.y0).toBe(def.depth);
      expect(r.w).toBe(def.w);
      expect(r.h).toBe(def.h);
    }
  });

  it('room cells follow the template legend and carry roomId', () => {
    const seed = fieldSeed(1);
    const p = getPlacement(seed);
    for (const r of p.roomLayouts) {
      const def = r.def;
      for (let ry = 0; ry < r.h; ry++)
        for (let rx = 0; rx < r.w; rx++) {
          generateCell(seed, r.x0 + rx, r.y0 + ry, c);
          expect(c.roomId).toBe(r.roomId);
          const ch = def.template[ry][rx];
          if (ch === '.') expect(c.solid).toBe(false);
          else expect(c.solid).toBe(true);
          if (ch === '#') expect(c.special).toBe(SPECIAL.RoomWall);
          if (ch === 'C') {
            expect(c.special).toBe(SPECIAL.Chest);
            expect(c.hp).toBe(1);
          }
          if (ch === 'E') expect(c.special).toBe(SPECIAL.FossilEgg);
          if (ch === 'F') {
            expect(c.special).toBe(SPECIAL.FossilPiece);
            expect(c.fossilSet).toBe(def.fossil?.set);
            expect(c.fossilPiece).toBe(def.fossil?.piece);
          }
          expect(c.ore).toBe(-1);
        }
    }
  });

  it('room loot (chest, egg, fossil) sits in the spawn column a hold-Space player falls down (QA R1-03)', () => {
    const p = getPlacement(fieldSeed(1));
    for (const def of ROOM_DEFS) {
      const x0 = DIG_MIN_X + 1;
      for (let ry = 0; ry < def.h; ry++)
        for (let rx = 0; rx < def.w; rx++) {
          const ch = def.template[ry][rx];
          if (ch === 'C' || ch === 'E' || ch === 'F') expect(x0 + rx, `${def.key} ${ch} at column ${rx}`).toBe(SPAWN_X);
        }
    }
    // The Dino Nest's fossil piece is the room cell (set 0 piece 0), not a loose point elsewhere.
    const nest = p.roomLayouts.find((r) => r.def.key === 'dinoNest');
    expect(nest).toBeDefined();
    const piece = p.fossils.find((f) => f.set === 0 && f.piece === 0);
    expect(piece && inRoom(p, piece.x, piece.y)).toBe(true);
    expect(piece?.x).toBe(SPAWN_X);
  });

  it('rooms are fixed by spec and identical in every field', () => {
    expect(getPlacement(fieldSeed(2)).rooms).toEqual(getPlacement(fieldSeed(1)).rooms);
  });
});

describe('A world placement: Weird Finds (SPEC §10.1)', () => {
  it('is deterministic for a seed', () => {
    const a = computePlacement(fieldSeed(1));
    const b = computePlacement(fieldSeed(1));
    expect(b.finds).toEqual(a.finds);
    expect(b.fossils).toEqual(a.fossils);
    expect(b.eggs).toEqual(a.eggs);
    expect(b.frost).toEqual(a.frost);
    expect([...b.points]).toEqual([...a.points]);
  });

  it('differs across fields (except the pinned Rubber Duck)', () => {
    const a = getPlacement(fieldSeed(1)).finds;
    const b = getPlacement(fieldSeed(2)).finds;
    expect(b[0]).toEqual(a[0]);
    let diff = 0;
    for (let i = 1; i < a.length; i++) if (a[i].x !== b[i].x || a[i].y !== b[i].y) diff++;
    expect(diff).toBeGreaterThan(a.length / 2);
    const fa = getPlacement(fieldSeed(1)).fossils;
    const fb = getPlacement(fieldSeed(2)).fossils;
    expect(fb).not.toEqual(fa);
  });

  for (const field of [1, 2, 3, 7]) {
    it(`field ${field}: all ${FIND_COUNT} finds are placed and reachable`, () => {
      const seed = fieldSeed(field);
      const p = getPlacement(seed);
      expect(p.finds.length).toBe(Math.min(FINDS.length, FIND_COUNT));
      const seen = new Set<number>();
      for (let i = 0; i < p.finds.length; i++) {
        const f = p.finds[i];
        expect(f.findId).toBe(i);
        const def = FINDS[i];
        expect(isDiggable(f.x, f.y), `find ${i} diggable`).toBe(true);
        expect(f.y).toBeGreaterThanOrEqual(0);
        expect(inCavern(f.y), `find ${i} in cavern`).toBe(false);
        expect(inRoom(p, f.x, f.y), `find ${i} in room`).toBe(false);
        // Within its depth band (metres): the cell spans [y, y+1) m.
        expect(f.y, `find ${i} band`).toBeGreaterThanOrEqual(def.minDepth);
        expect(f.y + 1, `find ${i} band`).toBeLessThanOrEqual(Math.max(def.maxDepth, def.minDepth + 1));
        const k = f.y * 64 + f.x;
        expect(seen.has(k), `find ${i} overlaps`).toBe(false);
        seen.add(k);
        // Not replaced by any other special.
        generateCell(seed, f.x, f.y, c);
        expect(c.solid).toBe(true);
        expect(c.special).toBe(SPECIAL.Find);
        expect(c.findId).toBe(i);
      }
      expect(p.finds[0]).toEqual({ findId: 0, x: SPAWN_X, y: BALANCE.ftue.duckRow });
    });
  }
});

describe('A world placement: fossils, eggs, frost', () => {
  it('every fossil piece is placed once, inside its set layer; set 0 piece 0 sits in the Dino Nest', () => {
    const seed = fieldSeed(1);
    const p = getPlacement(seed);
    expect(p.fossils.length).toBe(FOSSIL_SET_COUNT * FOSSIL_PIECES);
    const keys = new Set(p.fossils.map((f) => f.set * 10 + f.piece));
    expect(keys.size).toBe(FOSSIL_SET_COUNT * FOSSIL_PIECES);
    const nest = p.rooms.find((r) => r.roomId === ROOM_IDS.indexOf('dinoNest'));
    for (const f of p.fossils) {
      expect(isDiggable(f.x, f.y)).toBe(true);
      expect(layerOfRow(f.y), `fossil ${f.set}/${f.piece}`).toBe(FOSSIL_SETS[f.set].layer);
      generateCell(seed, f.x, f.y, c);
      expect(c.special).toBe(SPECIAL.FossilPiece);
      expect(c.fossilSet).toBe(f.set);
      expect(c.fossilPiece).toBe(f.piece);
      const roomHit = inRoom(p, f.x, f.y);
      if (f.set === 0 && f.piece === 0 && nest) {
        expect(f.x >= nest.x0 && f.x < nest.x0 + nest.w && f.y >= nest.y0 && f.y < nest.y0 + nest.h).toBe(true);
      } else expect(roomHit).toBe(false);
    }
  });

  it('fossil eggs: ~1 per 60 m, amber blocks in the diggable area, plus the Dino Nest egg', () => {
    const seed = fieldSeed(1);
    const p = getPlacement(seed);
    const every = BALANCE.pets.fossilEggEveryM;
    const rock = p.eggs.filter((e) => !inRoom(p, e.x, e.y));
    // one per band in the first 1000 m
    for (let k = 0; k * every < 1000; k++) {
      const inBand = rock.filter((e) => e.y >= k * every && e.y < (k + 1) * every);
      expect(inBand.length, `egg band ${k}`).toBe(1);
    }
    expect(p.eggs.some((e) => inRoom(p, e.x, e.y))).toBe(true);
    for (const e of p.eggs) {
      expect(isDiggable(e.x, e.y)).toBe(true);
      expect(inCavern(e.y)).toBe(false);
      expect(e.y).toBeGreaterThanOrEqual(BALANCE.ftue.denseRows);
      expect(generateCell(seed, e.x, e.y, c).special).toBe(SPECIAL.FossilEgg);
    }
  });

  it('frost geodes: one every ~15 m of Magma, inside the diggable area', () => {
    const seed = fieldSeed(1);
    const p = getPlacement(seed);
    const m0 = layerStartRow(LAYER.Magma);
    const m1 = layerStartRow(LAYER.Void);
    const every = BALANCE.mechanics.frost.everyM;
    expect(p.frost.length).toBe(Math.ceil((m1 - m0) / every));
    for (const f of p.frost) {
      expect(isDiggable(f.x, f.y)).toBe(true);
      expect(layerOfRow(f.y)).toBe(LAYER.Magma);
      expect(generateCell(seed, f.x, f.y, c).special).toBe(SPECIAL.Frost);
    }
    // count frost cells by scanning: nothing else generates Frost
    let n = 0;
    for (let y = m0; y < m1; y++) for (let x = 0; x < FIELD_COLS; x++) if (generateCell(seed, x, y, c).special === SPECIAL.Frost) n++;
    expect(n).toBe(p.frost.length);
  });

  it('nothing placed overlaps anything else or sits in the cavern', () => {
    for (const field of [1, 2, 5]) {
      const p = getPlacement(fieldSeed(field));
      const cells: [number, number][] = [
        ...p.finds.map((f) => [f.x, f.y] as [number, number]),
        ...p.fossils.filter((f) => !inRoom(p, f.x, f.y)).map((f) => [f.x, f.y] as [number, number]),
        ...p.eggs.filter((e) => !inRoom(p, e.x, e.y)).map((e) => [e.x, e.y] as [number, number]),
        ...p.frost.map((f) => [f.x, f.y] as [number, number]),
      ];
      const keys = new Set<number>();
      for (const [x, y] of cells) {
        const k = y * 64 + x;
        expect(keys.has(k), `overlap at ${x},${y}`).toBe(false);
        keys.add(k);
        expect(inCavern(y)).toBe(false);
        expect(inRoom(p, x, y)).toBe(false);
      }
      expect(p.points.size).toBe(cells.length);
    }
  });
});
