/**
 * Lane A render: terrain chunk mesher (SPEC §18 "face-culled merged BufferGeometry with vertex
 * colours and baked AO"). Pure: a cell sampler goes in, flat typed-array geometry buffers come out.
 * No three.js objects here, so it is unit-testable in Node and zero-alloc after warm-up.
 *
 * Geometry per cell (world space, cell (x, y) spans x..x+1, -(y+1)..-y; cut plane z = +0.5):
 *  - solid block: ONE bevelled front face from the shared template (8 verts, 10 tris);
 *    side/top/bottom quads only where the neighbour is (visually) air; decals (veins, fault cracks,
 *    planks) as thin quads just in front of the face.
 *  - air (y >= 0): one darker back-wall quad at z = -0.5 with baked corner AO. Gerald's cavern rows
 *    have no back wall here (the cavern shell provides a far one). Void back walls below the cavern
 *    (outside rooms) carry aPhase = SKY_MARK: the terrain shader paints the parallax starfield there
 *    (Roadmap Phase 3, lane V), so they get no baked specks.
 *  - Roadmap Phase 3 cells: the Mother Lode geode (glowing Mythic cracks + a Lode content record) and
 *    Crystal Temple chimes (note + 1 glowing pips + a Chime content record coloured by the note).
 *  - "object" cells (chests and room fossils/eggs standing in an open room): rendered like air plus a
 *    content record (the object model is instanced elsewhere).
 * Contents (ore gems, worms, pots...) are emitted as compact records for the instanced layer.
 */
import type { CellInfo } from '../core/contracts';
import { emptyCell } from '../core/contracts';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS, isEdgeX } from '../core/field';
import { LAYER, SPECIAL } from '../core/ids';
import { phaseOffset } from '../core/phase';
import { hash01 } from '../core/rng';
import { SKY_MARK } from './materials';
import {
  LIN_BACK,
  LIN_CHIME,
  LIN_CRYSTAL,
  LIN_DECAL,
  LIN_FAULT,
  LIN_FAULT_HALO,
  LIN_FROST,
  LIN_GAS_PORE,
  LIN_GRASS,
  LIN_GRASS_DARK,
  LIN_LODE_GLOW,
  LIN_PLANK_BACK,
  LIN_PLANK_DARK,
  LAYER_PALETTES,
  blockColor,
} from './palette';

export type CellSampler = (x: number, y: number, out: CellInfo) => CellInfo;

/** Bevel inset (xy) and depth (z) of the shared front-face template. */
export const BEVEL_INSET = 0.09;
export const BEVEL_DEPTH = 0.07;
export const FRONT_Z = 0.5;
export const BACK_Z = -0.5;
/** Triangles in one bevelled front face (1 centre quad + 4 bevel strips). */
export const FRONT_TRIS = 10;
export const FRONT_VERTS = 8;

/** Visual cell classes. */
export const VIS_AIR = 0;
export const VIS_SOLID = 1;
/** Solid in logic, drawn as an object standing in open space (room chest, nest egg/fossil). */
export const VIS_OBJECT = 2;

const F_WALL = 1;
const F_DIGGABLE = 2;
const F_EDGE = 4;

/** Content record kinds for the instanced contents layer (gems.ts). */
export const CONTENT = {
  Gem: 0,
  Worm: 1,
  Pot: 2,
  Crystal: 3,
  Frost: 4,
  Egg: 5,
  Find: 6,
  Bone: 7,
  Chest: 8,
  Vapour: 9,
  /** Roadmap Phase 3: the Mother Lode geode (a = 0). */
  Lode: 10,
  /** Roadmap Phase 3: a Crystal Temple chime (a = note 0..3). */
  Chime: 11,
} as const;
export const CONTENT_KINDS = 12;

/** Compact per-chunk list of content records (preallocated). */
export class ContentList {
  readonly cap: number;
  readonly kind: Uint8Array;
  readonly x: Int16Array;
  readonly y: Int32Array;
  /** rarity / crystal colour / find id / fossil set / room id */
  readonly a: Int16Array;
  /** 1 = object standing in an open room (bigger, sits on the floor) */
  readonly b: Uint8Array;
  count = 0;
  constructor(cap = 192) {
    this.cap = cap;
    this.kind = new Uint8Array(cap);
    this.x = new Int16Array(cap);
    this.y = new Int32Array(cap);
    this.a = new Int16Array(cap);
    this.b = new Uint8Array(cap);
  }
  push(kind: number, x: number, y: number, a: number, b: number): void {
    const i = this.count;
    if (i >= this.cap) return;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.a[i] = a;
    this.b[i] = b;
    this.count = i + 1;
  }
}

/**
 * Sampled cells of one chunk plus a 1-cell border (rows y0-1..y0+rows, columns -1..FIELD_COLS).
 * Cached per chunk so a single broken block only re-samples that cell.
 */
