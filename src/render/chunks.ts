/**
 * Lane A render: terrain chunk lifecycle (SPEC §18).
 *  - Chunks are BALANCE.perf.chunkRows (16) rows x FIELD_COLS (58) columns.
 *  - Only chunks within ±chunkScreensAround (2) screen heights of the camera exist (+1 chunk of
 *    hysteresis before release so scrolling at a boundary never thrashes).
 *  - Rebuild only on change, and at most `maxBuildsPerFrame` (1) chunk jobs per animation frame
 *    across BOTH paths below (SPEC §18, QA R3-03): changes mark a chunk dirty; the queue builds the
 *    dirty chunk nearest the camera first. A fault chain or gas blast that dirties many cells of one
 *    chunk costs one rebuild. A job is a rebuild, or one slice of a new chunk's first sampling (its
 *    last slice also meshes it).
 *  - Chunk objects (grid cache, content list, mesh, GPU buffers) are pooled; buffers grow, never shrink.
 *  - Idle prefetch (QA R2-16, optional `idle`): chunks more than `prefetchNearRows` beyond the
 *    visible rows are sampled and meshed in the browser's idle time, so the first sampling of a new
 *    band of the world (a layer's fault lines, a room) and the mesh build of a chunk scrolling in
 *    stay out of the frame. QA R3-03: an idle callback (even one forced by its timeout) runs at most
 *    one job, and none when the current frame already ran a chunk job; update() asks for idle time
 *    again on the next frame. Closer chunks still get the in-frame job, nearest first, so a chunk is
 *    never late on screen (tests/a-render-chunks: lift rides at 3 rows per frame with no idle time).
 *  - Edits (dig, ore pulled, Wendy, seams) only touch the diggable columns, so a rebuild re-meshes
 *    only the band of columns those cells can change (DYN_X0..DYN_X1) into the end of the chunk's
 *    buffers; the rest of the chunk (rival lanes, edges) is meshed once per sampling (QA R3-02).
 */
import { BufferAttribute, BufferGeometry, Mesh, Sphere, Vector3, type Material, type Object3D } from 'three';
import { FIELD_COLS } from '../core/field';
import { IDLE_CHUNKS, idleMeter, idleNow, type IdleDeadlineLike, type IdleScheduler } from './idle';
import { ChunkGrid, ContentList, DYN_X0, DYN_X1, MeshBuffers, PART_DYN, PART_STATIC, meshChunk, type CellSampler, type MeshOptions } from './mesher';

export interface ChunkRange {
  k0: number;
  k1: number;
}

/** Chunk index of a row (rows < 0 have no chunk: the sky). */
export function chunkOfRow(y: number, chunkRows: number): number {
  return Math.floor(y / chunkRows);
}

/**
 * Which chunks must exist for a camera centred on `centerRow` showing `screenRows` rows:
 * every chunk overlapping [centerRow - screens*screenRows, centerRow + screens*screenRows].
 * Empty (k1 < k0) when the whole window is above ground.
 */
export function chunkRange(centerRow: number, screenRows: number, screens: number, chunkRows: number, out: ChunkRange): ChunkRange {
  const lo = centerRow - screens * screenRows;
  const hi = centerRow + screens * screenRows;
  out.k0 = Math.max(0, Math.floor(lo / chunkRows));
  out.k1 = hi < 0 ? -1 : Math.floor(hi / chunkRows);
  if (out.k1 < out.k0) out.k1 = out.k0 - 1;
  return out;
}

export class Chunk {
  k = -1;
  y0 = 0;
  readonly grid: ChunkGrid;
  readonly content = new ContentList(192);
  mesh: Mesh;
  /** Next padded grid row still to sample (> grid.lastRow once fully sampled). */
  sampleNext = 0;
  built = false;
  dirty = true;
  /**
   * The columns outside the edit band must be re-meshed too (first build after sampling, world
   * reset, a change outside the band). Otherwise a rebuild re-meshes only the band (QA R3-02).
   */
  fullDirty = true;
  /** Vertices / indices of the static part at the front of the GPU buffers (valid once built). */
  staticV = 0;
  staticI = 0;
  capV = 0;
  capI = 0;

  constructor(rows: number, material: Material) {
    this.grid = new ChunkGrid(rows);
    this.mesh = new Mesh(new BufferGeometry(), material);
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.name = 'chunk';
  }

  get sampled(): boolean {
    return this.sampleNext > this.grid.lastRow;
  }

