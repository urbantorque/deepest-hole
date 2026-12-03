/**
 * Lane F (Roadmap Phase 4): each Weird Find in the rock shows its own model (CUT_CORNERS
 * "Simplified or faked" row 2). The model is the Museum's mini model for the find
 * (src/museum/models.ts buildFindModel, the same one on the lawn plinths), re-centred, scaled to
 * about half a cell, tumbled a little and sat in a hole: a dent of darker rock (its back half sunk
 * in the rock) whose near lip hides its base, so it reads as "something buried here", ringed in the
 * find's tier colour so it reads as a find and never as ore. Models made to be seen from above on
 * the lawn (sundial, black hole, map) are turned to face the camera first.
 *
 * Cost model:
 *  - One geometry per find id, built once on first need (when its chunk is loaded, about two
 *    screens ahead of the camera, in idle time) and cached for the session: model + dent + ring +
 *    lip merged, with a per-vertex aFx (glow, glint) so the model and its ring glow differently in
 *    ONE draw call.
 *  - A small pool of InstancedMesh (count 1) on the shared content material: same GPU program as
 *    the gems (instancing + instance colour + vertex colours), so no new shader program and no
 *    per-pixel cost added to any shared material. Only finds within the camera's rows get a mesh:
 *    one draw call per find on screen, none for finds off screen (the old shared mesh drew every
 *    find in the loaded chunks).
 *  - Per frame: a slot check over the few find records (no allocation) and, with motion on, one
 *    matrix compose per find on screen (the peek is the mesh matrix, a uniform: no buffer upload).
 */
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  Euler,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix3,
  Matrix4,
  Quaternion,
  Vector3,
  type Material,
} from 'three';
import { GeoBuilder, xf } from '../characters/geo';
import { BALANCE } from '../config/balance';
import { FINDS } from '../content/finds';
import { DIG_MAX_X, DIG_MIN_X } from '../core/field';
import { RARITY_COLORS } from '../core/ids';
import { hash01 } from '../core/rng';
import { buildFindModel } from '../museum/models';
import { FRONT_Z } from './mesher';
import { LAYER_PALETTES } from './palette';

const TAU = Math.PI * 2;
/** Find records kept per refresh (one per find id in a field, plus room to spare). */
export const FIND_RECORD_CAP = 48;
/** Render-only debug pins (__dh.findsHere). */
export const FIND_PIN_CAP = 8;
/** The dent: the layer's rock mixed toward its dug back wall, this much at the centre and at the rim. */
const DENT_IN = 0.6;
const DENT_RIM = 0.3;
/** The ring: the find's tier colour washed toward warm white (as the old find glow). */
const RING_WASH = 0.4;
const WARM_WHITE = 0xfff1d6;

const _p = new Vector3();
const _s = new Vector3();
const _e = new Euler();
const _q = new Quaternion();

/**
 * Models built to be seen from above on the lawn that read edge-on from the front: turned to face
 * the camera first (x rotation, radians): the sundial's dial, the black hole's disc, the map.
 */
const FACE: Readonly<Record<string, number>> = { sundial: 1.2, blackhole: -0.92, map: 1.5 };

/** Per-find tumble in the rock (radians), fixed per id so a find always lies the same way. */
function tumble(id: number, out: Euler): Euler {
  const a = hash01(0x51f1, id, 3, 0x7100);
  const b = hash01(0x51f1, id, 5, 0x7101);
  const c = hash01(0x51f1, id, 7, 0x7102);
  return out.set(BALANCE.findArt.lean + (a - 0.5) * 0.2, (b - 0.5) * 0.7, (c - 0.5) * 0.8);
}

/** The ring colour (sRGB hex for the builder): the tier colour washed toward warm white. */
function ringHex(tier: number): number {
  const t = Math.max(0, Math.min(6, tier));
  return new Color(RARITY_COLORS[t] ?? 0xb8bcc4).lerp(new Color(WARM_WHITE), RING_WASH).getHex();
}

/** sRGB hex between a and b (build time only). */
function mixHex(a: number, b: number, t: number): number {
  return new Color(a).lerp(new Color(b), Math.max(0, Math.min(1, t))).getHex();
}

/**
 * The rock look of find `id` (unit: cells; origin = model centre; +z toward the camera; the rock
 * face is at z = -embed). Build time only: allocates freely.
 */