export class ChunkGrid {
  readonly W = FIELD_COLS + 2;
  readonly maxRows: number;
  y0 = 0;
  rows = 0;
  readonly vis: Uint8Array;
  readonly special: Uint8Array;
  readonly ore: Int8Array;
  readonly layer: Uint8Array;
  readonly flags: Uint8Array;
  readonly fault: Int32Array;
  readonly room: Int8Array;
  /** crystalColor for Crystal and Chime (its note), findId for Find, fossilSet for FossilPiece. */
  readonly aux: Int8Array;
  /** Linear base colour, 3 floats per cell. */
  readonly col: Float32Array;
  private readonly cell: CellInfo = emptyCell();

  constructor(maxRows = 16) {
    this.maxRows = maxRows;
    const n = this.W * (maxRows + 2);
    this.vis = new Uint8Array(n);
    this.special = new Uint8Array(n);
    this.ore = new Int8Array(n);
    this.layer = new Uint8Array(n);
    this.flags = new Uint8Array(n);
    this.fault = new Int32Array(n);
    this.room = new Int8Array(n);
    this.aux = new Int8Array(n);
    this.col = new Float32Array(n * 3);
  }

  index(x: number, y: number): number {
    return (y - this.y0 + 1) * this.W + (x + 1);
  }

  /** Padded row range covered by this grid (inclusive). */
  covers(x: number, y: number): boolean {
    return y >= this.y0 - 1 && y <= this.y0 + this.rows && x >= -1 && x <= FIELD_COLS;
  }

  /** Set the chunk rows this grid holds (without sampling). */
  begin(y0: number, rows: number): void {
    this.y0 = y0;
    this.rows = Math.min(rows, this.maxRows);
  }

  /** First and last padded rows of the grid. */
  get firstRow(): number {
    return this.y0 - 1;
  }
  get lastRow(): number {
    return this.y0 + this.rows;
  }

  /** Sample padded rows [ya, yb] (clamped to the grid); lets a chunk be sampled over several frames. */
  sampleRange(sampler: CellSampler, seed: number, ya: number, yb: number): void {
    const a = Math.max(ya, this.y0 - 1);
    const b = Math.min(yb, this.y0 + this.rows);
    for (let y = a; y <= b; y++) for (let x = -1; x <= FIELD_COLS; x++) this.sampleOne(sampler, x, y, seed);
  }

  sample(sampler: CellSampler, y0: number, rows: number, seed: number): void {
    this.begin(y0, rows);
    this.sampleRange(sampler, seed, this.y0 - 1, this.y0 + this.rows);
  }

  /** Re-sample one cell after a change. Returns true if the cell is inside this grid. */
  resampleCell(sampler: CellSampler, x: number, y: number, seed: number): boolean {
    if (!this.covers(x, y)) return false;
    this.sampleOne(sampler, x, y, seed);
    return true;
  }

  /**
   * Re-sample one cell that MAY have changed (no event says so: rival seams). Returns true only if
   * the cell is inside this grid and anything the mesher reads from it changed (QA R2-16: a crew
   * crossing a row with no seam on it no longer costs a chunk rebuild).
   */
  resampleCellIfChanged(sampler: CellSampler, x: number, y: number, seed: number): boolean {
    if (!this.covers(x, y)) return false;
    const i = this.index(x, y);
    const vis = this.vis[i];
    const sp = this.special[i];
    const ore = this.ore[i];
    const fl = this.flags[i];
    const fault = this.fault[i];
    const room = this.room[i];
    const aux = this.aux[i];
    const r = this.col[i * 3];
    const g = this.col[i * 3 + 1];
    const b = this.col[i * 3 + 2];
    this.sampleOne(sampler, x, y, seed);
    return (
      vis !== this.vis[i] ||
      sp !== this.special[i] ||
      ore !== this.ore[i] ||
      fl !== this.flags[i] ||
      fault !== this.fault[i] ||
      room !== this.room[i] ||
      aux !== this.aux[i] ||
      r !== this.col[i * 3] ||
      g !== this.col[i * 3 + 1] ||
      b !== this.col[i * 3 + 2]
    );
  }

  private sampleOne(sampler: CellSampler, x: number, y: number, seed: number): void {
    const i = this.index(x, y);
    const ly = y < 0 ? 0 : y;
    if (x < 0 || x >= FIELD_COLS) {
      // Outside the field: solid for culling, never drawn.
      this.vis[i] = VIS_SOLID;
      this.special[i] = 0;
      this.ore[i] = -1;
      this.layer[i] = 0;
      this.flags[i] = F_EDGE;
      this.fault[i] = -1;
      this.room[i] = -1;
      this.aux[i] = -1;
      return;
    }
    if (y < 0) {
      this.vis[i] = VIS_AIR;
      this.special[i] = 0;
      this.ore[i] = -1;
      this.layer[i] = 0;
      this.flags[i] = 0;
      this.fault[i] = -1;
      this.room[i] = -1;
      this.aux[i] = -1;
      return;
    }
    const c = sampler(x, y, this.cell);
    const sp = c.solid ? c.special : 0;
    let vis: number = c.solid ? VIS_SOLID : VIS_AIR;
    if (c.solid && c.roomId >= 0 && (sp === SPECIAL.Chest || sp === SPECIAL.FossilEgg || sp === SPECIAL.FossilPiece)) vis = VIS_OBJECT;
    this.vis[i] = vis;
    this.special[i] = sp;
    this.ore[i] = c.solid ? c.ore : -1;
    this.layer[i] = c.layer;
    this.flags[i] = (c.wall ? F_WALL : 0) | (c.diggable ? F_DIGGABLE : 0) | (isEdgeX(x) ? F_EDGE : 0);
    this.fault[i] = sp === SPECIAL.Fault ? c.faultId : -1;
    this.room[i] = c.roomId;
    this.aux[i] = sp === SPECIAL.Crystal || sp === SPECIAL.Chime ? c.crystalColor : sp === SPECIAL.Find ? c.findId : sp === SPECIAL.FossilPiece ? c.fossilSet : -1;
    blockColor(c.layer, c.wall, isEdgeX(x), sp, c.crystalColor, c.tint, hash01(seed, x, ly, 0x7c01), this.col, i * 3);
  }
}

