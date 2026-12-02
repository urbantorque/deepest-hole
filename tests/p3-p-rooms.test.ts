/**
 * Roadmap Phase 3, lane P: the three P2 Buried Rooms are on (SPEC §10.3). Placement inside their
 * bands and layers, no overlap with finds, fossils, eggs, frost geodes, each other or Gerald's
 * cavern; the FTUE spawn column intact; the temple's chimes and sealed chest; and no unbreakable
 * cell on any column a player digs straight down.
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { emptyCell } from '../src/core/contracts';
import { DIG_MAX_X, DIG_MIN_X, PLAYER_X0, PLAYER_X1, SPAWN_X, fieldSeed, layerOfRow } from '../src/core/field';
import { LAYER, SPECIAL } from '../src/core/ids';
import { ROOM_IDS } from '../src/core/state';
import { createTestCtx } from '../src/core/testing';
import { ROOM_DEFS } from '../src/content/rooms';
import { generateCell } from '../src/world/generation';
import { CHIME_NOTES, ROOM_CELL, chimeNotes, getPlacement, inCavern } from '../src/world/placement';
import { collectRoomLoot } from '../src/world/roomLoot';
import { createWorld, isSealedChest } from '../src/world/world';

const c = emptyCell();
const TEMPLE = ROOM_IDS.indexOf('crystalTemple');
const SNACKS = ROOM_IDS.indexOf('snackCupboard');
const POD = ROOM_IDS.indexOf('alienPod');

describe('P2 rooms placed (Roadmap Phase 3)', () => {
  it('all six rooms are placed, the P2 ones in their layers near their SPEC depths', () => {
    for (const f of [1, 2, 7]) {
      const p = getPlacement(fieldSeed(f));
      expect(p.rooms.map((r) => r.roomId).sort()).toEqual([0, 1, 2, 3, 4, 5]);
      const t = p.rooms.find((r) => r.roomId === TEMPLE)!;
      const s = p.rooms.find((r) => r.roomId === SNACKS)!;
      const pod = p.rooms.find((r) => r.roomId === POD)!;
      expect(Math.abs(t.y0 - 450)).toBeLessThanOrEqual(10);
      expect(Math.abs(s.y0 - 850)).toBeLessThanOrEqual(10);
      expect(pod.y0).toBeGreaterThanOrEqual(1050);
      for (const r of [t, s, pod]) {
        const def = ROOM_DEFS[r.roomId];
        for (let y = r.y0; y < r.y0 + r.h; y++) expect(layerOfRow(y), def.key).toBe(def.layer);
      }
      expect(ROOM_DEFS[TEMPLE].layer).toBe(LAYER.Crystal);
      expect(ROOM_DEFS[SNACKS].layer).toBe(LAYER.Magma);
      expect(ROOM_DEFS[POD].layer).toBe(LAYER.Void);
    }
  });

  it('rooms never overlap each other, Gerald’s cavern, the FTUE column or any placed point', () => {
    const p = getPlacement(fieldSeed(1));
    const L = p.roomLayouts;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      for (let y = a.y0; y < a.y0 + a.h; y++) expect(inCavern(y), a.def.key).toBe(false);
      expect(a.y0, a.def.key).toBeGreaterThan(p.ftueLastRow);
      for (let j = i + 1; j < L.length; j++) {
        const b = L[j];
        expect(a.y0 + a.h <= b.y0 || b.y0 + b.h <= a.y0, `${a.def.key} / ${b.def.key}`).toBe(true);
      }
      for (const key of p.points.keys()) {
        const x = key % 64;
        const y = Math.floor(key / 64);
        const inside = x >= a.x0 && x < a.x0 + a.w && y >= a.y0 && y < a.y0 + a.h;
        expect(inside, `${a.def.key} holds a placed point at ${x},${y}`).toBe(false);
      }
    }
    // The cavern rows stay open air across the field.
    const g = BALANCE.gerald;
    for (let y = g.cavernTopRow; y < g.cavernTopRow + g.cavernRows; y++) {
      generateCell(fieldSeed(1), SPAWN_X, y, c);
      expect(c.solid).toBe(false);
    }
  });

  it('the Crystal Temple fills the diggable width; its spawn column and every player-lane column are plain shell or air', () => {
    for (const f of [1, 2, 3]) {
      const p = getPlacement(fieldSeed(f));
      const t = p.roomLayouts.find((r) => r.roomId === TEMPLE)!;
      expect([t.x0, t.x0 + t.w - 1]).toEqual([DIG_MIN_X, DIG_MAX_X]);
      for (let x = PLAYER_X0; x <= PLAYER_X1; x++)
        for (let y = t.y0; y < t.y0 + t.h; y++) {
          const code = t.cells[(y - t.y0) * t.w + (x - t.x0)];
          expect(code === ROOM_CELL.Shell || code === ROOM_CELL.Air, `x ${x} row ${y - t.y0}`).toBe(true);
        }
      // Every other room keeps its loot in the spawn column, as before.
      for (const r of p.roomLayouts) {
        if (r.roomId === TEMPLE) continue;
        for (let i = 0; i < r.cells.length; i++) {
          const code = r.cells[i];
          if (code === ROOM_CELL.Chest || code === ROOM_CELL.Egg || code === ROOM_CELL.Fossil) expect(r.x0 + (i % r.w), r.def.key).toBe(SPAWN_X);
        }
      }
    }
  });

  it('the Alien Pod holds its Fossil Egg over the chest; the Snack Cupboard a chest', () => {
    const p = getPlacement(fieldSeed(1));
    const pod = p.roomLayouts.find((r) => r.roomId === POD)!;
    expect(pod.cells.filter((k) => k === ROOM_CELL.Egg).length).toBe(1);
    expect(pod.cells.filter((k) => k === ROOM_CELL.Chest).length).toBe(1);
    expect(p.eggs.some((e) => e.x === SPAWN_X && e.y >= pod.y0 && e.y < pod.y0 + pod.h)).toBe(true);
    const snack = p.roomLayouts.find((r) => r.roomId === SNACKS)!;
    expect(snack.cells.filter((k) => k === ROOM_CELL.Chest).length).toBe(1);
  });
});

describe('Crystal Temple cells (Roadmap Phase 3)', () => {
  it('four chimes carry the four notes; a sealed chest sits in the wall', () => {
    const seed = fieldSeed(1);
    const t = getPlacement(seed).roomLayouts.find((r) => r.roomId === TEMPLE)!;
    expect(t.chimes.map((ch) => ch.note)).toEqual([0, 1, 2, 3]);
    expect(CHIME_NOTES).toBe(4);
    for (const ch of t.chimes) {
      generateCell(seed, ch.x, ch.y, c);
      expect(c.special).toBe(SPECIAL.Chime);
      expect(c.solid).toBe(true);
      expect(c.crystalColor).toBe(ch.note);
      expect(c.roomId).toBe(TEMPLE);
      expect(c.ore).toBe(-1);
      // Chimes are in the wall columns only (never on a shaft a player digs straight down).
      expect(ch.x <= DIG_MIN_X + 1 || ch.x >= DIG_MAX_X - 1).toBe(true);
    }
    expect(t.sealed).not.toBeNull();
    generateCell(seed, t.sealed!.x, t.sealed!.y, c);
    expect(c.special).toBe(SPECIAL.Chest);
    expect(c.roomId).toBe(TEMPLE);
    expect(isSealedChest(seed, t.sealed!.x, t.sealed!.y, false)).toBe(true);
    expect(isSealedChest(seed, t.sealed!.x, t.sealed!.y, true)).toBe(false);
    expect(isSealedChest(seed, SPAWN_X, t.y0 + 1, false)).toBe(false);
  });

  it('the rising order is never simply left to right or right to left, and it changes between fields', () => {
    const orders = new Set<string>();
    for (let f = 1; f <= 40; f++) {
      const t = getPlacement(fieldSeed(f)).roomLayouts.find((r) => r.roomId === TEMPLE)!;
      const byX = [...t.chimes].sort((a, b) => a.x - b.x || a.y - b.y).map((ch) => ch.note);
      const up = byX.every((n, i) => i === 0 || n > byX[i - 1]);
      const down = byX.every((n, i) => i === 0 || n < byX[i - 1]);
      expect(up || down, `field ${f}: ${byX.join(',')}`).toBe(false);
      orders.add(byX.join(','));
    }
    expect(orders.size).toBeGreaterThan(5);
    // The dealer itself: every permutation it can return is a permutation.
    const xs = [21, 29, 22, 28];
    for (let s = 0; s < 50; s++) expect([...chimeNotes(s * 7919, xs)].sort()).toEqual([0, 1, 2, 3]);
  });

  it('chimes never break, the sealed chest only once solved; entering takes nothing', () => {
    const ctx = createTestCtx();
    ctx.world = createWorld(ctx);
    const w = ctx.world;
    const t = getPlacement(w.seed).roomLayouts.find((r) => r.roomId === TEMPLE)!;
    for (const cause of ['dig', 'chain', 'blast', 'pet', 'wendy', 'debug'] as const) {
      for (const ch of t.chimes) expect(w.breakCell(ch.x, ch.y, cause), `${cause} chime`).toBe(false);
      expect(w.breakCell(t.sealed!.x, t.sealed!.y, cause), `${cause} chest`).toBe(false);
    }
    // Into the hall down the spawn column: the room is found, but the chest stays.
    let found = 0;
    ctx.bus.on('room:discovered', () => found++);
    expect(w.breakCell(SPAWN_X, t.y0, 'dig')).toBe(true);
    expect(found).toBe(1);
    expect(collectRoomLoot(w, SPAWN_X, t.y0 + 3, emptyCell())).toBe(0);
    expect(w.isSolid(t.sealed!.x, t.sealed!.y)).toBe(true);
    // The floor under the hall is plain shell: the shaft goes on.
    expect(w.breakCell(SPAWN_X, t.y0 + t.h - 1, 'dig')).toBe(true);
    // Solved: the chest breaks like any chest.
    ctx.state.templeSolved = true;
    expect(w.breakCell(t.sealed!.x, t.sealed!.y, 'dig')).toBe(true);
    for (const ch of t.chimes) expect(w.isSolid(ch.x, ch.y)).toBe(true);
  });
});
