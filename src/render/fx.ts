/**
 * Lane A render: small dynamic visuals.
 *  - Crack overlays on the dig target and every remembered partially-dug cell (4 stages by
 *    progress; SPEC §14 "block crack stages", §2 damage kept 2 s; CUT_CORNERS #5).
 *  - Your lift cage + cable in your shaft, driven by player.lift.cageY (SPEC §5).
 *  - Wendy's castings (state.pickups) as glowing bobbing blobs (SPEC §9).
 *  - Lit gas fuses (mechanics.fuses): a pulsing green bulb before the blast (SPEC §3.1).
 * All per-frame updates write into preallocated buffers (zero alloc).
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  DynamicDrawUsage,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  TorusGeometry,
  Vector3,
  type Material,
} from 'three';
import type { LiftView } from '../core/contracts';
import { SURFACE_LAYOUT } from '../core/field';
import { GeoBuilder, xform } from './geo';
import { createContentMaterial, type LampUniforms } from './materials';
import { LIN_RARITY } from './palette';

const PICKUP_CAP = 64;
const FUSE_CAP = 16;
/** Pulley wheel height of the lift towers (surface.ts builds the towers to match). */
/** z of a riding lift cage and miner underground: just in front of the cut plane (z 0.5). */
export const LIFT_FACE_Z = 0.62;

export const TOWER_WHEEL_Y = 4.45;
const PARKED_CAGE_Y = 2.5;

/** Crack line patterns per stage, in cell-local coords (0..1, 0..-1), as [ax, ay, bx, by] lists. */
const CRACKS: readonly (readonly number[])[] = [
  [0.5, -0.5, 0.72, -0.34, 0.5, -0.5, 0.36, -0.68],
  [0.5, -0.5, 0.72, -0.34, 0.72, -0.34, 0.9, -0.3, 0.5, -0.5, 0.36, -0.68, 0.36, -0.68, 0.2, -0.86, 0.5, -0.5, 0.42, -0.24],
  [
    0.5, -0.5, 0.72, -0.34, 0.72, -0.34, 0.9, -0.3, 0.72, -0.34, 0.8, -0.14, 0.5, -0.5, 0.36, -0.68, 0.36, -0.68, 0.2, -0.86, 0.36, -0.68,
    0.12, -0.6, 0.5, -0.5, 0.42, -0.24, 0.42, -0.24, 0.3, -0.08, 0.5, -0.5, 0.7, -0.74,
  ],
  [
    0.5, -0.5, 0.72, -0.34, 0.72, -0.34, 0.94, -0.3, 0.72, -0.34, 0.8, -0.08, 0.5, -0.5, 0.36, -0.68, 0.36, -0.68, 0.16, -0.92, 0.36, -0.68,
    0.08, -0.6, 0.5, -0.5, 0.42, -0.24, 0.42, -0.24, 0.3, -0.06, 0.5, -0.5, 0.7, -0.74, 0.7, -0.74, 0.92, -0.86, 0.7, -0.74, 0.62, -0.94, 0.42,
    -0.24, 0.14, -0.2,
  ],
];

function crackGeometry(lines: readonly number[]): BufferGeometry {
  const n = lines.length / 4;
  const pos = new Float32Array(n * 4 * 3);
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const ax = lines[i * 4];
    const ay = lines[i * 4 + 1];
    const bx = lines[i * 4 + 2];
    const by = lines[i * 4 + 3];
    let dx = bx - ax;
    let dy = by - ay;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    dx /= len;
    dy /= len;
    const w = 0.035;
    const px = -dy * w;
    const py = dx * w;
    const o = i * 12;
    pos.set([ax - px, ay - py, 0, bx - px * 0.4, by - py * 0.4, 0, bx + px * 0.4, by + py * 0.4, 0, ax + px, ay + py, 0], o);
    const v = i * 4;
    idx.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

function cageGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  const steel = 0xf2b632;
  const dark = 0x4a4f57;
  b.add(new BoxGeometry(0.98, 0.08, 0.86), xform(0, -0.46, 0), dark);
  b.add(new BoxGeometry(0.98, 0.07, 0.86), xform(0, 0.62, 0), steel);
  for (const sx of [-0.46, 0.46]) for (const sz of [-0.4, 0.4]) b.add(new BoxGeometry(0.06, 1.1, 0.06), xform(sx, 0.08, sz), steel);
  // Gate bars at the front.
  for (const sx of [-0.2, 0, 0.2]) b.add(new BoxGeometry(0.03, 0.5, 0.03), xform(sx, -0.15, 0.42), steel);
  b.add(new BoxGeometry(0.96, 0.05, 0.05), xform(0, 0.1, 0.42), steel);
  // Hook ring the cable ties to.
  b.add(new TorusGeometry(0.08, 0.025, 4, 8), xform(0, 0.72, 0), 0x2b2b2b);
  return b.build();
}

