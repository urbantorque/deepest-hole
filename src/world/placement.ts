/**
 * Lane A. Deterministic placement of the world's hand-placed content for one field seed
 * (SPEC §10 finds/fossils/rooms, §7 fossil eggs, §3.1 frost geodes, §13 FTUE spawn column).
 *
 * Pure function of the seed (+ the content tables), cached per seed. Everything here lives in the
 * diggable area (lane + both walls, y >= 0), never in Gerald's cavern, and never overlaps anything
 * else placed here. Priority when generating a cell: cavern > room > placed point > FTUE column >
 * layer mechanic > ore roll (see generation.ts), so a placed find can never be "replaced".
 *
 * Placement order (fixed, so results never depend on lookup order):
 *   rooms -> Rubber Duck (pinned) -> finds 1..39 -> fossil pieces -> fossil eggs -> frost geodes.
 * Fault lines (faults.ts) are generated afterwards per band and avoid all of these.
 */
import type { FindPlacement, RoomPlacement } from '../core/contracts';
import { DIG_COLS, DIG_MAX_X, DIG_MIN_X, PLAYER_X0, LANE_WIDTH, SPAWN_X, isDiggable, layerStartRow } from '../core/field';
import { LAYER, LAYER_COUNT, SPECIAL } from '../core/ids';
import { hash4 } from '../core/rng';
import { FIND_COUNT, ROOM_IDS } from '../core/state';
import { BALANCE } from '../config/balance';
import { FINDS } from '../content/finds';
import { FOSSIL_SETS } from '../content/fossils';
import { ROOM_DEFS, type RoomDef } from '../content/rooms';

/**
 * Codes for cells inside a room footprint (decoded from the template legend in rooms.ts).
 * Roadmap Phase 3: Chime ('H', a temple chime that never breaks) and Sealed ('S', a chest that opens
 * only once the temple is solved).
 */
export const ROOM_CELL = { None: 0, Shell: 1, Air: 2, Chest: 3, Egg: 4, Fossil: 5, Chime: 6, Sealed: 7 } as const;
export type RoomCellCode = (typeof ROOM_CELL)[keyof typeof ROOM_CELL];

/** Fossil eggs are placed one per band down to this row (the Void is endless; nobody gets here). */
export const EGG_MAX_ROW = 6000;

export interface CellPos {
  x: number;
  y: number;
}

export interface FossilPlacement {
  set: number;
  piece: number;
  x: number;
  y: number;
}

export interface RoomLayout {
  /** Index into ROOM_IDS (= state.rooms index). */
  roomId: number;
  def: RoomDef;
  x0: number;
  y0: number;
  w: number;
  h: number;
  /** w*h ROOM_CELL codes, row-major. */
  cells: Uint8Array;
  fossilSet: number;
  fossilPiece: number;
  /** Roadmap Phase 3: w*h chime notes (0..CHIME_NOTES-1, low to high) for Chime cells, else -1. Dealt per field. */
  notes: Int8Array;
  /** Roadmap Phase 3: the chimes, sorted by note (low to high). Empty for rooms without a puzzle. */
  chimes: readonly ChimePlacement[];
  /** Roadmap Phase 3: the sealed chest ('S') cell, or null. */
  sealed: CellPos | null;
}

/** Roadmap Phase 3: one Crystal Temple chime. */
export interface ChimePlacement {
  x: number;
  y: number;
  /** 0..CHIME_NOTES-1, low to high (the order they must be rung in). */
  note: number;
}

/** Roadmap Phase 3: notes in a temple's scale (one per chime cell; the template holds exactly this many). */
export const CHIME_NOTES = 4;

/** Fault-line cache for one seed (filled lazily, per band, by faults.ts). */
export interface FaultCache {
  /** First Stone row and first row after Stone. */
  s0: number;
  s1: number;
  bands: number;
  /** (s1 - s0) * FIELD_COLS fault ids, -1 = none. Valid for bands with done[b] = 1. */
  grid: Int32Array;
  done: Uint8Array;
  /** Per band: [x, y, dx, dy, len] * lineCount. */
  lines: (Int32Array | null)[];
}

