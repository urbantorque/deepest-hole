/**
 * Lane A. Stone fault lines (SPEC §3.1): straight horizontal or 45° diagonal runs of 4–8 cells.
 *
 * Generated deterministically per 16-row band of the Stone layer and cached per seed, so a cell
 * lookup is one typed-array read once its band exists. Each band is independent of every other
 * band (a 1-row gutter at the bottom of each band keeps lines of neighbouring bands apart).
 *
 * Lines are laid out in three regions per band: the diggable area (x 21..29) and the two
 * decorative regions either side (rival lanes). Lines never cross region borders (1-column
 * gutters), so every line that touches the diggable area lies entirely inside it and the player
 * always gets the whole 4–8 cell chain. faultLineCells still filters to diggable cells.
 * Lines never touch each other (8-neighbourhood) and avoid rooms (+1 margin) and placed points.
 * Roadmap Phase 7: the diggable area gets BALANCE.path.faultMult times the lines per 100 cells.
 *
 * faultId = band * 64 + index within the band (stable for a seed).
 */
import { DIG_MAX_X, DIG_MIN_X, EDGE_WIDTH, FIELD_COLS, isDiggable, layerStartRow } from '../core/field';
import { LAYER } from '../core/ids';
import { hash01, hash4 } from '../core/rng';
import { BALANCE } from '../config/balance';
import { cellKey, nearRoom, type FaultCache, type WorldPlacement } from './placement';

export const FAULT_BAND_ROWS = 16;
const LINES_PER_BAND = 64;
const ATTEMPTS = 24;
const SALT_N = 0xfa17;
const SALT_LINE = 0xfa18;
const SALT_Y = 0xfa19;

/** Regions [xMin, xMax] inclusive: diggable area first (fixed order = deterministic). */
const REGIONS: readonly (readonly [number, number])[] = [
  [DIG_MIN_X, DIG_MAX_X],
  [EDGE_WIDTH, DIG_MIN_X - 2],
  [DIG_MAX_X + 2, FIELD_COLS - EDGE_WIDTH - 1],
];

const scratchLines = new Int32Array(LINES_PER_BAND * 5);

function cacheFor(p: WorldPlacement): FaultCache {
  let c = p.faults;
  if (c) return c;
  const s0 = layerStartRow(LAYER.Stone);
  const s1 = layerStartRow(LAYER.Basalt);
  const rows = Math.max(0, s1 - s0);
  const bands = Math.ceil(rows / FAULT_BAND_ROWS);
  const grid = new Int32Array(rows * FIELD_COLS);
  grid.fill(-1);
  c = { s0, s1, bands, grid, done: new Uint8Array(bands), lines: new Array<Int32Array | null>(bands).fill(null) };
  p.faults = c;
  return c;
}

function cellFree(c: FaultCache, p: WorldPlacement, x: number, y: number, r0: number, r1: number): boolean {
  if (x < EDGE_WIDTH || x >= FIELD_COLS - EDGE_WIDTH || y < r0 || y >= r1) return false;
  if (isDiggable(x, y)) {
    if (p.points.has(cellKey(x, y))) return false;
  }
  if (nearRoom(p.roomLayouts, x, y, 1)) return false;
  // Not on or next to another line of this band.
  for (let dy = -1; dy <= 1; dy++) {
    const yy = y + dy;
    if (yy < r0 || yy >= r1) continue;
    const base = (yy - c.s0) * FIELD_COLS;
    for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx;
      if (xx < 0 || xx >= FIELD_COLS) continue;
      if (c.grid[base + xx] !== -1) return false;
    }
  }
  return true;
}