export class LiftCage {
  readonly group = new Group();
  readonly cage: Mesh;
  readonly cable: Mesh;
  private cageY = PARKED_CAGE_Y;
  private cageZ = 0;
  private cageX = SURFACE_LAYOUT.liftTowerX;

  constructor(lit: Material) {
    this.group.name = 'lift';
    this.cage = new Mesh(cageGeometry(), lit);
    const cableGeo = new GeoBuilder().add(new CylinderGeometry(0.025, 0.025, 1, 4), xform(0, 0.5, 0), 0x1d1d1d).build();
    this.cable = new Mesh(cableGeo, lit);
    this.cage.frustumCulled = false;
    this.cable.frustumCulled = false;
    this.group.add(this.cage, this.cable);
  }

  /** Roadmap Phase 8: where the cage is drawn (world; y = its floor), for Ride Catch items. */
  get x(): number {
    return this.cageX;
  }
  get y(): number {
    return this.cageY;
  }
  get z(): number {
    return this.cageZ;
  }

  /** Riding: cage at the player; otherwise parked up in your tower (eases in after arrival). */
  update(lift: LiftView, renderX: number, dt: number, visibleNearSurface: boolean, cameraRow: number): void {
    const riding = lift.state !== 'none';
    let ty: number;
    let tx: number;
    if (riding) {
      ty = Number.isFinite(lift.cageY) ? lift.cageY : this.cageY;
      tx = renderX;
      this.cageY = ty;
      this.cageX = tx;
    } else {
      ty = PARKED_CAGE_Y;
      tx = SURFACE_LAYOUT.liftTowerX;
      const k = 1 - Math.exp(-3 * dt);
      this.cageY += (ty - this.cageY) * k;
      this.cageX += (tx - this.cageX) * k;
    }
    // Only draw when it can be on screen (riding, or parked while the surface is in view).
    const cageRow = -this.cageY;
    this.group.visible = riding || (visibleNearSurface && Math.abs(cageRow - cameraRow) < 40);
    if (!this.group.visible) return;
    // Underground rides run on the cut face (like rival lifts), so the cage never vanishes inside
    // rock when the column above the miner is not fully dug.
    const zWant = riding && this.cageY < -1.5 ? LIFT_FACE_Z : 0;
    this.cageZ += (zWant - this.cageZ) * (1 - Math.exp(-10 * dt));
    this.cage.position.set(this.cageX, this.cageY, this.cageZ);
    const top = this.cageY + 0.72;
    const len = Math.max(0.05, TOWER_WHEEL_Y - top);
    this.cable.position.set(this.cageX, top, this.cageZ);
    this.cable.scale.set(1, len, 1);
  }
}

/** Cracked cells drawn at once: the digger remembers 4 partially-dug cells (SPEC §2). */
export const CRACK_SLOTS = 4;
/** Crack opacity on the cell being dug, and on remembered cells (slightly fainter). */
export const CRACK_OPACITY = 0.6;
export const CRACK_OPACITY_REMEMBERED = 0.4;

export interface CrackCell {
  x: number;
  y: number;
  progress: number;
}

const EMPTY_CELLS: readonly CrackCell[] = [];

export interface CrackSlot {
  x: number;
  y: number;
  stage: number;
  /** The cell being dug right now (full opacity). */
  target: boolean;
}

/**
 * Which cells show cracks this frame (pure, zero alloc; CUT_CORNERS #5): the dig target first (its
 * live progress), then every remembered partially-dug cell from PlayerApi.damaged, deduplicated,
 * skipping cells below the first stage, at most out.length. Returns the count written to `out`.
 */