export interface FaceCounts {
  front: number;
  side: number;
  back: number;
  decal: number;
}

/** Output geometry of one chunk (flat typed arrays, reused; grows only when needed). */
export class MeshBuffers {
  pos: Float32Array;
  nor: Float32Array;
  col: Float32Array;
  glow: Float32Array;
  phase: Float32Array;
  idx: Uint32Array;
  vCount = 0;
  iCount = 0;
  /**
   * Added to every index written (QA R3-02): a band-only rebuild meshes into fresh buffers but its
   * indices point past the chunk's static vertices, which stay in the GPU buffer.
   */
  base = 0;
  readonly faces: FaceCounts = { front: 0, side: 0, back: 0, decal: 0 };

  constructor(maxVerts = 16384) {
    this.pos = new Float32Array(maxVerts * 3);
    this.nor = new Float32Array(maxVerts * 3);
    this.col = new Float32Array(maxVerts * 3);
    this.glow = new Float32Array(maxVerts);
    this.phase = new Float32Array(maxVerts);
    this.idx = new Uint32Array(maxVerts * 4);
  }

  get vertCapacity(): number {
    return this.glow.length;
  }

  reset(): void {
    this.vCount = 0;
    this.iCount = 0;
    this.base = 0;
    this.faces.front = 0;
    this.faces.side = 0;
    this.faces.back = 0;
    this.faces.decal = 0;
  }

  /** Make room for `verts` more vertices (allocation only when growing past the high-water mark). */
  ensure(verts: number): void {
    const needV = this.vCount + verts;
    const needI = this.iCount + verts * 4;
    if (needV <= this.glow.length && needI <= this.idx.length) return;
    const nv = Math.max(needV, this.glow.length * 2);
    const grow = (a: Float32Array, k: number): Float32Array => {
      const b = new Float32Array(nv * k);
      b.set(a);
      return b;
    };
    this.pos = grow(this.pos, 3);
    this.nor = grow(this.nor, 3);
    this.col = grow(this.col, 3);
    this.glow = grow(this.glow, 1);
    this.phase = grow(this.phase, 1);
    const ni = new Uint32Array(Math.max(needI, nv * 4));
    ni.set(this.idx);
    this.idx = ni;
  }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, glow: number, phase: number): number {
    const v = this.vCount++;
    const o = v * 3;
    this.pos[o] = x;
    this.pos[o + 1] = y;
    this.pos[o + 2] = z;
    this.nor[o] = nx;
    this.nor[o + 1] = ny;
    this.nor[o + 2] = nz;
    this.col[o] = r;
    this.col[o + 1] = g;
    this.col[o + 2] = b;
    this.glow[v] = glow;
    this.phase[v] = phase;
    return v;
  }

  tri(a: number, b: number, c: number): void {
    const i = this.iCount;
    const o = this.base;
    this.idx[i] = a + o;
    this.idx[i + 1] = b + o;
    this.idx[i + 2] = c + o;
    this.iCount = i + 3;
  }

  /** Quad a-b-c-d (counter-clockwise seen from the normal side). */
  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
}

export interface MeshOptions {
  seed: number;
  /** Gerald's cavern rows [cavernTop, cavernTop + cavernRows): no near back wall. */
  cavernTop: number;
  cavernRows: number;
  /** Draw decorative layer decals (veins, cracks, strata, specks). */
  decor: boolean;
}

const AO = [1, 0.72, 0.55, 0.42];
const SQ = Math.SQRT1_2;
/** Glowing cracks around a Mother Lode geode (2 decal quads each). */
export const LODE_CRACKS = 5;
/** Gap between a chime's note pips (cell units). */
export const CHIME_PIP_GAP = 0.14;

/**
 * The band of columns whose geometry a change in the diggable columns (DIG_MIN_X..DIG_MAX_X) can
 * alter: those cells plus one column each side (side faces, AO and decal links read one neighbour).
 * Every edit (dig, chains, blasts, pets, Wendy, ore pulled, rival seams) is inside the diggable
 * columns, so a rebuild only re-meshes this band (QA R3-02). Content records come only from here.
 */