export function buildFindRockGeometry(id: number): BufferGeometry {
  const A = BALANCE.findArt;
  const def = FINDS[id >= 0 && id < FINDS.length ? id : 0];
  // 1. The Museum model, standing at the origin (its own scale ~0.3).
  const mb = new GeoBuilder();
  buildFindModel(mb, def.icon, def.tier, 0, 0, 0, 1);
  const mg = mb.build();
  const pos = mg.getAttribute('position').array as Float32Array;
  const nor = mg.getAttribute('normal').array as Float32Array;
  const col = mg.getAttribute('color').array as Float32Array;
  const nm = pos.length / 3;
  // 2. Centre it, tumble it, fit its front view to `fit`, centre again (so half its depth is buried).
  const box = mg.boundingBox!;
  const c = box.getCenter(new Vector3());
  const rot = new Matrix4().makeRotationFromEuler(tumble(id, new Euler())).multiply(new Matrix4().makeRotationX(FACE[def.icon] ?? 0));
  const m = rot.clone().multiply(new Matrix4().makeTranslation(-c.x, -c.y, -c.z));
  const n3 = new Matrix3().getNormalMatrix(rot);
  const v = new Vector3();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (let i = 0; i < nm; i++) {
    v.fromArray(pos, i * 3).applyMatrix4(m).toArray(pos, i * 3);
    if (v.x < x0) x0 = v.x;
    if (v.x > x1) x1 = v.x;
    if (v.y < y0) y0 = v.y;
    if (v.y > y1) y1 = v.y;
    if (v.z < z0) z0 = v.z;
    if (v.z > z1) z1 = v.z;
    v.fromArray(nor, i * 3).applyMatrix3(n3).normalize().toArray(nor, i * 3);
  }
  const s = A.fit / Math.max(1e-3, x1 - x0, y1 - y0);
  const ox = (x0 + x1) * 0.5;
  const oy = (y0 + y1) * 0.5;
  const oz = (z0 + z1) * 0.5;
  for (let i = 0; i < nm; i++) {
    pos[i * 3] = (pos[i * 3] - ox) * s;
    pos[i * 3 + 1] = (pos[i * 3 + 1] - oy) * s;
    pos[i * 3 + 2] = (pos[i * 3 + 2] - oz) * s;
  }
  // 3. The dent (just in front of the rock face, hiding the buried back half; a find's tier is its
  // band's layer) and the tier ring around it.
  const face = -A.embed;
  const hb = new GeoBuilder();
  const r = A.dent;
  const pal = LAYER_PALETTES[Math.max(0, Math.min(LAYER_PALETTES.length - 1, def.tier))];
  const dentIn = mixHex(pal.rockA, pal.back, DENT_IN);
  const dentRim = mixHex(pal.rockA, pal.back, DENT_RIM);
  hb.add(new CircleGeometry(r, 18), xf(0, 0, face + 0.004), dentIn, (px, py) => mixHex(dentIn, dentRim, Math.hypot(px, py) / r));
  const nDent = hb.vertexCount;
  hb.torus(A.ring.radius, A.ring.tube, 3, 20, TAU, xf(0, 0, face + 0.008), ringHex(def.tier));
  const nRing = hb.vertexCount;
  // The hole's near lip, in front of the model's base: from the front this is what makes the find
  // read as buried in the hole rather than stuck on the rock.
  const L = A.lip;
  if (L.top > -r) {
    let zMax = face;
    for (let i = 0; i < nm; i++) if (pos[i * 3 + 1] < L.top + L.arc && pos[i * 3 + 2] > zMax) zMax = pos[i * 3 + 2];
    hb.add(lipGeometry(r, L.top, L.arc, 10), xf(0, 0, zMax + 0.01), mixHex(pal.rockA, pal.back, L.shade));
  }
  const hg = hb.build();
  const nh = hg.getAttribute('position').count;
  // 4. Merge, with per-vertex aFx: the model glows a little, the ring glows and twinkles.
  const n = nm + nh;
  const P = new Float32Array(n * 3);
  const N = new Float32Array(n * 3);
  const C = new Float32Array(n * 3);
  const F = new Float32Array(n * 2);
  P.set(pos, 0);
  N.set(nor, 0);
  C.set(col, 0);
  P.set(hg.getAttribute('position').array as Float32Array, nm * 3);
  N.set(hg.getAttribute('normal').array as Float32Array, nm * 3);
  C.set(hg.getAttribute('color').array as Float32Array, nm * 3);
  const G = A.glow;
  for (let i = 0; i < n; i++) {
    const ring = i >= nm + nDent && i < nm + nRing;
    const model = i < nm;
    F[i * 2] = model ? G.model : ring ? G.ring : 0;
    F[i * 2 + 1] = model ? G.modelGlint : ring ? G.ringGlint : 0;
  }
  mg.dispose();
  hg.dispose();
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('normal', new BufferAttribute(N, 3));
  g.setAttribute('color', new BufferAttribute(C, 3));
  g.setAttribute('aFx', new BufferAttribute(F, 2));
  /** Vertices of the model part (first), then of the dent, the ring and the lip. */
  g.userData.modelVertices = nm;
  g.userData.parts = { model: nm, dent: nDent, ring: nRing - nDent, lip: nh - nRing };
  g.computeBoundingSphere();
  return g;
}