export interface WorldPlacement {
  readonly seed: number;
  readonly rooms: readonly RoomPlacement[];
  readonly roomLayouts: readonly RoomLayout[];
  /** Fast reject for room lookups (inclusive). */
  readonly roomMinY: number;
  readonly roomMaxY: number;
  /** Index = findId. */
  readonly finds: readonly FindPlacement[];
  readonly fossils: readonly FossilPlacement[];
  /** Fossil eggs in rock plus room eggs ('E'). */
  readonly eggs: readonly CellPos[];
  readonly frost: readonly CellPos[];
  /** cellKey -> encoded point (special | a << 4 | b << 12). Diggable cells only. */
  readonly points: ReadonlyMap<number, number>;
  /** FTUE spawn-column table, index = row (0..ftueLastRow). See FTUE_CELL. */
  readonly ftueCol: Uint8Array;
  readonly ftueLastRow: number;
  /** Lazily created by faults.ts. */
  faults: FaultCache | null;
}

export const FTUE_CELL = { Plain: 0, Ore: 1, CommonOre: 2, Worm: 3 } as const;

const SALT_FIND = 0xf1d0;
const SALT_FOSSIL = 0xf055;
const SALT_EGG = 0xe660;
const SALT_FROST = 0xf205;
const SALT_CHIMES = 0xc41e;
const ATTEMPTS = 64;

/** Map key of a cell (x < 64). */
export function cellKey(x: number, y: number): number {
  return y * 64 + x;
}

export function encodePoint(special: number, a: number, b: number): number {
  return special | (a << 4) | (b << 12);
}
export function pointSpecial(code: number): number {
  return code & 15;
}
export function pointA(code: number): number {
  return (code >>> 4) & 255;
}
export function pointB(code: number): number {
  return (code >>> 12) & 15;
}

function cavernTop(): number {
  return BALANCE.gerald.cavernTopRow;
}
function cavernEnd(): number {
  return BALANCE.gerald.cavernTopRow + BALANCE.gerald.cavernRows;
}
export function inCavern(y: number): boolean {
  return y >= cavernTop() && y < cavernEnd();
}

/** First row of the layer after `layer` (or a 200-row band for the last layer). */
function layerEndRow(layer: number): number {
  return layer + 1 < LAYER_COUNT ? layerStartRow(layer + 1) : layerStartRow(layer) + 200;
}

function charToRoomCell(ch: string | undefined, hasFossil: boolean): RoomCellCode {
  switch (ch) {
    case '.':
      return ROOM_CELL.Air;
    case 'C':
      return ROOM_CELL.Chest;
    case 'E':
      return ROOM_CELL.Egg;
    case 'F':
      return hasFossil ? ROOM_CELL.Fossil : ROOM_CELL.Shell;
    case 'H':
      return ROOM_CELL.Chime;
    case 'S':
      return ROOM_CELL.Sealed;
    default:
      return ROOM_CELL.Shell;
  }
}

/**
 * Roadmap Phase 3: the per-field note of each chime slot (slots in template row-major order).
 * Every permutation of the notes whose order by x is neither rising nor falling (so "low to high"
 * is never just "left to right" or "right to left"), picked by a hash of the seed. Chimes sharing
 * an x keep that rule over their x order (ties by slot).
 */
export function chimeNotes(seed: number, xs: readonly number[]): number[] {
  const n = xs.length;
  const byX: number[] = [];
  for (let i = 0; i < n; i++) byX.push(i);
  byX.sort((a, b) => xs[a] - xs[b] || a - b);
  const perms: number[][] = [];
  const cur: number[] = [];
  const used: boolean[] = new Array<boolean>(n).fill(false);
  const walk = (): void => {
    if (cur.length === n) {
      let up = true;
      let down = true;
      for (let k = 1; k < n; k++) {
        const a = cur[byX[k - 1]];
        const b = cur[byX[k]];
        if (b < a) up = false;
        if (b > a) down = false;
      }
      if (n < 3 || (!up && !down)) perms.push(cur.slice());
      return;
    }
    for (let v = 0; v < n; v++) {
      if (used[v]) continue;
      used[v] = true;
      cur.push(v);
      walk();
      cur.pop();
      used[v] = false;
    }
  };
  walk();
  if (perms.length === 0) return byX.map((_, i) => i);
  return perms[hash4(seed, n, 0, SALT_CHIMES) % perms.length];
}

