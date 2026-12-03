/**
 * Roadmap Phase 4 (lane H): the 3D hatch reveal on the lawn's egg pedestal (ROADMAP opportunity 4,
 * CUT_CORNERS #3). It follows the hatch overlay's timeline only (src/ui/panels/hatch.ts):
 *  - 'hatch:stage' egg:  an egg in its kind's colours drops onto the pedestal (the pedestal's own egg
 *    hides, surface.ts) and wobbles; the camera frames it (showcase.ts: rig.focus, view inset kept).
 *  - 'hatch:stage' step: the rarity build-up. The light (a beam, a halo, a glow on the cap and the
 *    egg's own glow) climbs one rarity colour, Common up to the pet's rarity, with a beat on each step:
 *    a pulse, a ring, sparkles, a small shake; the egg swells and wobbles harder.
 *  - 'hatch:stage' crack: the shell cracks (a dark zigzag, a few chips).
 *  - 'hatch:reveal': the shell bursts (pool particles: chips, a flash, a ring, sparkles) and the real
 *    pet model pops up on the pedestal at the beam's final colour, turning slowly, in a sunburst.
 *  - the next queued 'egg' swaps the pet out and drops the next egg in; 'end' fades it all out.
 * Reduced motion (calm): no wobble, drop, hop, shake or rings; the light still climbs, gently.
 *
 * Cost while it runs: one draw call (the egg or the pet; two for the 0.25 s they overlap) with the
 * props' lit program (no new GPU program); the light is ~5 quads (+ up to 7 rays) written into the
 * particle glow mesh's extras capacity (no draw call); bursts use the particle pool (<= ~45 at the
 * reveal). Egg geometries (~600 triangles) are built on the first hatch of each kind, the pet's at
 * its 'egg' (ModelCache keeps the last three). Zero allocation per frame.
 */
import { BoxGeometry, Group, Mesh, SphereGeometry, type BufferGeometry, type Material, type MeshLambertMaterial } from 'three';
import { PET_SCALE } from '../characters/pets';
import { BALANCE } from '../config/balance';
import { SURFACE_LAYOUT } from '../core/field';
import { RARITY_COLORS, type EggKind } from '../core/ids';
import { visibleRowsAt, viewDistance } from './camera';
import { GeoBuilder, xform } from './geo';
import { P_DEBRIS, P_FLASH, P_RING, P_SPARKLE, SHAPE_DOT, SHAPE_STREAK, type ParticleExtras, type Particles } from './particles';
import { PET_YAW, type ModelCache } from './portraits';

export const PEDESTAL = SURFACE_LAYOUT.eggPedestal;
/** World y of the pedestal's cap top (surface.ts addEggPedestal). */
export const PEDESTAL_TOP_Y = 0.92;
const EGG_R = 0.28;
const EGG_SY = 1.3;
/** The egg rests where the pedestal's own egg does: its bottom at EGG_BASE_Y, centre at EGG_CENTRE_Y. */
export const EGG_BASE_Y = 0.896;
export const EGG_CENTRE_Y = EGG_BASE_Y + EGG_R * EGG_SY;

/** Shell and spot colours per egg kind (the Eggs tab's icons, src/ui/icons.ts). */
export const EGG_COLORS: Readonly<Record<EggKind, readonly [number, number]>> = {
  dirt: [0xb98552, 0x7c522c],
  stone: [0xa9b1ba, 0x6c757e],
  crystal: [0xb28cff, 0xe5d6ff],
  void: [0x3a3058, 0x9d8fe0],
  fossil: [0xffb347, 0xfff4e2],
};

const M_IDLE = 0;
const M_EGG = 1;
const M_REVEAL = 2;
const M_LEAVE = 3;

/** Seconds: the egg's drop onto the pedestal, the pet's pop in and its shrink out. */
const DROP_S = 0.38;
const DROP_H = 1.2;
const POP_S = 0.5;
const OUT_S = 0.26;
/** Before the first step the light is a dim white. */
const DIM = 0xe8eef8;
/**
 * Light intensities (quad alpha) and how additive each layer is (the glow shader's blend: 1 = adds
 * light, 0 = paints over). On the sunny lawn pure additive light washes out to white-yellow (orange
 * over green reads yellow), so the wide layers mostly paint their rarity colour, the halo most of all
 * (an aura the egg and the pet sit in), and only the core adds. Tune here.
 */