/**
 * The lip: the part of a disc of radius r below a gentle arc (top at y = top + arc in the middle,
 * top at the sides), facing +z. Build time only.
 */
function lipGeometry(r: number, top: number, arc: number, n: number): BufferGeometry {
  const xa = Math.sqrt(Math.max(0, r * r - top * top));
  const p: number[] = [];
  const nrm: number[] = [];
  for (let k = 0; k < n; k++) {
    const xs = [-xa + (2 * xa * k) / n, -xa + (2 * xa * (k + 1)) / n];
    const yb = xs.map((x) => -Math.sqrt(Math.max(0, r * r - x * x)));
    const yt = xs.map((x) => top + arc * (1 - (x / xa) * (x / xa)));
    p.push(xs[0], yb[0], 0, xs[1], yb[1], 0, xs[1], yt[1], 0, xs[0], yb[0], 0, xs[1], yt[1], 0, xs[0], yt[0], 0);
  }
  for (let i = 0; i < p.length / 3; i++) nrm.push(0, 0, 1);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  return g;
}

/** A one-triangle stand-in so the pooled meshes compile the content program before any find shows. */
function placeholderGeometry(): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
  g.setAttribute('color', new BufferAttribute(new Float32Array(9).fill(1), 3));
  g.setAttribute('aFx', new BufferAttribute(new Float32Array(6), 2));
  return g;
}

/** The cell being dug (PlayerApi.digTarget). */
export interface FindDigTarget {
  x: number;
  y: number;
  progress: number;
}

/**
 * The Weird Finds in the rock: records from the content refresh (ContentLayer), a geometry cache
 * per find id and a small pool of meshes for the finds on screen.
 */
export class FindModels {
  readonly group = new Group();
  /** The pool (index = slot). Hidden while free. */
  readonly meshes: InstancedMesh[] = [];
  /** Geometries built so far (each once per session). */
  built = 0;
  /** Finds drawn in the last slot check (= draw calls), their triangles, and finds on screen left without a mesh (pool full). */
  drawn = 0;
  triangles = 0;
  dropped = 0;
  /**
   * Idle-time builder (renderer: IdleJobs): a find whose chunk loads gets its geometry built in the
   * browser's idle time, well before it scrolls into view. Null: built in the refresh. A find that
   * reaches the screen before its job ran is built then (about 0.3 to 1 ms).
   */
  idle: ((job: () => void) => void) | null = null;