function buildRooms(seed: number): RoomLayout[] {
  const out: RoomLayout[] = [];
  for (let i = 0; i < ROOM_DEFS.length; i++) {
    const def = ROOM_DEFS[i];
    if (!def.enabled) continue;
    const w = Math.min(def.w, DIG_COLS);
    const h = def.h;
    if (w <= 0 || h <= 0) continue;
    // Centred in the 9-column diggable area: x0 = DIG_MIN_X + 1 for the 7-wide rooms (SPEC §10.3),
    // DIG_MIN_X for the 9-wide Crystal Temple (Roadmap Phase 3).
    const x0 = DIG_MIN_X + Math.max(0, (DIG_COLS - w) >> 1);
    const y0 = Math.max(0, Math.floor(def.depth));
    // Never inside Gerald's cavern, never on top of another room.
    if (y0 < cavernEnd() && y0 + h > cavernTop()) continue;
    let clash = false;
    for (const r of out) if (y0 < r.y0 + r.h && y0 + h > r.y0) clash = true;
    if (clash) continue;
    const keyIdx = (ROOM_IDS as readonly string[]).indexOf(def.key);
    const roomId = keyIdx >= 0 ? keyIdx : i;
    const hasFossil = !!def.fossil;
    const cells = new Uint8Array(w * h);
    const notes = new Int8Array(w * h).fill(-1);
    const slots: number[] = [];
    let sealed: CellPos | null = null;
    for (let ry = 0; ry < h; ry++) {
      const row = def.template[ry] ?? '';
      for (let rx = 0; rx < w; rx++) {
        const code = charToRoomCell(row[rx], hasFossil);
        cells[ry * w + rx] = code;
        if (code === ROOM_CELL.Chime) slots.push(ry * w + rx);
        else if (code === ROOM_CELL.Sealed && !sealed) sealed = { x: x0 + rx, y: y0 + ry };
      }
    }
    // Roadmap Phase 3: deal the chime notes for this field (at most CHIME_NOTES chimes count).
    const chimes: ChimePlacement[] = [];
    if (slots.length > 0) {
      const xs = slots.map((i) => x0 + (i % w));
      const dealt = chimeNotes(seed, xs);
      for (let k = 0; k < slots.length; k++) {
        const i = slots[k];
        const note = dealt[k] < CHIME_NOTES ? dealt[k] : -1;
        if (note < 0) continue;
        notes[i] = note;
        chimes.push({ x: x0 + (i % w), y: y0 + Math.floor(i / w), note });
      }
      chimes.sort((a, b) => a.note - b.note);
    }
    out.push({
      roomId,
      def,
      x0,
      y0,
      w,
      h,
      cells,
      fossilSet: def.fossil ? def.fossil.set : -1,
      fossilPiece: def.fossil ? def.fossil.piece : -1,
      notes,
      chimes,
      sealed,
    });
  }
  return out;
}

/**
 * Room cell at (x, y): (layoutIndex << 4) | ROOM_CELL code, or -1 when outside every footprint.
 * Zero-alloc; a couple of comparisons per enabled room.
 */
export function roomCellAt(p: WorldPlacement, x: number, y: number): number {
  if (y < p.roomMinY || y > p.roomMaxY) return -1;
  const L = p.roomLayouts;
  for (let i = 0; i < L.length; i++) {
    const r = L[i];
    const rx = x - r.x0;
    const ry = y - r.y0;
    if (rx >= 0 && ry >= 0 && rx < r.w && ry < r.h) return (i << 4) | r.cells[ry * r.w + rx];
  }
  return -1;
}

/** True if (x, y) lies inside (or within `margin` cells of) any room footprint. */
export function nearRoom(rooms: readonly RoomLayout[], x: number, y: number, margin: number): boolean {
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    if (x >= r.x0 - margin && x < r.x0 + r.w + margin && y >= r.y0 - margin && y < r.y0 + r.h + margin) return true;
  }
  return false;
}

/** Column choice: 75% the player's lane (where a new player actually digs), 25% a wall column. */
function pickColumn(h: number): number {
  if ((h & 3) !== 0) return PLAYER_X0 + ((h >>> 2) % LANE_WIDTH);
  const walls = (h >>> 2) & 3;
  return walls < 2 ? DIG_MIN_X + walls : DIG_MAX_X - 1 + (walls - 2);
}

function ftueTable(): { col: Uint8Array; last: number } {
  const f = BALANCE.ftue;
  let last = Math.max(f.commonOreRow, f.wormRow, f.duckRow);
  for (const r of f.spawnColumnOreRows) last = Math.max(last, r);
  last = Math.max(0, last);
  const col = new Uint8Array(last + 1);
  for (const r of f.spawnColumnOreRows) if (r >= 0 && r <= last) col[r] = FTUE_CELL.Ore;
  if (f.commonOreRow >= 0) col[f.commonOreRow] = FTUE_CELL.CommonOre;
  if (f.wormRow >= 0) col[f.wormRow] = FTUE_CELL.Worm;
  // The duck row is a placed point (find 0); points win over the FTUE table anyway.
  if (f.duckRow >= 0) col[f.duckRow] = FTUE_CELL.Plain;
  return { col, last };
}