export const DYN_X0 = DIG_MIN_X - 1;
export const DYN_X1 = DIG_MAX_X + 1;
/** meshChunk parts: every column, only the edit band, or every column outside it. */
export const PART_ALL = 0;
export const PART_DYN = 1;
export const PART_STATIC = 2;

/**
 * Meshes one chunk grid into `out` and its contents into `content`. Returns `out`.
 * Pure function of (grid, opts): deterministic, zero-alloc once `out` has grown.
 * `part` limits it to the edit band (PART_DYN) or to the columns outside it (PART_STATIC; no
 * content there); `append` keeps what `out` already holds (a full chunk = static, then band).
 */
export function meshChunk(grid: ChunkGrid, opts: MeshOptions, out: MeshBuffers, content: ContentList | null, part = PART_ALL, append = false): MeshBuffers {
  if (!append) out.reset();
  if (content) content.count = 0;
  const W = grid.W;
  const vis = grid.vis;
  const c0 = part === PART_DYN ? DYN_X0 + 1 : 1;
  const c1 = part === PART_DYN ? DYN_X1 + 1 : FIELD_COLS;
  for (let r = 1; r <= grid.rows; r++) {
    const y = grid.y0 + r - 1;
    const cavern = y >= opts.cavernTop && y < opts.cavernTop + opts.cavernRows;
    for (let c = c0; c <= c1; c++) {
      const x = c - 1;
      if (part === PART_STATIC && x >= DYN_X0 && x <= DYN_X1) {
        c = DYN_X1 + 1; // skip the band (the loop's c++ lands on DYN_X1 + 2, i.e. x = DYN_X1 + 1)
        continue;
      }
      const i = r * W + c;
      out.ensure(128);
      const v = vis[i];
      if (v === VIS_SOLID) {
        emitSolid(grid, opts, out, i, x, y);
        if (content && (grid.flags[i] & F_DIGGABLE) !== 0) recordSolid(grid, content, i, x, y);
      } else {
        if (y >= 0 && !cavern) emitBackWall(grid, opts, out, i, x, y);
        if (v === VIS_OBJECT && content) recordObject(grid, content, i, x, y);
      }
    }
  }
  return out;
}