const BEAM_A = 0.28;
const BEAM_STEP_A = 0.05;
const BEAM_ADD = 0.3;
const CORE_A = 0.3;
const CORE_STEP_A = 0.07;
const HALO_A = 0.72;
const HALO_ADD = 0.15;
const HALO_SIZE = 1.3;
const HALO_STEP = 0.25;
const CAP_A = 0.5;
const CAP_ADD = 0.3;
const RAY_A = 0.32;
const RAY_ADD = 0.4;

export interface EggModel {
  geo: BufferGeometry;
  /** Vertices of the plain egg; the crack's follow (drawn from the crack on). */
  eggVerts: number;
}

/** Point on the egg's surface at height y above its base, angle a about the vertical axis. */
function eggPoint(y: number, a: number, out: { x: number; y: number; z: number }, lift = 0): void {
  const ry = EGG_R * EGG_SY;
  const u = Math.max(-1, Math.min(1, (y - ry) / ry));
  const r = EGG_R * Math.sqrt(1 - u * u) + lift;
  out.x = Math.cos(a) * r;
  out.y = y;
  out.z = Math.sin(a) * r;
}

/**
 * An egg standing on y = 0 (origin at its bottom, so the wobble pivots there): shell, spots, and a
 * zigzag crack band after `eggVerts`. Build time only.
 */
export function buildEggModel(kind: EggKind): EggModel {
  const [shell, spot] = EGG_COLORS[kind] ?? EGG_COLORS.dirt;
  const b = new GeoBuilder();
  const h = 2 * EGG_R * EGG_SY;
  b.add(new SphereGeometry(EGG_R, 14, 10), xform(0, EGG_R * EGG_SY, 0, 0, 0, 0, 1, EGG_SY, 1), shell, 0, (_x, y) => 0.88 + 0.2 * (y / h));
  const p = { x: 0, y: 0, z: 0 };
  // Spots: on the front half and the sides (the camera sees the egg from the front).
  const spots: readonly [number, number, number][] = [
    [0.62, 0.9, 0.06],
    [0.4, 1.9, 0.05],
    [0.75, 2.6, 0.045],
    [0.3, 0.2, 0.05],
    [0.55, -0.5, 0.055],
  ];
  for (const [fy, a, r] of spots) {
    eggPoint(fy * h, a, p, -0.012);
    b.add(new SphereGeometry(kind === 'void' ? r * 0.55 : r, 5, 4), xform(p.x, p.y, p.z, 0, -a, 0, 1, 1, 0.5), spot);
  }
  const eggVerts = b.vertexCount;
  // The crack: a zigzag of thin dark bars around the egg, a little above its middle.
  const n = 14;
  const a0 = { x: 0, y: 0, z: 0 };
  const a1 = { x: 0, y: 0, z: 0 };
  for (let i = 0; i < n; i++) {
    const ya = h * (0.56 + (i % 2 ? 0.045 : -0.045));
    const yb = h * (0.56 + ((i + 1) % 2 ? 0.045 : -0.045));
    eggPoint(ya, (i / n) * Math.PI * 2, a0, 0.004);
    eggPoint(yb, ((i + 1) / n) * Math.PI * 2, a1, 0.004);
    const dx = a1.x - a0.x;
    const dy = a1.y - a0.y;
    const dz = a1.z - a0.z;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    b.add(new BoxGeometry(len + 0.012, 0.018, 0.016), xform((a0.x + a1.x) / 2, (a0.y + a1.y) / 2, (a0.z + a1.z) / 2, 0, Math.atan2(-dz, dx), Math.asin(dy / len)), 0x1b120c);
  }
  return { geo: b.build(), eggVerts };
}

export interface HatchStageCfg {
  zoom: number;
  subjectFromTop: number;
  petScale: number;
  turn: number;
  calmTurn: number;
}