class Placer {
  readonly points = new Map<number, number>();
  constructor(
    readonly seed: number,
    readonly rooms: readonly RoomLayout[],
    readonly ftueLast: number,
  ) {}

  /** Free for a new placed point: diggable, not cavern, not a room, not the FTUE column, not taken. */
  free(x: number, y: number): boolean {
    if (!isDiggable(x, y) || inCavern(y)) return false;
    if (x === SPAWN_X && y <= this.ftueLast) return false;
    if (nearRoom(this.rooms, x, y, 0)) return false;
    return !this.points.has(cellKey(x, y));
  }

  /** No other placed point in the 8-neighbourhood (keeps glowing things readable). */
  spaced(x: number, y: number): boolean {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (this.points.has(cellKey(x + dx, y + dy))) return false;
      }
    return true;
  }

  /**
   * Deterministic cell in rows [lo, hi]. Hashed attempts first (spaced from other points), then an
   * exhaustive scan from a hashed start, then the band is widened until something is free.
   */
  pick(lo: number, hi: number, salt: number, a: number, b: number, out: CellPos): boolean {
    lo = Math.max(0, Math.floor(lo));
    hi = Math.max(lo, Math.floor(hi));
    const span = hi - lo + 1;
    for (let t = 0; t < ATTEMPTS; t++) {
      const h1 = hash4(this.seed, a, b * 1024 + t, salt);
      const h2 = hash4(this.seed, a, b * 1024 + t, salt ^ 0x5a5a);
      const y = lo + (h1 % span);
      const x = pickColumn(h2);
      if (this.free(x, y) && this.spaced(x, y)) {
        out.x = x;
        out.y = y;
        return true;
      }
    }
    const start = hash4(this.seed, a, b, salt ^ 0x3c3c) % (span * DIG_COLS);
    for (let widen = 0; widen <= 400; widen += widen < 8 ? 1 : 8) {
      const wlo = Math.max(0, lo - widen);
      const whi = hi + widen;
      const wspan = whi - wlo + 1;
      const n = wspan * DIG_COLS;
      for (let k = 0; k < n; k++) {
        const idx = (start + k) % n;
        const y = wlo + Math.floor(idx / DIG_COLS);
        const x = DIG_MIN_X + (idx % DIG_COLS);
        if (this.free(x, y)) {
          out.x = x;
          out.y = y;
          return true;
        }
      }
    }
    return false;
  }

  add(x: number, y: number, code: number): void {
    this.points.set(cellKey(x, y), code);
  }
}