function emitSolid(grid: ChunkGrid, opts: MeshOptions, out: MeshBuffers, i: number, x: number, y: number): void {
  const W = grid.W;
  const vis = grid.vis;
  const col = grid.col;
  const sp = grid.special[i];
  const r0 = col[i * 3];
  const g0 = col[i * 3 + 1];
  const b0 = col[i * 3 + 2];
  const phase = sp === SPECIAL.Phase ? phaseOffset(opts.seed, x, y) : -1;
  const x0 = x;
  const x1 = x + 1;
  const yt = -y;
  const yb = -(y + 1);
  const zf = FRONT_Z - BEVEL_DEPTH;

  // ---- front face (shared bevelled template) ----
  const I = BEVEL_INSET;
  // Grass top row: green on top fading into soil.
  let tr = r0;
  let tg = g0;
  let tb = b0;
  if (y === 0 && grid.layer[i] === LAYER.Topsoil) {
    tr = LIN_GRASS[0];
    tg = LIN_GRASS[1];
    tb = LIN_GRASS[2];
  }
  const e = 0.84; // outer ring darkening (bevel edge)
  const i0 = out.vert(x0 + I, yt - I, FRONT_Z, 0, 0, 1, tr, tg, tb, 0, phase);
  const i1 = out.vert(x1 - I, yt - I, FRONT_Z, 0, 0, 1, tr, tg, tb, 0, phase);
  const i2 = out.vert(x1 - I, yb + I, FRONT_Z, 0, 0, 1, r0, g0, b0, 0, phase);
  const i3 = out.vert(x0 + I, yb + I, FRONT_Z, 0, 0, 1, r0, g0, b0, 0, phase);
  const o0 = out.vert(x0, yt, zf, -0.5, 0.5, SQ, tr * e, tg * e, tb * e, 0, phase);
  const o1 = out.vert(x1, yt, zf, 0.5, 0.5, SQ, tr * e, tg * e, tb * e, 0, phase);
  const o2 = out.vert(x1, yb, zf, 0.5, -0.5, SQ, r0 * e, g0 * e, b0 * e, 0, phase);
  const o3 = out.vert(x0, yb, zf, -0.5, -0.5, SQ, r0 * e, g0 * e, b0 * e, 0, phase);
  out.tri(i3, i2, i1);
  out.tri(i3, i1, i0);
  out.tri(i0, i1, o1);
  out.tri(i0, o1, o0);
  out.tri(i1, i2, o2);
  out.tri(i1, o2, o1);
  out.tri(i2, i3, o3);
  out.tri(i2, o3, o2);
  out.tri(i3, i0, o0);
  out.tri(i3, o0, o3);
  out.faces.front++;

  // ---- side faces where the neighbour is air (or an object cell) ----
  const zb = BACK_Z;
  if (vis[i - W] !== VIS_SOLID) {
    // top face (floor of the cell above); grass on the surface row
    let cr = r0;
    let cg = g0;
    let cb = b0;
    if (y === 0 && grid.layer[i] === LAYER.Topsoil) {
      cr = LIN_GRASS_DARK[0];
      cg = LIN_GRASS_DARK[1];
      cb = LIN_GRASS_DARK[2];
    }
    const a = out.vert(x0, yt, zf, 0, 1, 0, cr, cg, cb, 0, phase);
    const b = out.vert(x1, yt, zf, 0, 1, 0, cr, cg, cb, 0, phase);
    const c = out.vert(x1, yt, zb, 0, 1, 0, cr * 0.58, cg * 0.58, cb * 0.58, 0, phase);
    const d = out.vert(x0, yt, zb, 0, 1, 0, cr * 0.58, cg * 0.58, cb * 0.58, 0, phase);
    out.quad(a, b, c, d);
    out.faces.side++;
  }
  if (vis[i + W] !== VIS_SOLID) {
    const k = 0.78;
    const kb = 0.4;
    const a = out.vert(x0, yb, zb, 0, -1, 0, r0 * kb, g0 * kb, b0 * kb, 0, phase);
    const b = out.vert(x1, yb, zb, 0, -1, 0, r0 * kb, g0 * kb, b0 * kb, 0, phase);
    const c = out.vert(x1, yb, zf, 0, -1, 0, r0 * k, g0 * k, b0 * k, 0, phase);
    const d = out.vert(x0, yb, zf, 0, -1, 0, r0 * k, g0 * k, b0 * k, 0, phase);
    out.quad(a, b, c, d);
    out.faces.side++;
  }
  if (vis[i - 1] !== VIS_SOLID) {
    const k = 0.92;
    const kb = 0.48;
    const a = out.vert(x0, yb, zb, -1, 0, 0, r0 * kb, g0 * kb, b0 * kb, 0, phase);
    const b = out.vert(x0, yb, zf, -1, 0, 0, r0 * k, g0 * k, b0 * k, 0, phase);
    const c = out.vert(x0, yt, zf, -1, 0, 0, tr * k, tg * k, tb * k, 0, phase);
    const d = out.vert(x0, yt, zb, -1, 0, 0, tr * kb, tg * kb, tb * kb, 0, phase);
    out.quad(a, b, c, d);
    out.faces.side++;
  }
  if (vis[i + 1] !== VIS_SOLID) {
    const k = 0.92;
    const kb = 0.48;
    const a = out.vert(x1, yb, zf, 1, 0, 0, r0 * k, g0 * k, b0 * k, 0, phase);
    const b = out.vert(x1, yb, zb, 1, 0, 0, r0 * kb, g0 * kb, b0 * kb, 0, phase);
    const c = out.vert(x1, yt, zb, 1, 0, 0, tr * kb, tg * kb, tb * kb, 0, phase);
    const d = out.vert(x1, yt, zf, 1, 0, 0, tr * k, tg * k, tb * k, 0, phase);
    out.quad(a, b, c, d);
    out.faces.side++;
  }

  // Phase blocks turn translucent: give them a back wall to show through.
  if (phase >= 0) emitBackWall(grid, opts, out, i, x, y);

  emitDecals(grid, opts, out, i, x, y);
}

function aoLevel(s1: boolean, s2: boolean, d: boolean): number {
  return s1 && s2 ? 3 : (s1 ? 1 : 0) + (s2 ? 1 : 0) + (d ? 1 : 0);
}

