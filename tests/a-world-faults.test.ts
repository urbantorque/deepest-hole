import { describe, expect, it } from 'vitest';
import { emptyCell } from '../src/core/contracts';
import { FIELD_COLS, fieldSeed, isDiggable, layerStartRow } from '../src/core/field';
import { LAYER, SPECIAL } from '../src/core/ids';
import { BALANCE } from '../src/config/balance';
import { countDiggableFaultLines, faultIdAt, faultLineCellsFor } from '../src/world/faults';
import { generateCell } from '../src/world/generation';
import { computePlacement, getPlacement } from '../src/world/placement';

const c = emptyCell();

function scanLines(seed: number): Map<number, [number, number][]> {
  const lines = new Map<number, [number, number][]>();
  for (let y = 0; y < 400; y++)
    for (let x = 0; x < FIELD_COLS; x++) {
      generateCell(seed, x, y, c);
      if (c.special !== SPECIAL.Fault) {
        expect(c.faultId).toBe(-1);
        continue;
      }
      expect(c.layer).toBe(LAYER.Stone);
      let arr = lines.get(c.faultId);
      if (!arr) lines.set(c.faultId, (arr = []));
      arr.push([x, y]);
    }
  return lines;
}

describe('A world: Stone fault lines (SPEC §3.1)', () => {
  for (const field of [1, 2, 3]) {
    it(`field ${field}: lines are 4–8 cells, straight (horizontal or 45° diagonal), one id per line`, () => {
      const seed = fieldSeed(field);
      const lines = scanLines(seed);
      expect(lines.size).toBeGreaterThan(20);
      const { minLen, maxLen } = BALANCE.mechanics.fault;
      let diagonal = 0;
      let horizontal = 0;
      for (const [id, cells] of lines) {
        expect(cells.length, `line ${id} length`).toBeGreaterThanOrEqual(minLen);
        expect(cells.length, `line ${id} length`).toBeLessThanOrEqual(maxLen);
        cells.sort((a, b) => a[0] - b[0]);
        const dy = cells[1][1] - cells[0][1];
        expect([-1, 0, 1]).toContain(dy);
        for (let i = 1; i < cells.length; i++) {
          expect(cells[i][0] - cells[i - 1][0], `line ${id} contiguous`).toBe(1);
          expect(cells[i][1] - cells[i - 1][1], `line ${id} straight`).toBe(dy);
        }
        if (dy === 0) horizontal++;
        else diagonal++;
      }
      expect(horizontal).toBeGreaterThan(0);
      expect(diagonal).toBeGreaterThan(0);
    });
  }

  it('faultLineCells returns exactly the diggable cells of the line, in order', () => {
    const seed = fieldSeed(1);
    const p = getPlacement(seed);
    const lines = scanLines(seed);
    const out: number[] = [];
    let diggableLines = 0;
    for (const [id, cells] of lines) {
      const n = faultLineCellsFor(p, id, out);
      expect(out.length).toBe(n * 2);
      const want = cells.filter(([x, y]) => isDiggable(x, y));
      expect(n).toBe(want.length);
      for (let i = 0; i < n; i++) expect(isDiggable(out[2 * i], out[2 * i + 1])).toBe(true);
      const got = new Set<number>();
      for (let i = 0; i < n; i++) got.add(out[2 * i + 1] * 64 + out[2 * i]);
      for (const [x, y] of want) expect(got.has(y * 64 + x)).toBe(true);
      if (n > 0) {
        diggableLines++;
        // A line that reaches the player's area gives the whole 4–8 chain.
        expect(n).toBe(cells.length);
      }
    }
    expect(diggableLines).toBe(countDiggableFaultLines(p));
    // Stone: ~0.9 lines per 100 cells in the 9-column area over 100 rows (~8), times
    // BALANCE.path.faultMult (Roadmap Phase 7), minus spacing rejects.
    expect(diggableLines).toBeGreaterThanOrEqual(3);
    expect(diggableLines).toBeLessThanOrEqual(Math.ceil(9 * BALANCE.path.faultMult) + 2);
    expect(faultLineCellsFor(p, 999999, out)).toBe(0);
    expect(faultLineCellsFor(p, -1, out)).toBe(0);
    expect(out.length).toBe(0);
  });

  it('lines never touch each other, rooms or placed finds/fossils/eggs', () => {
    const seed = fieldSeed(1);
    const p = getPlacement(seed);
    const s0 = layerStartRow(LAYER.Stone);
    const s1 = layerStartRow(LAYER.Basalt);
    for (let y = s0; y < s1; y++)
      for (let x = 0; x < FIELD_COLS; x++) {
        const id = faultIdAt(p, x, y);
        if (id < 0) continue;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const o = faultIdAt(p, x + dx, y + dy);
            if (o >= 0) expect(o).toBe(id);
          }
        expect(p.points.has(y * 64 + x)).toBe(false);
        generateCell(seed, x, y, c);
        expect(c.roomId).toBe(-1);
      }
  });

  it('is deterministic regardless of band build order', () => {
    const seed = fieldSeed(4);
    const a = computePlacement(seed);
    const b = computePlacement(seed);
    const s0 = layerStartRow(LAYER.Stone);
    const s1 = layerStartRow(LAYER.Basalt);
    // a: top-down, b: bottom-up
    for (let y = s0; y < s1; y++) faultIdAt(a, 25, y);
    for (let y = s1 - 1; y >= s0; y--) faultIdAt(b, 25, y);
    for (let y = s0; y < s1; y++) for (let x = 0; x < FIELD_COLS; x++) expect(faultIdAt(b, x, y)).toBe(faultIdAt(a, x, y));
  });
});