export function listCracks(target: CrackCell | null, cells: readonly CrackCell[], n: number, out: CrackSlot[]): number {
  let m = 0;
  if (target && out.length > 0) {
    const s = CrackOverlay.stageFor(target.progress);
    if (s >= 0) {
      const o = out[m++];
      o.x = target.x;
      o.y = target.y;
      o.stage = s;
      o.target = true;
    }
  }
  const count = Math.min(n, cells.length);
  for (let i = 0; i < count && m < out.length; i++) {
    const c = cells[i];
    if (target && c.x === target.x && c.y === target.y) continue;
    const s = CrackOverlay.stageFor(c.progress);
    if (s < 0) continue;
    let dup = false;
    for (let j = 0; j < m; j++) if (out[j].x === c.x && out[j].y === c.y) dup = true;
    if (dup) continue;
    const o = out[m++];
    o.x = c.x;
    o.y = c.y;
    o.stage = s;
    o.target = false;
  }
  return m;
}

/**
 * Crack overlays on up to CRACK_SLOTS cells: the dig target and every cell whose partial damage is
 * still remembered (so resuming a block shows how far it already is). One mesh per slot; the 4
 * stage geometries and 2 materials are shared, nothing is built per frame.
 */
export class CrackOverlay {
  readonly group = new Group();
  readonly meshes: Mesh[] = [];
  private readonly stages: BufferGeometry[];
  private readonly matTarget: MeshBasicMaterial;
  private readonly matRemembered: MeshBasicMaterial;
  private readonly slots: CrackSlot[] = [];
  /** Cells drawn last update (tests). */
  shown = 0;

  constructor() {
    this.stages = CRACKS.map(crackGeometry);
    this.matTarget = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: CRACK_OPACITY, depthWrite: false });
    this.matRemembered = new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: CRACK_OPACITY_REMEMBERED, depthWrite: false });
    this.group.name = 'cracks';
    for (let i = 0; i < CRACK_SLOTS; i++) {
      const m = new Mesh(this.stages[0], this.matTarget);
      m.visible = false;
      m.frustumCulled = false;
      m.renderOrder = 1;
      m.name = 'crack';
      this.meshes.push(m);
      this.group.add(m);
      this.slots.push({ x: 0, y: 0, stage: -1, target: false });
    }
  }

  /** Stage 0..3 for dig progress (exported for tests). */
  static stageFor(progress: number): number {
    if (progress <= 0.02) return -1;
    return progress < 0.25 ? 0 : progress < 0.5 ? 1 : progress < 0.75 ? 2 : 3;
  }

  /** Show cracks on the target and the first `n` remembered cells. Zero alloc. */
  update(target: CrackCell | null, cells: readonly CrackCell[] = EMPTY_CELLS, n = 0): void {
    const m = listCracks(target, cells, n, this.slots);
    this.shown = m;
    for (let i = 0; i < CRACK_SLOTS; i++) {
      const mesh = this.meshes[i];
      if (i >= m) {
        mesh.visible = false;
        continue;
      }
      const s = this.slots[i];
      const geo = this.stages[s.stage];
      if (mesh.geometry !== geo) mesh.geometry = geo;
      const mat = s.target ? this.matTarget : this.matRemembered;
      if (mesh.material !== mat) mesh.material = mat;
      mesh.position.set(s.x, -s.y, 0.512);
      mesh.visible = true;
    }
  }

  /** Hide every crack (world reset, capture mode). */
  hide(): void {
    this.shown = 0;
    for (let i = 0; i < CRACK_SLOTS; i++) this.meshes[i].visible = false;
  }

  /** Material of slot i (tests: remembered cells draw fainter). */
  opacityOf(i: number): number {
    const mat = this.meshes[i].material as MeshBasicMaterial;
    return mat.opacity;
  }
}

const _m = new Matrix4();
const _sv = new Vector3();

/** Instanced glowing blobs: Wendy's castings and lit gas fuses. */
export class Blobs {
  readonly pickups: InstancedMesh;
  readonly fuses: InstancedMesh;
  private readonly pickFx: InstancedBufferAttribute;
  private readonly fuseFx: InstancedBufferAttribute;