function emitBackWall(grid: ChunkGrid, opts: MeshOptions, out: MeshBuffers, i: number, x: number, y: number): void {
  const W = grid.W;
  const vis = grid.vis;
  const layer = grid.layer[i];
  const l3 = layer * 3;
  const j = 0.86 + 0.24 * hash01(opts.seed, x, y, 0x7c02);
  let r = LIN_BACK[l3] * j;
  let g = LIN_BACK[l3 + 1] * j;
  let b = LIN_BACK[l3 + 2] * j;
  if (grid.room[i] >= 0) {
    r = LIN_PLANK_BACK[0] * j;
    g = LIN_PLANK_BACK[1] * j;
    b = LIN_PLANK_BACK[2] * j;
  }
  const L = vis[i - 1] === VIS_SOLID;
  const R = vis[i + 1] === VIS_SOLID;
  const U = vis[i - W] === VIS_SOLID;
  const D = vis[i + W] === VIS_SOLID;
  const fTL = AO[aoLevel(L, U, vis[i - W - 1] === VIS_SOLID)];
  const fTR = AO[aoLevel(R, U, vis[i - W + 1] === VIS_SOLID)];
  const fBR = AO[aoLevel(R, D, vis[i + W + 1] === VIS_SOLID)];
  const fBL = AO[aoLevel(L, D, vis[i + W - 1] === VIS_SOLID)];
  const z = BACK_Z;
  // Void below Gerald's cavern, outside rooms (their planks stay planks): the starfield shows here,
  // also behind a phased Phase block (Roadmap Phase 3, lane V).
  const sky = layer === LAYER.Void && grid.room[i] < 0 && y >= opts.cavernTop + opts.cavernRows ? SKY_MARK : -1;
  const vBL = out.vert(x, -(y + 1), z, 0, 0, 1, r * fBL, g * fBL, b * fBL, 0, sky);
  const vBR = out.vert(x + 1, -(y + 1), z, 0, 0, 1, r * fBR, g * fBR, b * fBR, 0, sky);
  const vTR = out.vert(x + 1, -y, z, 0, 0, 1, r * fTR, g * fTR, b * fTR, 0, sky);
  const vTL = out.vert(x, -y, z, 0, 0, 1, r * fTL, g * fTL, b * fTL, 0, sky);
  // Flip the diagonal so AO interpolates symmetrically.
  if (fBL + fTR < fBR + fTL) {
    out.tri(vBR, vTR, vTL);
    out.tri(vBR, vTL, vBL);
  } else {
    out.quad(vBL, vBR, vTR, vTL);
  }
  out.faces.back++;

  // Faint glints in Crystal back walls. (The Void's old baked specks are gone: the shader's
  // starfield replaces them, and specks glued to the wall would break its parallax.)
  if (opts.decor && grid.vis[i] !== VIS_SOLID) {
    if (layer === LAYER.Crystal && hash01(opts.seed, x, y, 0x5a50) < 0.3) {
      const sx = x + 0.2 + 0.6 * hash01(opts.seed, x, y, 0x5a51);
      const sy = -(y + 0.2 + 0.6 * hash01(opts.seed, x, y, 0x5a52));
      speck(out, sx, sy, 0.05, z + 0.004, LIN_DECAL[l3], LIN_DECAL[l3 + 1], LIN_DECAL[l3 + 2], 0.8);
    }
  }
}

/** Thin quad from (ax, ay) to (bx, by), width w, facing +z. */
function seg(out: MeshBuffers, ax: number, ay: number, bx: number, by: number, w: number, z: number, r: number, g: number, b: number, glow: number): void {
  let dx = bx - ax;
  let dy = by - ay;
  const len = Math.sqrt(dx * dx + dy * dy) || 1;
  dx /= len;
  dy /= len;
  const px = -dy * w * 0.5;
  const py = dx * w * 0.5;
  const v0 = out.vert(ax - px, ay - py, z, 0, 0, 1, r, g, b, glow, -1);
  const v1 = out.vert(bx - px, by - py, z, 0, 0, 1, r, g, b, glow, -1);
  const v2 = out.vert(bx + px, by + py, z, 0, 0, 1, r, g, b, glow, -1);
  const v3 = out.vert(ax + px, ay + py, z, 0, 0, 1, r, g, b, glow, -1);
  out.quad(v0, v1, v2, v3);
  out.faces.decal++;
}

/** Small diamond speck centred at (cx, cy). */
function speck(out: MeshBuffers, cx: number, cy: number, s: number, z: number, r: number, g: number, b: number, glow: number): void {
  const v0 = out.vert(cx, cy - s, z, 0, 0, 1, r, g, b, glow, -1);
  const v1 = out.vert(cx + s, cy, z, 0, 0, 1, r, g, b, glow, -1);
  const v2 = out.vert(cx, cy + s, z, 0, 0, 1, r, g, b, glow, -1);
  const v3 = out.vert(cx - s, cy, z, 0, 0, 1, r, g, b, glow, -1);
  out.quad(v0, v1, v2, v3);
  out.faces.decal++;
}