  private readonly cache: (BufferGeometry | null)[] = [];
  private readonly queued = new Uint8Array(FINDS.length);
  /** One build job per find id, created on first need (never per frame). */
  private readonly jobs: ((() => void) | null)[] = [];
  private readonly placeholder = placeholderGeometry();
  private readonly cap: number;
  // Records from the last content refresh, then debug pins.
  private recN = 0;
  private readonly recX = new Int16Array(FIND_RECORD_CAP);
  private readonly recY = new Int32Array(FIND_RECORD_CAP);
  private readonly recId = new Int16Array(FIND_RECORD_CAP);
  private pinN = 0;
  private readonly pinX = new Int16Array(FIND_PIN_CAP);
  private readonly pinY = new Int32Array(FIND_PIN_CAP);
  private readonly pinId = new Int16Array(FIND_PIN_CAP);
  private pinSolid: ((x: number, y: number) => boolean) | null = null;
  // Slots.
  private readonly slotKey: Int32Array;
  private readonly slotX: Int32Array;
  private readonly slotY: Int32Array;
  private readonly slotPx: Float32Array;
  private readonly slotPy: Float32Array;
  private readonly slotPhase: Float32Array;
  private readonly seen: Uint8Array;
  private readonly need: Int16Array;
  // The view (world units, from the camera rig) and the frame state the matrices use.
  private cx = 0;
  private cy = 0;
  private hw = Infinity;
  private hh = Infinity;
  private t = 0;
  private motion = true;
  private digX = -1;
  private digY = -1;
  private digP = 0;
  private seed = 1;

  constructor(material: Material, pool: number = BALANCE.findArt.pool) {
    this.group.name = 'finds';
    this.cap = Math.max(1, Math.floor(pool));
    const k = this.cap;
    this.slotKey = new Int32Array(k).fill(-1);
    this.slotX = new Int32Array(k);
    this.slotY = new Int32Array(k);
    this.slotPx = new Float32Array(k);
    this.slotPy = new Float32Array(k);
    this.slotPhase = new Float32Array(k);
    this.seen = new Uint8Array(k);
    this.need = new Int16Array(FIND_RECORD_CAP + FIND_PIN_CAP);
    for (let i = 0; i < FINDS.length; i++) {
      this.cache.push(null);
      this.jobs.push(null);
    }
    for (let s = 0; s < k; s++) {
      const m = new InstancedMesh(this.placeholder, material, 1);
      // Instance colour (white) keeps the gems' exact program (USE_INSTANCING_COLOR).
      m.instanceColor = new InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
      m.count = 1;
      m.visible = false;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.name = 'find-model-' + s;
      this.meshes.push(m);
      this.group.add(m);
    }
  }

  /** Pool size. */
  get poolSize(): number {
    return this.cap;
  }

  /** Find records from the last refresh (pins not included). */
  get records(): number {
    return this.recN;
  }

  /** Is find `id`'s geometry built? */
  hasGeometry(id: number): boolean {
    return id >= 0 && id < this.cache.length && this.cache[id] !== null;
  }

  /** Find `id`'s rock geometry, built on first need and cached. */
  geometry(id: number): BufferGeometry {
    const i = id >= 0 && id < this.cache.length ? id : 0;
    let g = this.cache[i];
    if (!g) {
      g = buildFindRockGeometry(i);
      this.cache[i] = g;
      this.built++;
    }
    return g;
  }

  // ---- content refresh (ContentLayer.refresh) ----

  begin(seed: number): void {
    this.recN = 0;
    this.seed = seed;
  }

  /** A find embedded in the rock at cell (x, y). */
  add(x: number, y: number, id: number): void {
    if (id < 0 || id >= FINDS.length || this.recN >= FIND_RECORD_CAP) return;
    const i = this.recN++;
    this.recX[i] = x;
    this.recY[i] = y;
    this.recId[i] = id;
  }

  /** After a refresh: queue the new finds' geometries (first need) and re-check the slots now. */
  end(): void {
    for (let i = 0; i < this.recN; i++) {
      const id = this.recId[i];
      if (this.cache[id] || this.queued[id]) continue;
      if (!this.idle) {
        this.geometry(id);
        continue;
      }
      this.queued[id] = 1;
      let job = this.jobs[id];
      if (!job) {
        job = () => {
          this.queued[id] = 0;
          this.geometry(id);
        };
        this.jobs[id] = job;
      }
      this.idle(job);
    }
    if (this.pinN > 0 && this.pinSolid) {
      // A dug pin cell drops its pin (render-only previews follow the world).
      let k = 0;
      for (let i = 0; i < this.pinN; i++) {
        if (!this.pinSolid(this.pinX[i], this.pinY[i])) continue;
        this.pinX[k] = this.pinX[i];
        this.pinY[k] = this.pinY[i];
        this.pinId[k] = this.pinId[i];
        k++;
      }
      this.pinN = k;
    }
    this.assign();
  }

  // ---- per frame (renderer [P4-F frame]) ----