  constructor(uniforms: LampUniforms) {
    const mat = createContentMaterial(uniforms);
    const pg = new GeoBuilder().add(new IcosahedronGeometry(0.15, 0), xform(0, 0, 0), 0xffffff).build();
    this.pickFx = new InstancedBufferAttribute(new Float32Array(PICKUP_CAP * 2), 2);
    pg.setAttribute('aFx', this.pickFx);
    this.pickups = new InstancedMesh(pg, mat, PICKUP_CAP);
    this.pickups.instanceColor = new InstancedBufferAttribute(new Float32Array(PICKUP_CAP * 3), 3);
    const fg = new GeoBuilder().add(new IcosahedronGeometry(0.22, 1), xform(0, 0, 0), 0x9cff5a).build();
    this.fuseFx = new InstancedBufferAttribute(new Float32Array(FUSE_CAP * 2), 2);
    fg.setAttribute('aFx', this.fuseFx);
    this.fuses = new InstancedMesh(fg, mat, FUSE_CAP);
    this.fuses.instanceColor = new InstancedBufferAttribute(new Float32Array(FUSE_CAP * 3).fill(1), 3);
    for (const m of [this.pickups, this.fuses]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
    }
    this.pickups.name = 'castings';
    this.fuses.name = 'fuses';
  }

  update(
    pickups: readonly { x: number; y: number; rarity: number }[],
    fuses: readonly { x: number; y: number; t: number }[],
    rowMin: number,
    rowMax: number,
    t: number,
  ): void {
    // Castings (only those in the chunk window).
    let n = 0;
    const pm = this.pickups.instanceMatrix.array as Float32Array;
    const pc = (this.pickups.instanceColor as InstancedBufferAttribute).array as Float32Array;
    const pf = this.pickFx.array as Float32Array;
    for (let i = 0; i < pickups.length && n < PICKUP_CAP; i++) {
      const p = pickups[i];
      if (p.y < rowMin || p.y > rowMax) continue;
      const bob = Math.sin(t * 3 + p.x * 1.3 + p.y) * 0.07;
      const s = 1 + 0.12 * Math.sin(t * 5 + p.x);
      _m.makeRotationZ(t * 0.8 + p.x);
      _m.scale(_sv.set(s, s, s));
      _m.setPosition(p.x + 0.5, -(p.y + 0.5) + bob, 0.1);
      _m.toArray(pm, n * 16);
      const r = p.rarity < 0 ? 0 : p.rarity > 6 ? 6 : p.rarity;
      pc[n * 3] = LIN_RARITY[r * 3];
      pc[n * 3 + 1] = LIN_RARITY[r * 3 + 1];
      pc[n * 3 + 2] = LIN_RARITY[r * 3 + 2];
      pf[n * 2] = 0.85;
      pf[n * 2 + 1] = 1;
      n++;
    }
    this.pickups.count = n;
    this.pickups.visible = n > 0;
    if (n > 0) {
      this.pickups.instanceMatrix.needsUpdate = true;
      (this.pickups.instanceColor as InstancedBufferAttribute).needsUpdate = true;
      this.pickFx.needsUpdate = true;
    }
    // Fuses: pulse faster as the blast nears.
    let f = 0;
    const fm = this.fuses.instanceMatrix.array as Float32Array;
    const ff = this.fuseFx.array as Float32Array;
    for (let i = 0; i < fuses.length && f < FUSE_CAP; i++) {
      const u = fuses[i];
      const left = Math.max(0, u.t);
      const s = 1 + 0.35 * Math.abs(Math.sin(t * (14 + (1 - Math.min(1, left)) * 30)));
      _m.makeScale(s, s, s);
      _m.setPosition(u.x + 0.5, -(u.y + 0.5), 0.15);
      _m.toArray(fm, f * 16);
      ff[f * 2] = 1;
      ff[f * 2 + 1] = 0;
      f++;
    }
    this.fuses.count = f;
    this.fuses.visible = f > 0;
    if (f > 0) {
      this.fuses.instanceMatrix.needsUpdate = true;
      this.fuseFx.needsUpdate = true;
    }
  }
}