function emitDecals(grid: ChunkGrid, opts: MeshOptions, out: MeshBuffers, i: number, x: number, y: number): void {
  const sp = grid.special[i];
  const dig = (grid.flags[i] & F_DIGGABLE) !== 0;
  const cx = x + 0.5;
  const cy = -(y + 0.5);
  const z = FRONT_Z + 0.004;
  const seed = opts.seed;

  if (sp === SPECIAL.Fault && dig) {
    // Glowing crack running toward every neighbour on the same line (SPEC §3.1).
    const f = grid.fault[i];
    let links = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const n = i + dy * grid.W + dx;
        if (grid.fault[n] !== f || f < 0) continue;
        links++;
        const ex = cx + dx * 0.5;
        const ey = cy - dy * 0.5;
        seg(out, cx, cy, ex, ey, 0.2, z, LIN_FAULT_HALO[0] * 0.6, LIN_FAULT_HALO[1] * 0.6, LIN_FAULT_HALO[2] * 0.6, 0.55);
        seg(out, cx, cy, ex, ey, 0.075, z + 0.003, LIN_FAULT[0], LIN_FAULT[1], LIN_FAULT[2], 1);
      }
    if (links === 0) {
      seg(out, cx - 0.42, cy + 0.05, cx + 0.42, cy - 0.05, 0.2, z, LIN_FAULT_HALO[0] * 0.6, LIN_FAULT_HALO[1] * 0.6, LIN_FAULT_HALO[2] * 0.6, 0.55);
      seg(out, cx - 0.42, cy + 0.05, cx + 0.42, cy - 0.05, 0.075, z + 0.003, LIN_FAULT[0], LIN_FAULT[1], LIN_FAULT[2], 1);
    }
    return;
  }
  if (sp === SPECIAL.Gas && dig) {
    for (let k = 0; k < 3; k++) {
      const px = x + 0.22 + 0.56 * hash01(seed, x, y, 0x6a00 + k);
      const py = -(y + 0.22 + 0.56 * hash01(seed, x, y, 0x6a10 + k));
      speck(out, px, py, 0.06 + 0.03 * k, z, LIN_GAS_PORE[0], LIN_GAS_PORE[1], LIN_GAS_PORE[2], 0.75);
    }
    return;
  }
  if (sp === SPECIAL.Frost && dig) {
    seg(out, cx - 0.3, cy + 0.25, cx + 0.05, cy - 0.05, 0.05, z, LIN_FROST[0], LIN_FROST[1], LIN_FROST[2], 0.6);
    seg(out, cx + 0.05, cy - 0.05, cx + 0.32, cy + 0.12, 0.05, z, LIN_FROST[0], LIN_FROST[1], LIN_FROST[2], 0.6);
    return;
  }
  if (sp === SPECIAL.Crystal && dig) {
    const cc = grid.aux[i];
    if (cc >= 0 && cc < 4) {
      const o = cc * 3;
      speck(out, x + 0.25, -(y + 0.3), 0.06, z, LIN_CRYSTAL[o], LIN_CRYSTAL[o + 1], LIN_CRYSTAL[o + 2], 0.9);
      speck(out, x + 0.75, -(y + 0.72), 0.05, z, LIN_CRYSTAL[o], LIN_CRYSTAL[o + 1], LIN_CRYSTAL[o + 2], 0.9);
    }
    return;
  }
  if (sp === SPECIAL.MotherLode) {
    // Roadmap Phase 3: the rock splits around the geode, glowing Mythic pink cracks running out
    // from it to the edges of the block (the geode model itself is a Lode content record).
    const r = LIN_LODE_GLOW[0];
    const g = LIN_LODE_GLOW[1];
    const b = LIN_LODE_GLOW[2];
    for (let k = 0; k < LODE_CRACKS; k++) {
      const a = ((k + 0.35 * hash01(seed, x, y, 0x6c00 + k)) / LODE_CRACKS) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const r0 = 0.3;
      const r1 = 0.47 + 0.03 * hash01(seed, x, y, 0x6c10 + k);
      seg(out, cx + ca * r0, cy + sa * r0, cx + ca * r1, cy + sa * r1, 0.15, z, r * 0.45, g * 0.45, b * 0.45, 0.6);
      seg(out, cx + ca * r0, cy + sa * r0, cx + ca * r1, cy + sa * r1, 0.055, z + 0.003, r, g, b, 1);
    }
    return;
  }
  if (sp === SPECIAL.Chime) {
    // Roadmap Phase 3: note + 1 glowing pips along the bottom (the scale reads without colour) and a
    // thin glowing frame in the note colour.
    const note = grid.aux[i];
    if (note >= 0 && note < 4) {
      const o = note * 3;
      const r = LIN_CHIME[o];
      const g = LIN_CHIME[o + 1];
      const b = LIN_CHIME[o + 2];
      const n = note + 1;
      for (let k = 0; k < n; k++) speck(out, cx + (k - (n - 1) * 0.5) * CHIME_PIP_GAP, -(y + 0.92), 0.05, z, r, g, b, 1);
      seg(out, x + 0.12, -(y + 0.14), x + 0.12, -(y + 0.74), 0.035, z, r, g, b, 0.6);
      seg(out, x + 0.88, -(y + 0.14), x + 0.88, -(y + 0.74), 0.035, z, r, g, b, 0.6);
    }
    return;
  }
  // Phase blocks are glass (shader): a rock decal would float in the ghost's open interior.
  if (sp === SPECIAL.Phase) return;
  if (sp === SPECIAL.RoomWall) {
    // Plank gaps + nails: reads as a built structure, not rock.
    const r = LIN_PLANK_DARK[0];
    const g = LIN_PLANK_DARK[1];
    const b = LIN_PLANK_DARK[2];
    seg(out, x + 0.04, -(y + 0.34), x + 0.96, -(y + 0.34), 0.045, z, r, g, b, 0);
    seg(out, x + 0.04, -(y + 0.67), x + 0.96, -(y + 0.67), 0.045, z, r, g, b, 0);
    speck(out, x + 0.16, -(y + 0.17), 0.03, z, r * 0.6, g * 0.6, b * 0.6, 0);
    speck(out, x + 0.84, -(y + 0.83), 0.03, z, r * 0.6, g * 0.6, b * 0.6, 0);
    return;
  }
  if (!opts.decor || sp === SPECIAL.Bedrock) return;

  const layer = grid.layer[i];
  const pal = LAYER_PALETTES[layer];
  if (hash01(seed, x, y, 0x6b00) >= pal.decalChance) return;
  const l3 = layer * 3;
  const r = LIN_DECAL[l3];
  const g = LIN_DECAL[l3 + 1];
  const b = LIN_DECAL[l3 + 2];
  const h1 = hash01(seed, x, y, 0x6b01);
  const h2 = hash01(seed, x, y, 0x6b02);
  const h3 = hash01(seed, x, y, 0x6b03);
  switch (layer) {
    case LAYER.Topsoil: {
      // pebble
      speck(out, x + 0.25 + 0.5 * h1, -(y + 0.25 + 0.5 * h2), 0.07 + 0.05 * h3, z, r, g, b, 0);
      break;
    }
    case LAYER.Clay: {
      // pale strata line
      const sy = -(y + 0.25 + 0.5 * h1);
      seg(out, x + 0.08, sy, x + 0.92, sy + (h2 - 0.5) * 0.12, 0.05, z, r, g, b, 0);
      break;
    }
    case LAYER.Stone: {
      // dark hairline crack (never glowing, so it can't be mistaken for a fault line)
      const ax = x + 0.2 + 0.2 * h1;
      const ay = -(y + 0.2 + 0.2 * h2);
      seg(out, ax, ay, ax + 0.3, ay - 0.25 - 0.2 * h3, 0.035, z, r, g, b, 0);
      break;
    }
    case LAYER.Basalt:
    case LAYER.Magma: {
      // teal veins / orange magma cracks: a 2-segment polyline across the face
      const ax = x + 0.1;
      const ay = -(y + 0.15 + 0.7 * h1);
      const mx = x + 0.35 + 0.3 * h2;
      const my = -(y + 0.15 + 0.7 * h3);
      const bx = x + 0.9;
      const by = -(y + 0.15 + 0.7 * hash01(seed, x, y, 0x6b04));
      const w = layer === LAYER.Magma ? 0.065 : 0.05;
      seg(out, ax, ay, mx, my, w, z, r, g, b, pal.decalGlow);
      seg(out, mx, my, bx, by, w, z, r, g, b, pal.decalGlow);
      break;
    }
    case LAYER.Crystal: {
      speck(out, x + 0.25 + 0.5 * h1, -(y + 0.25 + 0.5 * h2), 0.05 + 0.03 * h3, z, r, g, b, pal.decalGlow);
      break;
    }
    case LAYER.Void: {
      speck(out, x + 0.2 + 0.6 * h1, -(y + 0.2 + 0.6 * h2), 0.025, z, r, g, b, pal.decalGlow);
      break;
    }
    default:
      break;
  }
}