function buildBand(p: WorldPlacement, c: FaultCache, b: number): void {
  c.done[b] = 1;
  const seed = p.seed;
  const r0 = c.s0 + b * FAULT_BAND_ROWS;
  const bandEnd = Math.min(r0 + FAULT_BAND_ROWS, c.s1);
  // Usable rows [r0, r1): the last row of the band is a gutter.
  const r1 = bandEnd - 1;
  const usable = r1 - r0;
  const { minLen, maxLen, linesPer100Cells } = BALANCE.mechanics.fault;
  const lenMin = Math.max(1, Math.floor(minLen));
  const lenMax = Math.max(lenMin, Math.floor(maxLen));
  let count = 0;
  if (usable > 0) {
    for (let reg = 0; reg < REGIONS.length; reg++) {
      const xMin = REGIONS[reg][0];
      const xMax = REGIONS[reg][1];
      const width = xMax - xMin + 1;
      if (width < lenMin) continue;
      // Roadmap Phase 7: more lines in the diggable area (region 0), where the player digs.
      const expected = (width * usable * linesPer100Cells * (reg === 0 ? BALANCE.path.faultMult : 1)) / 100;
      const n = Math.floor(expected + hash01(seed, b, reg, SALT_N));
      for (let i = 0; i < n && count < LINES_PER_BAND; i++) {
        for (let t = 0; t < ATTEMPTS; t++) {
          const h = hash4(seed, b * 8 + reg, i * 64 + t, SALT_LINE);
          const hy = hash4(seed, b * 8 + reg, i * 64 + t, SALT_Y);
          const len = Math.min(width, lenMin + (h % (lenMax - lenMin + 1)));
          let dy = ((h >>> 8) % 3) - 1; // -1 up-right, 0 horizontal, +1 down-right
          if (dy !== 0 && len > usable) dy = 0;
          const spanY = dy === 0 ? 1 : len;
          const xs = xMin + ((h >>> 12) % (width - len + 1));
          const yOff = hy % (usable - spanY + 1);
          const ys = dy >= 0 ? r0 + yOff : r0 + yOff + spanY - 1;
          let ok = true;
          for (let k = 0; k < len && ok; k++) ok = cellFree(c, p, xs + k, ys + dy * k, r0, r1);
          if (!ok) continue;
          const id = b * LINES_PER_BAND + count;
          for (let k = 0; k < len; k++) c.grid[(ys + dy * k - c.s0) * FIELD_COLS + xs + k] = id;
          const o = count * 5;
          scratchLines[o] = xs;
          scratchLines[o + 1] = ys;
          scratchLines[o + 2] = 1;
          scratchLines[o + 3] = dy;
          scratchLines[o + 4] = len;
          count++;
          break;
        }
      }
    }
  }
  c.lines[b] = scratchLines.slice(0, count * 5);
}

function ensureBand(p: WorldPlacement, c: FaultCache, b: number): void {
  if (c.done[b] === 0) buildBand(p, c, b);
}

/** Fault id at (x, y) for this placement's seed, or -1. O(1) once the band is built. */
export function faultIdAt(p: WorldPlacement, x: number, y: number): number {
  const c = p.faults ?? cacheFor(p);
  if (y < c.s0 || y >= c.s1 || x < 0 || x >= FIELD_COLS) return -1;
  const b = ((y - c.s0) / FAULT_BAND_ROWS) | 0;
  if (c.done[b] === 0) buildBand(p, c, b);
  return c.grid[(y - c.s0) * FIELD_COLS + x];
}

/**
 * Cells of fault line `faultId` as flat [x0, y0, x1, y1, ...] into `out` (cleared first), in line
 * order. With `diggableOnly` (the WorldApi default) cells outside the diggable area are skipped.
 * Returns the number of cells written. Unknown ids give 0.
 */
export function faultLineCellsFor(p: WorldPlacement, faultId: number, out: number[], diggableOnly = true): number {
  out.length = 0;
  if (!(faultId >= 0)) return 0;
  const c = p.faults ?? cacheFor(p);
  const b = Math.floor(faultId / LINES_PER_BAND);
  const i = faultId - b * LINES_PER_BAND;
  if (b >= c.bands) return 0;
  ensureBand(p, c, b);
  const lines = c.lines[b];
  if (!lines || i * 5 >= lines.length) return 0;
  const o = i * 5;
  const xs = lines[o];
  const ys = lines[o + 1];
  const dx = lines[o + 2];
  const dy = lines[o + 3];
  const len = lines[o + 4];
  for (let k = 0; k < len; k++) {
    const x = xs + dx * k;
    const y = ys + dy * k;
    if (diggableOnly && !isDiggable(x, y)) continue;
    out.push(x, y);
  }
  return out.length / 2;
}

/** Number of fault lines in the whole Stone layer that lie in the diggable area (tests, sim). */
export function countDiggableFaultLines(p: WorldPlacement): number {
  const c = p.faults ?? cacheFor(p);
  let n = 0;
  for (let b = 0; b < c.bands; b++) {
    ensureBand(p, c, b);
    const lines = c.lines[b];
    if (!lines) continue;
    for (let o = 0; o < lines.length; o += 5) if (isDiggable(lines[o], lines[o + 1])) n++;
  }
  return n;
}