  /** Point the chunk at rows [y0, y0 + rows) and restart sampling. */
  reset(y0: number, rows: number): void {
    this.y0 = y0;
    this.grid.begin(y0, rows);
    this.sampleNext = this.grid.firstRow;
    this.fullDirty = true;
  }
}

export interface ChunkManagerOptions {
  chunkRows: number;
  screens: number;
  maxBuildsPerFrame: number;
  mesh: MeshOptions;
  /** Rows sampled per frame for chunks that are not on screen yet (default 6 = 3 frames per chunk). */
  sliceRows?: number;
  /** requestIdleCallback-like scheduler for the prefetch of far chunks (QA R2-16); null/absent = frames only. */
  idle?: IdleScheduler | null;
  /** With `idle`: chunks within this many rows beyond the visible rows still get in-frame jobs (default 1 screen). */
  prefetchNearRows?: number;
  /** Roadmap Phase 3 perf: chunks reaching row `skyFromRow` or below draw with this material (the starfield variant). */
  skyMaterial?: Material;
  skyFromRow?: number;
}

/** An idle period needs this much room left (ms) for another chunk job. */
const IDLE_ROOM_MS = 3;

function copyF32(dst: Float32Array, at: number, src: Float32Array, n: number): void {
  for (let i = 0; i < n; i++) dst[at + i] = src[i];
}
function copyU32(dst: Uint32Array, at: number, src: Uint32Array, n: number): void {
  for (let i = 0; i < n; i++) dst[at + i] = src[i];
}

/** A change in column x alters only the edit band (cells x-1..x+1 all inside DYN_X0..DYN_X1). */
function bandOnly(x: number): boolean {
  return x > DYN_X0 && x < DYN_X1;
}

/**
 * Flag array elements [start, start + count) for upload (a fresh buffer uploads whole on first use
 * anyway). Ranges still waiting are kept (three.js clears them once uploaded): a band rebuild right
 * after a full build must not drop the full build's upload, e.g. an idle-time build of a chunk that
 * stays off screen until later (QA R3-02). The pending list is merged into one span past 4 entries.
 */
function markRange(a: BufferAttribute, start: number, count: number): void {
  if (count <= 0) return;
  const r = a.updateRanges;
  if (r.length >= 4) {
    let lo = start;
    let hi = start + count;
    for (let i = 0; i < r.length; i++) {
      if (r[i].start < lo) lo = r[i].start;
      if (r[i].start + r[i].count > hi) hi = r[i].start + r[i].count;
    }
    a.clearUpdateRanges();
    a.addUpdateRange(lo, hi - lo);
  } else a.addUpdateRange(start, count);
  a.needsUpdate = true;
}

export class ChunkManager {
  readonly active: Chunk[] = [];
  private readonly pool: Chunk[] = [];
  private readonly buffers = new MeshBuffers(20000);
  private readonly range: ChunkRange = { k0: 0, k1: -1 };
  readonly opts: ChunkManagerOptions;
  /** Total builds since creation (tests / stats). */
  builds = 0;
  /** Builds done by the last update() call. */
  lastBuilds = 0;
  /** Bumps whenever the set of content records may have changed (chunk built or released). */
  contentVersion = 0;
  /** Chunk jobs done in idle time (QA R2-16; tests / stats). */
  idleJobs = 0;
  /** Rebuilds that re-meshed only the edit band (QA R3-02; tests / stats). */
  bandBuilds = 0;
  /**
   * Chunk jobs (both paths) since the last update() call, i.e. in this animation frame: update()
   * resets it, in-frame and idle jobs add to it, and neither runs once it reaches
   * maxBuildsPerFrame (QA R3-03).
   */
  frameJobs = 0;
  private idleQueued = false;
  private lastCenter = 0;
  private lastScreenRows = 1;

  constructor(
    private readonly parent: Object3D,
    private readonly material: Material,
    private readonly sampler: CellSampler,
    opts: ChunkManagerOptions,
  ) {
    this.opts = opts;
  }

  /**
   * Idle prefetch (QA R3-03): at most one chunk job per idle callback, also when it timed out, and
   * none when this frame already ran its chunk job. Without a job the next update() asks again
   * (one request per frame at most), so a page with no frames asks for nothing.
   */
  private readonly idleRun = (d: IdleDeadlineLike): void => {
    this.idleQueued = false;
    if (this.frameJobs >= this.opts.maxBuildsPerFrame) return;
    if (!d.didTimeout && d.timeRemaining() < IDLE_ROOM_MS) return;
    const c = this.nearestDirty(this.lastCenter, this.lastScreenRows, false);
    if (!c) return;
    const t0 = idleNow();
    this.job(c, this.lastCenter, this.lastScreenRows);
    this.frameJobs++;
    this.idleJobs++;
    idleMeter.record(IDLE_CHUNKS, idleNow() - t0);
  };