/** Compute (uncached) the placement for a seed. Prefer getPlacement(). */
export function computePlacement(seed: number): WorldPlacement {
  const layouts = buildRooms(seed);
  const rooms: RoomPlacement[] = layouts.map((r) => ({ roomId: r.roomId, x0: r.x0, y0: r.y0, w: r.w, h: r.h }));
  let roomMinY = Infinity;
  let roomMaxY = -Infinity;
  for (const r of layouts) {
    roomMinY = Math.min(roomMinY, r.y0);
    roomMaxY = Math.max(roomMaxY, r.y0 + r.h - 1);
  }
  const ftue = ftueTable();
  const P = new Placer(seed, layouts, ftue.last);
  const tmp: CellPos = { x: 0, y: 0 };

  // ---- Weird Finds (SPEC §10.1). Band in metres [minDepth, maxDepth] -> rows [minDepth, maxDepth - 1].
  const finds: FindPlacement[] = [];
  const findCount = Math.min(FINDS.length, FIND_COUNT);
  for (let id = 0; id < findCount; id++) {
    const def = FINDS[id];
    if (id === 0) {
      // Rubber Duck pinned to the FTUE spawn column (SPEC §13).
      const x = SPAWN_X;
      const y = BALANCE.ftue.duckRow;
      P.add(x, y, encodePoint(SPECIAL.Find, 0, 0));
      finds.push({ findId: 0, x, y });
      continue;
    }
    const lo = Math.max(0, def.minDepth);
    const hi = Math.max(lo, def.maxDepth - 1);
    if (P.pick(lo, hi, SALT_FIND, id, 0, tmp)) {
      P.add(tmp.x, tmp.y, encodePoint(SPECIAL.Find, id, 0));
      finds.push({ findId: id, x: tmp.x, y: tmp.y });
    }
  }

  // ---- Fossil pieces (SPEC §10.2): spread through the set's layer, one sub-band per piece.
  const fossils: FossilPlacement[] = [];
  for (let set = 0; set < FOSSIL_SETS.length; set++) {
    const def = FOSSIL_SETS[set];
    const l0 = layerStartRow(def.layer);
    const l1 = layerEndRow(def.layer);
    const n = def.pieces.length;
    for (let piece = 0; piece < n; piece++) {
      // A room may own this piece (Dino Nest holds set 0 piece 0).
      let inRoom = false;
      for (const r of layouts) {
        if (r.fossilSet !== set || r.fossilPiece !== piece) continue;
        for (let i = 0; i < r.cells.length; i++) {
          if (r.cells[i] !== ROOM_CELL.Fossil) continue;
          fossils.push({ set, piece, x: r.x0 + (i % r.w), y: r.y0 + Math.floor(i / r.w) });
          inRoom = true;
          break;
        }
        if (inRoom) break;
      }
      if (inRoom) continue;
      const bandLo = l0 + Math.floor(((l1 - l0) * piece) / n);
      const bandHi = l0 + Math.floor(((l1 - l0) * (piece + 1)) / n) - 1;
      if (P.pick(bandLo, bandHi, SALT_FOSSIL, set, piece, tmp)) {
        P.add(tmp.x, tmp.y, encodePoint(SPECIAL.FossilPiece, set, piece));
        fossils.push({ set, piece, x: tmp.x, y: tmp.y });
      }
    }
  }

  // ---- Fossil eggs (SPEC §7): ~1 per 60 m, glowing amber. Not in the FTUE dense rows.
  const eggs: CellPos[] = [];
  const every = Math.max(1, BALANCE.pets.fossilEggEveryM);
  const minEggRow = BALANCE.ftue.denseRows;
  for (let k = 0; k * every < EGG_MAX_ROW; k++) {
    const lo = Math.max(k * every, minEggRow);
    const hi = k * every + every - 1;
    if (hi < lo) continue;
    // Bands that are entirely cavern get no egg.
    if (lo >= cavernTop() && hi < cavernEnd()) continue;
    if (P.pick(lo, hi, SALT_EGG, k, 0, tmp)) {
      P.add(tmp.x, tmp.y, encodePoint(SPECIAL.FossilEgg, 0, 0));
      eggs.push({ x: tmp.x, y: tmp.y });
    }
  }
  for (const r of layouts)
    for (let i = 0; i < r.cells.length; i++)
      if (r.cells[i] === ROOM_CELL.Egg) eggs.push({ x: r.x0 + (i % r.w), y: r.y0 + Math.floor(i / r.w) });

  // ---- Frost geodes (SPEC §3.1 Magma): one per ~15 m band inside the diggable area.
  const frost: CellPos[] = [];
  const m0 = layerStartRow(LAYER.Magma);
  const m1 = layerEndRow(LAYER.Magma);
  const fEvery = Math.max(1, BALANCE.mechanics.frost.everyM);
  for (let j = 0; m0 + j * fEvery < m1; j++) {
    const lo = m0 + j * fEvery;
    const hi = Math.min(m1 - 1, lo + fEvery - 1);
    if (P.pick(lo, hi, SALT_FROST, j, 0, tmp)) {
      // Keep the geode inside Magma even if the scan had to widen.
      if (tmp.y < m0 || tmp.y >= m1) continue;
      P.add(tmp.x, tmp.y, encodePoint(SPECIAL.Frost, 0, 0));
      frost.push({ x: tmp.x, y: tmp.y });
    }
  }

  return {
    seed,
    rooms,
    roomLayouts: layouts,
    roomMinY: layouts.length ? roomMinY : 1,
    roomMaxY: layouts.length ? roomMaxY : 0,
    finds,
    fossils,
    eggs,
    frost,
    points: P.points,
    ftueCol: ftue.col,
    ftueLastRow: ftue.last,
    faults: null,
  };
}

// ---- per-seed cache ---------------------------------------------------------------------
const CACHE_MAX = 4;
const cache = new Map<number, WorldPlacement>();
let lastSeed = -1;
let lastPlacement: WorldPlacement | null = null;

/** Cached placement for a seed (a field). Allocates only the first time a seed is seen. */
export function getPlacement(seed: number): WorldPlacement {
  if (seed === lastSeed && lastPlacement !== null) return lastPlacement;
  let p = cache.get(seed);
  if (!p) {
    p = computePlacement(seed);
    cache.set(seed, p);
    if (cache.size > CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined && oldest !== seed) cache.delete(oldest);
    }
  }
  lastSeed = seed;
  lastPlacement = p;
  return p;
}