function recordSolid(grid: ChunkGrid, content: ContentList, i: number, x: number, y: number): void {
  const sp = grid.special[i];
  const ore = grid.ore[i];
  switch (sp) {
    case SPECIAL.Worm:
      content.push(CONTENT.Worm, x, y, 0, 0);
      return;
    case SPECIAL.Pot:
      content.push(CONTENT.Pot, x, y, 0, 0);
      return;
    case SPECIAL.Crystal:
      content.push(CONTENT.Crystal, x, y, grid.aux[i], 0);
      return;
    case SPECIAL.Frost:
      content.push(CONTENT.Frost, x, y, 0, 0);
      return;
    case SPECIAL.FossilEgg:
      content.push(CONTENT.Egg, x, y, 0, 0);
      return;
    case SPECIAL.Find:
      content.push(CONTENT.Find, x, y, grid.aux[i], 0);
      return;
    case SPECIAL.FossilPiece:
      content.push(CONTENT.Bone, x, y, grid.aux[i], 0);
      return;
    case SPECIAL.Chest:
      content.push(CONTENT.Chest, x, y, grid.room[i], 0);
      return;
    case SPECIAL.Gas:
      content.push(CONTENT.Vapour, x, y, 0, 0);
      if (ore >= 0) content.push(CONTENT.Gem, x, y, ore, 0);
      return;
    case SPECIAL.MotherLode:
      // The geode is the payout: never also a gem, whatever ore the generated cell held.
      content.push(CONTENT.Lode, x, y, 0, 0);
      return;
    case SPECIAL.Chime:
      content.push(CONTENT.Chime, x, y, grid.aux[i], 0);
      return;
    case SPECIAL.Bedrock:
      return;
    default:
      if (ore >= 0) content.push(CONTENT.Gem, x, y, ore, 0);
  }
}

function recordObject(grid: ChunkGrid, content: ContentList, i: number, x: number, y: number): void {
  const sp = grid.special[i];
  if (sp === SPECIAL.Chest) content.push(CONTENT.Chest, x, y, grid.room[i], 1);
  else if (sp === SPECIAL.FossilEgg) content.push(CONTENT.Egg, x, y, 0, 1);
  else if (sp === SPECIAL.FossilPiece) content.push(CONTENT.Bone, x, y, grid.aux[i], 1);
}