  private kickIdle(): void {
    const idle = this.opts.idle;
    if (!idle || this.idleQueued) return;
    this.idleQueued = true;
    idle(this.idleRun);
  }

  /**
   * In-frame jobs go to chunks near the view. With idle prefetch, a chunk more than
   * prefetchNearRows beyond the visible rows waits for idle time instead.
   */
  private inFrame(c: Chunk, centerRow: number, screenRows: number): boolean {
    if (!this.opts.idle) return true;
    const near = this.opts.prefetchNearRows ?? screenRows;
    const top = centerRow - screenRows * 0.5 - near;
    const bottom = centerRow + screenRows * 0.5 + near;
    return c.y0 <= bottom && c.y0 + this.opts.chunkRows - 1 >= top;
  }

  /** The dirty chunk nearest the camera (only in-frame candidates when `frameOnly`). */
  private nearestDirty(centerRow: number, screenRows: number, frameOnly: boolean): Chunk | null {
    const rows = this.opts.chunkRows;
    let best: Chunk | null = null;
    let bestD = Infinity;
    for (let i = 0; i < this.active.length; i++) {
      const c = this.active[i];
      if (!c.dirty) continue;
      if (frameOnly && !this.inFrame(c, centerRow, screenRows)) continue;
      const d = Math.abs(c.y0 + rows * 0.5 - centerRow);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  get count(): number {
    return this.active.length;
  }

  /** Dirty chunks waiting for a build. */
  get pending(): number {
    let n = 0;
    for (let i = 0; i < this.active.length; i++) if (this.active[i].dirty) n++;
    return n;
  }

  find(k: number): Chunk | null {
    for (let i = 0; i < this.active.length; i++) if (this.active[i].k === k) return this.active[i];
    return null;
  }

  /**
   * The special of cell (x, y) as last sampled by the chunk holding row y, or -1 when no sampled
   * chunk holds it (Roadmap Phase 3: crack overlays skip temple chimes). Reads the cache only.
   */
  specialAt(x: number, y: number): number {
    const rows = this.opts.chunkRows;
    for (let i = 0; i < this.active.length; i++) {
      const c = this.active[i];
      if (y < c.y0 || y >= c.y0 + rows) continue;
      if (c.sampleNext <= y || !c.grid.covers(x, y)) return -1; // row not sampled (yet, or again)
      return c.grid.special[c.grid.index(x, y)];
    }
    return -1;
  }

  /**
   * Per frame: keep the chunk window around `centerRow`, then do at most maxBuildsPerFrame chunk jobs
   * (nearest dirty chunk first). A job is a rebuild, or for a chunk that is not on screen yet one slice
   * of its first sampling (the last slice also meshes it). Returns the number of jobs done.
   */
  update(centerRow: number, screenRows: number): number {
    // A new animation frame: its chunk-job budget starts again (QA R3-03).
    this.frameJobs = 0;
    const rows = this.opts.chunkRows;
    const r = chunkRange(centerRow, screenRows, this.opts.screens, rows, this.range);
    // Release chunks outside the window (+1 chunk hysteresis).
    for (let i = this.active.length - 1; i >= 0; i--) {
      const c = this.active[i];
      if (c.k < r.k0 - 1 || c.k > r.k1 + 1) {
        c.mesh.visible = false;
        this.parent.remove(c.mesh);
        const last = this.active.length - 1;
        this.active[i] = this.active[last];
        this.active.length = last;
        this.pool.push(c);
        this.contentVersion++;
      }
    }
    // Acquire missing chunks.
    for (let k = r.k0; k <= r.k1; k++) {
      if (this.find(k)) continue;
      const c = this.pool.length > 0 ? (this.pool.pop() as Chunk) : new Chunk(rows, this.material);
      c.k = k;
      c.reset(k * rows, rows);
      // Only chunks that reach the Void's sky rows pay for the starfield shader.
      const sky = this.opts.skyMaterial;
      c.mesh.material = sky && (k + 1) * rows > (this.opts.skyFromRow ?? Infinity) ? sky : this.material;
      c.built = false;
      c.dirty = true;
      c.content.count = 0;
      c.mesh.visible = false;
      this.parent.add(c.mesh);
      this.active.push(c);
    }
    // Build queue: nearest dirty chunk to the camera first (far chunks wait for idle time).
    this.lastCenter = centerRow;
    this.lastScreenRows = screenRows;
    let done = 0;
    while (this.frameJobs < this.opts.maxBuildsPerFrame) {
      const best = this.nearestDirty(centerRow, screenRows, true);
      if (!best) break;
      this.job(best, centerRow, screenRows);
      this.frameJobs++;
      done++;
    }
    if (this.opts.idle && this.nearestDirty(centerRow, screenRows, false)) this.kickIdle();
    this.lastBuilds = done;
    return done;
  }

  /**
   * A cell changed (break, ore pulled): re-sample it in every chunk grid that covers it. A change in
   * a diggable column only alters the edit band, so the rebuild re-meshes just that band.
   */
  cellChanged(x: number, y: number): void {
    const outside = !bandOnly(x);
    for (let i = 0; i < this.active.length; i++) {
      const c = this.active[i];
      if (c.grid.resampleCell(this.sampler, x, y, this.opts.mesh.seed)) {
        c.dirty = true;
        if (outside) c.fullDirty = true;
      }
    }
  }

  /** Everything may have changed (world reset, load, rebirth): re-sample and rebuild all. */
  invalidateAll(): void {
    for (let i = 0; i < this.active.length; i++) {
      const c = this.active[i];
      c.sampleNext = c.grid.firstRow;
      c.dirty = true;
      c.fullDirty = true;
    }
  }

  /**
   * Re-sample the cells of columns [x0, x1] x rows [y0, y1] that existing chunks cover and dirty
   * the chunks where something changed. For world changes that emit no event (P2 wall seams mined
   * out as rivals pass); a crew crossing rows with no seam costs no rebuild (QA R2-16).
   */
  resampleRect(x0: number, x1: number, y0: number, y1: number): void {
    const rows = this.opts.chunkRows;
    const seed = this.opts.mesh.seed;
    for (let i = 0; i < this.active.length; i++) {
      const c = this.active[i];
      const lo = Math.max(y0, c.y0 - 1);
      const hi = Math.min(y1, c.y0 + rows);
      if (lo > hi) continue;
      let changed = false;
      for (let y = lo; y <= hi; y++)
        for (let x = x0; x <= x1; x++)
          if (c.grid.resampleCellIfChanged(this.sampler, x, y, seed)) {
            changed = true;
            if (!bandOnly(x)) c.fullDirty = true;
          }
      if (changed) c.dirty = true;
    }
  }

  /** Rebuild (without re-sampling) chunks overlapping rows [y0, y1]. */
  dirtyRows(y0: number, y1: number): void {
    const rows = this.opts.chunkRows;
    for (let i = 0; i < this.active.length; i++) {
      const c = this.active[i];
      if (c.y0 <= y1 && c.y0 + rows - 1 >= y0) {
        c.dirty = true;
        c.fullDirty = true;
      }
    }
  }

  setSeed(seed: number): void {
    if (this.opts.mesh.seed === seed) return;
    this.opts.mesh.seed = seed;
    this.invalidateAll();
  }

  private job(c: Chunk, centerRow: number, screenRows: number): void {
    if (!c.sampled) {
      const g = c.grid;
      const rows = this.opts.chunkRows;
      // On (or about to be on) screen: sample everything now. Otherwise spread it over frames.
      const top = centerRow - screenRows * 0.5 - 2;
      const bottom = centerRow + screenRows * 0.5 + 2;
      const urgent = c.y0 <= bottom && c.y0 + rows - 1 >= top;
      const end = urgent ? g.lastRow : Math.min(g.lastRow, c.sampleNext + (this.opts.sliceRows ?? 6) - 1);
      g.sampleRange(this.sampler, this.opts.mesh.seed, c.sampleNext, end);
      c.sampleNext = end + 1;
      if (!c.sampled) return;
    }
    this.build(c);
  }

  /**
   * Mesh and upload a chunk. QA R3-02: when only the edit band changed, re-mesh just that band into
   * the buffers after the static part (its indices offset past the static vertices) and upload only
   * that range; the result is the same geometry as a full build. A full build meshes the static
   * columns first, then the band, so the band always sits at the end of the buffers.
   */
  private build(c: Chunk): void {
    const b = this.buffers;
    const mesh = this.opts.mesh;
    let total = 0;
    let band = false;
    if (c.built && !c.fullDirty) {
      b.reset();
      b.base = c.staticV;
      meshChunk(c.grid, mesh, b, c.content, PART_DYN, true);
      if (c.staticV + b.vCount <= c.capV && c.staticI + b.iCount <= c.capI) {
        this.upload(c, b, c.staticV, c.staticI);
        total = c.staticI + b.iCount;
        band = true;
      }
    }
    if (band) this.bandBuilds++;
    else {
      b.reset();
      meshChunk(c.grid, mesh, b, null, PART_STATIC);
      const sv = b.vCount;
      const si = b.iCount;
      meshChunk(c.grid, mesh, b, c.content, PART_DYN, true);
      this.upload(c, b, 0, 0);
      c.staticV = sv;
      c.staticI = si;
      c.fullDirty = false;
      total = b.iCount;
    }
    c.built = true;
    c.dirty = false;
    c.mesh.visible = total > 0;
    this.builds++;
    this.contentVersion++;
  }

  /** Copy `b` into the chunk's buffers at vertex `vAt` / index `iAt` (0, 0 = a full build). */
  private upload(c: Chunk, b: MeshBuffers, vAt: number, iAt: number): void {
    const nv = b.vCount;
    const ni = b.iCount;
    let g = c.mesh.geometry as BufferGeometry;
    if (vAt === 0 && iAt === 0 && (nv > c.capV || ni > c.capI)) {
      // Grow (rounded up so small edits never reallocate).
      const capV = Math.ceil((nv * 1.2 + 1) / 2048) * 2048;
      const capI = Math.ceil((ni * 1.2 + 1) / 4096) * 4096;
      g.dispose();
      g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(new Float32Array(capV * 3), 3));
      g.setAttribute('normal', new BufferAttribute(new Float32Array(capV * 3), 3));
      g.setAttribute('color', new BufferAttribute(new Float32Array(capV * 3), 3));
      g.setAttribute('aGlow', new BufferAttribute(new Float32Array(capV), 1));
      g.setAttribute('aPhase', new BufferAttribute(new Float32Array(capV), 1));
      g.setIndex(new BufferAttribute(new Uint32Array(capI), 1));
      g.boundingSphere = new Sphere(new Vector3(), 1);
      c.mesh.geometry = g;
      c.capV = capV;
      c.capI = capI;
    }
    const pos = g.getAttribute('position') as BufferAttribute;
    const nor = g.getAttribute('normal') as BufferAttribute;
    const col = g.getAttribute('color') as BufferAttribute;
    const glow = g.getAttribute('aGlow') as BufferAttribute;
    const phase = g.getAttribute('aPhase') as BufferAttribute;
    const idx = g.getIndex() as BufferAttribute;
    copyF32(pos.array as Float32Array, vAt * 3, b.pos, nv * 3);
    copyF32(nor.array as Float32Array, vAt * 3, b.nor, nv * 3);
    copyF32(col.array as Float32Array, vAt * 3, b.col, nv * 3);
    copyF32(glow.array as Float32Array, vAt, b.glow, nv);
    copyF32(phase.array as Float32Array, vAt, b.phase, nv);
    copyU32(idx.array as Uint32Array, iAt, b.idx, ni);
    // Upload only the part that was written (QA R1-11: a rebuild used to send every attribute's
    // full capacity to the GPU; QA R3-02: a band rebuild sends only the band).
    markRange(pos, vAt * 3, nv * 3);
    markRange(nor, vAt * 3, nv * 3);
    markRange(col, vAt * 3, nv * 3);
    markRange(glow, vAt, nv);
    markRange(phase, vAt, nv);
    markRange(idx, iAt, ni);
    g.setDrawRange(0, iAt + ni);
    const s = g.boundingSphere as Sphere;
    const half = this.opts.chunkRows * 0.5;
    s.center.set(FIELD_COLS * 0.5, -(c.y0 + half), 0);
    s.radius = Math.sqrt(FIELD_COLS * FIELD_COLS * 0.25 + half * half + 1);
  }

  /** Free every chunk mesh and GPU buffer. */
  dispose(): void {
    for (let i = 0; i < this.active.length; i++) {
      this.parent.remove(this.active[i].mesh);
      this.active[i].mesh.geometry.dispose();
    }
    for (let i = 0; i < this.pool.length; i++) this.pool[i].mesh.geometry.dispose();
    this.active.length = 0;
    this.pool.length = 0;
  }
}