  /**
   * Camera centre (world), half the visible columns and rows, render seconds, motion on/off
   * (prefers-reduced-motion) and the cell being dug. Zero allocation.
   */
  update(t: number, cx: number, cy: number, halfW: number, halfH: number, motion: boolean, dig: FindDigTarget | null): void {
    this.cx = cx;
    this.cy = cy;
    this.hw = halfW;
    this.hh = halfH;
    this.t = t;
    const wasMotion = this.motion;
    this.motion = motion;
    if (dig) {
      this.digX = dig.x;
      this.digY = dig.y;
      this.digP = dig.progress > 0 ? dig.progress : 0;
    } else {
      this.digX = -1;
      this.digY = -1;
      this.digP = 0;
    }
    if (this.recN + this.pinN === 0 && this.drawn === 0) return;
    this.assign();
    // Reduced motion: matrices stay as placed (one recompose when motion turns off).
    if (!motion && !wasMotion) return;
    for (let s = 0; s < this.cap; s++) if (this.slotKey[s] >= 0) this.compose(s);
  }

  private inView(x: number, y: number): boolean {
    const m = BALANCE.findArt.margin;
    return Math.abs(x + 0.5 - this.cx) <= this.hw + m && Math.abs(-(y + 0.5) - this.cy) <= this.hh + m;
  }

  /** Give every find on screen a mesh (keeping the ones it has), free the rest. Zero allocation. */
  private assign(): void {
    const cap = this.cap;
    const seen = this.seen;
    seen.fill(0);
    let needN = 0;
    const total = this.recN + this.pinN;
    for (let i = 0; i < total; i++) {
      const pin = i >= this.recN;
      const j = pin ? i - this.recN : i;
      const x = pin ? this.pinX[j] : this.recX[j];
      const y = pin ? this.pinY[j] : this.recY[j];
      if (!this.inView(x, y)) continue;
      const id = pin ? this.pinId[j] : this.recId[j];
      const key = (y * 64 + x) * 64 + id;
      let s = 0;
      while (s < cap && this.slotKey[s] !== key) s++;
      if (s < cap) seen[s] = 1;
      else this.need[needN++] = i;
    }
    for (let s = 0; s < cap; s++) {
      if (seen[s] || this.slotKey[s] < 0) continue;
      this.slotKey[s] = -1;
      this.meshes[s].visible = false;
    }
    let dropped = 0;
    let s = 0;
    for (let k = 0; k < needN; k++) {
      while (s < cap && this.slotKey[s] >= 0) s++;
      if (s >= cap) {
        dropped = needN - k;
        break;
      }
      const i = this.need[k];
      const pin = i >= this.recN;
      const j = pin ? i - this.recN : i;
      this.acquire(s, pin ? this.pinX[j] : this.recX[j], pin ? this.pinY[j] : this.recY[j], pin ? this.pinId[j] : this.recId[j]);
    }
    let drawn = 0;
    let tris = 0;
    for (let k = 0; k < cap; k++) {
      if (this.slotKey[k] < 0) continue;
      drawn++;
      tris += this.meshes[k].geometry.getAttribute('position').count / 3;
    }
    this.drawn = drawn;
    this.triangles = tris;
    this.dropped = dropped;
  }

  private acquire(s: number, x: number, y: number, id: number): void {
    const J = BALANCE.findArt.jitter;
    const mesh = this.meshes[s];
    const g = this.geometry(id);
    if (mesh.geometry !== g) mesh.geometry = g;
    this.slotKey[s] = (y * 64 + x) * 64 + id;
    this.slotX[s] = x;
    this.slotY[s] = y;
    this.slotPx[s] = x + 0.5 + (hash01(this.seed, x, y, 0x7200) - 0.5) * 2 * J;
    this.slotPy[s] = -(y + 0.5) + (hash01(this.seed, x, y, 0x7201) - 0.5) * 2 * J;
    this.slotPhase[s] = hash01(this.seed, x, y, 0x7202);
    mesh.visible = true;
    this.compose(s);
  }