/** Deterministic spread for the bursts (no Math.random: tests see the same thing). */
class Lcg {
  private s = 0x6a09e667;
  next(): number {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
}

function backOut(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

export class HatchStage implements ParticleExtras {
  readonly group = new Group();
  readonly egg: Mesh;
  readonly pet: Mesh;
  /** Pool particles for the bursts (set by the renderer once they exist). */
  particles: Particles | null = null;
  /** prefers-reduced-motion. */
  calm = false;
  /** Camera shake (the renderer's rig). */
  shake: (amount: number, durationS: number) => void = () => {};
  private readonly eggs: Partial<Record<EggKind, EggModel>> = {};
  private readonly rnd = new Lcg();
  private mode = M_IDLE;
  private kind: EggKind = 'dirt';
  private rarity = 0;
  /** Build-up step reached (-1 = none yet). */
  private level = -1;
  private time = 0;
  private dropT = 1;
  private beat = 0;
  private glow = 0;
  private rays = 0;
  private rayAngle = 0;
  private cracked = false;
  private petIn = 1;
  /** Shrink-out progress (0 = not leaving, 1 = gone). */
  private petOut = 0;
  private petHalf = 0.3;
  private petBase = 1;
  private spin = 0;
  // Light colour now and target (linear RGB).
  private cr = 1;
  private cg = 1;
  private cb = 1;
  private tr = 1;
  private tg = 1;
  private tb = 1;
  private readonly tmp = { r: 0, g: 0, b: 0 };

  constructor(
    private readonly cfg: HatchStageCfg,
    private readonly eggMat: MeshLambertMaterial,
    petMat: Material,
    private readonly models: ModelCache,
  ) {
    this.group.name = 'hatch-stage';
    this.egg = new Mesh(undefined, eggMat);
    this.egg.name = 'hatch-egg';
    this.egg.position.set(PEDESTAL.x, EGG_BASE_Y, PEDESTAL.z);
    this.egg.visible = false;
    this.pet = new Mesh(undefined, petMat);
    this.pet.name = 'hatch-pet';
    this.pet.position.set(PEDESTAL.x, PEDESTAL_TOP_Y, PEDESTAL.z);
    this.pet.visible = false;
    this.group.add(this.egg, this.pet);
    this.group.visible = false;
  }

  /** The stage is showing something (the pedestal's own egg hides meanwhile). */
  get busy(): boolean {
    return this.mode !== M_IDLE;
  }

  /** The camera should frame the pedestal (egg and reveal; not while it fades out). */
  get wantsCamera(): boolean {
    return this.mode === M_EGG || this.mode === M_REVEAL;
  }

  /** Current build-up step (-1 before the first), for tests and debugging. */
  get step(): number {
    return this.level;
  }

  get phase(): 'idle' | 'egg' | 'reveal' | 'leave' {
    return this.mode === M_EGG ? 'egg' : this.mode === M_REVEAL ? 'reveal' : this.mode === M_LEAVE ? 'leave' : 'idle';
  }

  /** Camera look-at x for the hatch framing. */
  get focusX(): number {
    return PEDESTAL.x;
  }

  /**
   * Camera look-at y on the cut plane (z 0.5) that puts the egg cfg.subjectFromTop down the view
   * at cfg.zoom for this aspect: the pedestal sits 1.5 behind the cut plane, seen 8 degrees from above.
   */
  focusY(aspect: number): number {
    const d = viewDistance(aspect, this.cfg.zoom);
    const rows = visibleRowsAt(d);
    const depth = 0.5 - PEDESTAL.z;
    const tilt = (BALANCE.camera.tiltDeg * Math.PI) / 180;
    const atSubject = (d + depth) / d;
    return EGG_CENTRE_Y + depth * Math.tan(tilt) - (0.5 - this.cfg.subjectFromTop) * rows * atSubject;
  }

  // ---- timeline (from the overlay's events) -----------------------------------------------------

  /**
   * 'hatch:stage' egg with stage on: a new egg drops in (the previous pet, if any, hops off). The
   * pet's model is built now (about a millisecond), so the reveal frame only shows it.
   */
  begin(kind: EggKind, species: number, rarity: number): void {
    const fromIdle = this.mode === M_IDLE || this.mode === M_LEAVE;
    this.mode = M_EGG;
    this.kind = EGG_COLORS[kind] ? kind : 'dirt';
    this.rarity = Math.max(0, Math.min(4, rarity | 0));
    this.level = -1;
    this.time = 0;
    this.beat = 0;
    this.cracked = false;
    this.setTarget(DIM, fromIdle);
    const m = this.eggFor(this.kind);
    this.egg.geometry = m.geo;
    m.geo.setDrawRange(0, m.eggVerts);
    this.egg.rotation.set(0, 0, 0);
    this.egg.scale.set(1, 1, 1);
    this.egg.visible = true;
    this.dropT = this.calm ? 1 : 0;
    this.egg.position.y = EGG_BASE_Y + (this.calm ? 0 : DROP_H);
    if (this.pet.visible && !fromIdle) this.petOut = Math.max(this.petOut, 1e-4);
    else if (fromIdle) {
      this.pet.visible = false;
      this.petOut = 0;
    }
    this.group.visible = true;
    this.models.pet(species);
  }

  /** 'hatch:stage' step: the light climbs to rarity `k`. */
  stepTo(k: number): void {
    if (this.mode !== M_EGG) return;
    const s = Math.max(0, Math.min(4, k | 0));
    this.level = s;
    this.setTarget(RARITY_COLORS[s], false);
    this.beat = this.calm ? 0.45 : 1;
    const pa = this.particles;
    if (pa) {
      const col = RARITY_COLORS[s];
      const n = this.calm ? 2 : 4 + 2 * s;
      this.sparkles(pa, EGG_CENTRE_Y, col, n, 0.5);
      if (!this.calm) pa.spawn(P_RING, PEDESTAL.x, EGG_CENTRE_Y, PEDESTAL.z + 0.3, 0, 0, 0, 0.5, 1.2 + 0.25 * s, col);
    }
    if (!this.calm) this.shake(0.012 + 0.01 * s, 0.18);
  }

  /** 'hatch:stage' crack. */
  crack(): void {
    if (this.mode !== M_EGG || this.cracked) return;
    this.cracked = true;
    const m = this.eggs[this.kind];
    if (m) m.geo.setDrawRange(0, Infinity);
    this.beat = Math.max(this.beat, this.calm ? 0.3 : 0.6);
    const pa = this.particles;
    if (pa && !this.calm) this.chips(pa, 4, 0.6);
  }

  /** 'hatch:reveal': burst, and the pet appears. */
  reveal(species: number, rarity: number): void {
    if (this.mode !== M_EGG) return;
    this.mode = M_REVEAL;
    const r = Math.max(0, Math.min(4, rarity | 0));
    this.rarity = r;
    this.level = r;
    this.setTarget(RARITY_COLORS[r], true);
    this.beat = this.calm ? 0.5 : 1;
    this.egg.visible = false;
    const pa = this.particles;
    const col = RARITY_COLORS[r];
    if (pa) {
      if (!this.calm) {
        this.chips(pa, 14, 1);
        pa.spawn(P_FLASH, PEDESTAL.x, EGG_CENTRE_Y, PEDESTAL.z + 0.35, 0, 0, 0, 0.35, 1.8, 0xfff6e0);
        pa.spawn(P_RING, PEDESTAL.x, EGG_CENTRE_Y, PEDESTAL.z + 0.3, 0, 0, 0, 0.7, 2.4 + 0.3 * r, col);
      }
      this.sparkles(pa, EGG_CENTRE_Y, col, this.calm ? 6 : 10 + 5 * r, 0.8);
    }
    if (!this.calm) this.shake(0.05 + 0.025 * r, 0.4);
    const geo = this.models.pet(species);
    if (geo) {
      if (!geo.boundingBox) geo.computeBoundingBox();
      const bb = geo.boundingBox;
      this.petBase = this.cfg.petScale * (PET_SCALE[r] ?? 0.75);
      this.petHalf = bb ? (bb.max.y - Math.min(0, bb.min.y)) * 0.5 * this.petBase : 0.3;
      this.pet.geometry = geo;
      this.pet.visible = true;
      this.pet.scale.setScalar(1e-4);
      this.petIn = 0;
      this.petOut = 0;
      this.spin = 0;
    }
  }

  /** 'hatch:stage' end (or a hatch that will not be staged): fade out, give the camera back. */
  leave(): void {
    if (this.mode === M_IDLE || this.mode === M_LEAVE) return;
    this.mode = M_LEAVE;
    this.egg.visible = false;
    if (this.pet.visible) this.petOut = Math.max(this.petOut, 1e-4);
  }

  // ---- per frame ------------------------------------------------------------------------------

  /** Animate (render dt, real seconds). Zero allocation. */
  update(dt: number): void {
    if (this.mode === M_IDLE) return;
    const calm = this.calm;
    this.time += dt;
    const k = 1 - Math.exp(-dt * 9);
    this.cr += (this.tr - this.cr) * k;
    this.cg += (this.tg - this.cg) * k;
    this.cb += (this.tb - this.cb) * k;
    this.beat *= Math.exp(-dt * (calm ? 3 : 5));
    const wantGlow = this.mode === M_LEAVE ? 0 : this.level >= 0 ? 1 : 0.3;
    this.glow += (wantGlow - this.glow) * (1 - Math.exp(-dt * (this.mode === M_LEAVE ? 7 : 5)));
    const wantRays = this.mode === M_REVEAL ? 1 : 0;
    this.rays += (wantRays - this.rays) * (1 - Math.exp(-dt * 4));
    if (!calm) this.rayAngle += dt * 0.35;

    if (this.egg.visible) this.animateEgg(dt);
    if (this.pet.visible) this.animatePet(dt);

    if (this.mode === M_LEAVE && this.glow < 0.02 && !this.pet.visible) {
      this.mode = M_IDLE;
      this.glow = 0;
      this.rays = 0;
      this.group.visible = false;
    }
  }

  private animateEgg(dt: number): void {
    const e = this.egg;
    const calm = this.calm;
    if (this.dropT < 1) {
      this.dropT = Math.min(1, this.dropT + dt / DROP_S);
      if (this.dropT >= 1) this.beat = Math.max(this.beat, 0.5); // lands with a squash
    }
    const t = this.dropT;
    e.position.y = EGG_BASE_Y + (calm ? 0 : DROP_H * (1 - t * t));
    const lvl = this.level < 0 ? 0 : this.level;
    if (!calm && t >= 1) {
      const amp = 0.05 + 0.035 * lvl + (this.cracked ? 0.07 : 0);
      const freq = 7 + 2.2 * lvl + (this.cracked ? 9 : 0);
      e.rotation.z = Math.sin(this.time * freq) * amp;
      e.rotation.x = Math.sin(this.time * freq * 0.71 + 1.3) * amp * 0.5;
    } else {
      e.rotation.z = 0;
      e.rotation.x = 0;
    }
    const grow = 1 + 0.035 * lvl;
    const sq = calm ? 0 : this.beat * 0.12;
    e.scale.set(grow * (1 + sq * 0.6), grow * (1 - sq), grow * (1 + sq * 0.6));
    // The egg glows with the light: resists darkness, tints toward the step's colour.
    const em = this.glow * (this.level < 0 ? 0.04 : 0.1 + 0.05 * lvl + 0.35 * this.beat);
    this.eggMat.emissive.setRGB(this.cr * em, this.cg * em, this.cb * em);
  }

  private animatePet(dt: number): void {
    const p = this.pet;
    const calm = this.calm;
    let s: number;
    if (this.petOut > 0) {
      this.petOut = Math.min(1, this.petOut + dt / OUT_S);
      s = 1 - this.petOut * this.petOut;
      if (this.petOut >= 1) {
        p.visible = false;
        this.petOut = 0;
        return;
      }
    } else {
      this.petIn = Math.min(1, this.petIn + dt / (calm ? 0.25 : POP_S));
      s = calm ? 0.85 + 0.15 * this.petIn : backOut(this.petIn);
    }
    p.scale.setScalar(Math.max(1e-4, this.petBase * s));
    this.spin += dt * (calm ? this.cfg.calmTurn : this.cfg.turn);
    p.rotation.y = PET_YAW - this.spin;
    p.position.y = PEDESTAL_TOP_Y + (calm || this.petOut > 0 ? 0 : Math.sin(Math.PI * this.petIn) * 0.22);
  }

  /** The light: beam, core, halo, cap glow and the reveal's rays (particle glow extras). */
  writeExtras(p: Particles): void {
    const g = this.glow;
    if (this.mode === M_IDLE || g < 0.01) return;
    const x = PEDESTAL.x;
    const z = PEDESTAL.z;
    const lvl = this.level < 0 ? 0 : this.level;
    const b = this.beat;
    const r = this.cr;
    const gg = this.cg;
    const bb = this.cb;
    const cy = this.mode === M_REVEAL || this.mode === M_LEAVE ? PEDESTAL_TOP_Y + this.petHalf : EGG_CENTRE_Y;
    // Beam: a wide soft box and a bright core, centred on the egg (below the cap the pedestal and
    // the lawn hide it), so it reads as light rising out of the egg.
    p.addQuad(x, cy, z - 0.16, 1, 0, 0.5 + 0.1 * lvl, 7, r, gg, bb, (BEAM_A + BEAM_STEP_A * lvl + 0.2 * b) * g, BEAM_ADD, SHAPE_STREAK);
    p.addQuad(x, cy, z - 0.15, 1, 0, 0.14 + 0.03 * lvl, 7, r, gg, bb, (CORE_A + CORE_STEP_A * lvl + 0.3 * b) * g, 1, SHAPE_STREAK);
    const hs = (HALO_SIZE + HALO_STEP * lvl) * (1 + 0.3 * b);
    p.addQuad(x, cy, z - 0.2, 1, 0, hs, hs, r, gg, bb, (HALO_A + 0.25 * b) * g, HALO_ADD, SHAPE_DOT);
    p.addQuad(x, PEDESTAL_TOP_Y + 0.02, z + 0.12, 1, 0, 1.25, 0.3, r, gg, bb, CAP_A * g, CAP_ADD, SHAPE_DOT);
    if (this.rays > 0.01) {
      // Each streak crosses the centre: n streaks = 2n rays (3..7 streaks, Common..Legendary).
      const n = 3 + this.rarity;
      const a = RAY_A * this.rays * g;
      for (let i = 0; i < n; i++) {
        const ang = this.rayAngle + (i * Math.PI) / n;
        if (!p.addQuad(x, cy, z - 0.24, Math.cos(ang), Math.sin(ang), 3.2, 0.1, r, gg, bb, a, RAY_ADD, SHAPE_STREAK)) break;
      }
    }
  }

  // ---- helpers ----------------------------------------------------------------------------------

  private eggFor(kind: EggKind): EggModel {
    let m = this.eggs[kind];
    if (!m) {
      m = buildEggModel(kind);
      this.eggs[kind] = m;
    }
    return m;
  }

  private setTarget(hex: number, snap: boolean): void {
    hexToLinear(hex, this.tmp);
    this.tr = this.tmp.r;
    this.tg = this.tmp.g;
    this.tb = this.tmp.b;
    if (snap) {
      this.cr = this.tr;
      this.cg = this.tg;
      this.cb = this.tb;
    }
  }

  private sparkles(pa: Particles, y: number, col: number, n: number, spread: number): void {
    const r = this.rnd;
    for (let i = 0; i < n; i++) {
      const a = r.next() * Math.PI * 2;
      const s = 0.5 + r.next() * 1.4;
      if (pa.spawn(P_SPARKLE, PEDESTAL.x + (r.next() - 0.5) * spread, y + (r.next() - 0.5) * spread, PEDESTAL.z + 0.4, Math.cos(a) * s, Math.sin(a) * s + 0.5, 0, 0.6 + r.next() * 0.5, 0.06 + r.next() * 0.05, col) < 0) return;
    }
  }

  /** Shell chips in the egg's colours: lit debris that bounces off the lawn. */
  private chips(pa: Particles, n: number, speed: number): void {
    const r = this.rnd;
    const [shell, spot] = EGG_COLORS[this.kind];
    for (let i = 0; i < n; i++) {
      const a = r.next() * Math.PI * 2;
      const s = (1.2 + r.next() * 2.2) * speed;
      const j = pa.spawn(
        P_DEBRIS,
        PEDESTAL.x + (r.next() - 0.5) * 0.3,
        EGG_CENTRE_Y + (r.next() - 0.3) * 0.3,
        PEDESTAL.z + 0.2 + r.next() * 0.2,
        Math.cos(a) * s,
        Math.abs(Math.sin(a)) * s + 1.4,
        r.next() * 1.4,
        0.6 + r.next() * 0.4,
        0.045 + r.next() * 0.05,
        i % 3 === 0 ? spot : shell,
      );
      if (j < 0) return;
      pa.land(j);
    }
  }
}

/** sRGB hex to linear RGB (three's Color.setHex conversion), without a Color per call. */
export function hexToLinear(hex: number, out: { r: number; g: number; b: number }): void {
  out.r = s2l(((hex >> 16) & 255) / 255);
  out.g = s2l(((hex >> 8) & 255) / 255);
  out.b = s2l((hex & 255) / 255);
}

function s2l(c: number): number {
  return c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}