  /** The slot's mesh matrix: its cell placement plus the peek. Zero allocation. */
  private compose(s: number): void {
    const P = BALANCE.findArt.peek;
    let rz = 0;
    let sc = 1;
    if (this.motion) {
      const ph = this.slotPhase[s] * TAU;
      rz = P.rock * Math.sin((TAU * this.t) / P.rockS + ph);
      sc = 1 + P.breathe * Math.sin((TAU * this.t) / P.breatheS + ph * 3.7);
      if (this.digP > 0 && this.slotX[s] === this.digX && this.slotY[s] === this.digY) rz += P.rattle * this.digP * Math.sin(this.t * 41 + ph);
    }
    _p.set(this.slotPx[s], this.slotPy[s], FRONT_Z + BALANCE.findArt.embed);
    _e.set(0, 0, rz);
    _q.setFromEuler(_e);
    _s.set(sc, sc, sc);
    const mesh = this.meshes[s];
    mesh.matrix.compose(_p, _q, _s);
    mesh.matrixWorldNeedsUpdate = true;
  }

  // ---- debug (render only: __dh.findsHere) ----

  /** Show find `id` in cell (x, y) without touching the world (dropped when the cell is dug). */
  pin(x: number, y: number, id: number, isSolid: (x: number, y: number) => boolean): boolean {
    if (id < 0 || id >= FINDS.length) return false;
    this.pinSolid = isSolid;
    let k = 0;
    while (k < this.pinN && (this.pinX[k] !== x || this.pinY[k] !== y)) k++;
    if (k >= FIND_PIN_CAP) return false;
    if (k === this.pinN) this.pinN++;
    this.pinX[k] = x;
    this.pinY[k] = y;
    this.pinId[k] = id;
    this.geometry(id);
    this.assign();
    return true;
  }

  clearPins(): void {
    this.pinN = 0;
    this.assign();
  }

  /** Pins shown (tests). */
  get pins(): number {
    return this.pinN;
  }

  /**
   * __dh.findsHere: pin finds `ids` in solid cells around the miner at (px, py), render only
   * ('clear' drops them). Returns the cells and the draw stats. Debug only: allocates.
   */
  debugHere(ids: readonly number[] | 'clear', px: number, py: number, isSolid: (x: number, y: number) => boolean): { cells: { x: number; y: number; id: number }[]; stats: FindStats } {
    if (ids === 'clear') {
      this.clearPins();
      return { cells: [], stats: this.stats() };
    }
    const list = ids.filter((id) => Number.isInteger(id) && id >= 0 && id < FINDS.length).slice(0, FIND_PIN_CAP);
    const cells = findPreviewCells(px, py, list.length, isSolid);
    const out: { x: number; y: number; id: number }[] = [];
    for (let i = 0; i < cells.length; i++) if (this.pin(cells[i].x, cells[i].y, list[i], isSolid)) out.push({ x: cells[i].x, y: cells[i].y, id: list[i] });
    return { cells: out, stats: this.stats() };
  }

  /** Draw stats of the last slot check (debug, tests). */
  stats(): FindStats {
    return { drawn: this.drawn, triangles: this.triangles, dropped: this.dropped, records: this.recN, pins: this.pinN, built: this.built, pool: this.cap };
  }
}

export interface FindStats {
  /** Find meshes drawn (= draw calls) and their triangles. */
  drawn: number;
  triangles: number;
  /** Finds on screen left without a mesh (pool full). */
  dropped: number;
  /** Finds in the loaded chunks, debug pins, geometries built so far, pool size. */
  records: number;
  pins: number;
  built: number;
  pool: number;
}

/**
 * Debug: solid cells around (px, py) to pin preview finds in: the two walls beside the miner, then
 * the rock below and above. Allocates (debug only).
 */
export function findPreviewCells(px: number, py: number, n: number, isSolid: (x: number, y: number) => boolean, minX = DIG_MIN_X, maxX = DIG_MAX_X): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  const tryCell = (x: number, y: number): void => {
    if (out.length >= n || y < 0 || x < minX || x > maxX || !isSolid(x, y)) return;
    for (const c of out) if (Math.abs(c.x - x) + Math.abs(c.y - y) < 2) return;
    out.push({ x, y });
  };
  tryCell(px - 2, py);
  tryCell(px + 2, py);
  tryCell(px, py + 2);
  for (let r = 1; r <= 4 && out.length < n; r++)
    for (let dy = -r; dy <= r && out.length < n; dy++)
      for (let dx = -r; dx <= r && out.length < n; dx++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) tryCell(px + dx, py + dy);
  return out;
}
