/**
 * Lane F. The miner (SPEC §14): a stocky little digger with a big yellow helmet and lamp, orange
 * hi-vis vest and one tool model per tool tier (shovel, pickaxe, four drills, two lasers).
 * Procedural animation: walk bob, breathing, squash on each strike, tool swing (shovel/pickaxe) or
 * point-and-buzz (drills, lasers with a beam), blink, facing turn, arms up while falling. A heavy
 * break (a slow block, estimated from the dig progress rate) lands with a deeper squash, a small dip
 * and tool recoil (ROADMAP Phase 1 impact feel).
 * Follows ctx.player.renderX/renderY (cell centre; feet at renderY - 0.5). Zero allocation per frame.
 */
import { BoxGeometry, BufferGeometry, Group, Mesh, type Material } from 'three';
import type { DamagedCellView, PlayerApi } from '../core/contracts';
import { GeoBuilder, xf } from './geo';

const PI = Math.PI;
const SKIN = 0xf2c19a;
const HELMET = 0xffc62e;
const VEST = 0xff7f2a;
const STRIPE = 0xf4f7e6;
const JEANS = 0x3c5fa8;
const BOOT = 0x5b3a22;
const WOOD = 0xa8743f;
const STEEL = 0xb7bec8;
const DARK = 0x2a2730;

/** Number of tool tiers with a model (BALANCE.tools.tiers order). */
export const TOOL_MODELS = 8;
/** Breaks at least this slow (s per block, from the progress rate) get the heavy impact squash. */
export const HEAVY_BREAK_S = 0.4;
/** Length of the heavy impact squash (s). */
export const IMPACT_SQUASH_S = 0.24;

/**
 * Heavy-break squash over its life u = 0..1: full squash at once, spring back through rest at
 * u = 1/3 into a small stretch, settled at 1.
 */
export function impactSquash(u: number): number {
  if (u <= 0) return 1;
  if (u >= 1) return 0;
  const k = 1 - u;
  return k * k * Math.cos(u * PI * 1.5);
}

/** 0..1 strength of a break that took `breakS` seconds per block (0 below HEAVY_BREAK_S). */
export function heavyBreakStrength(breakS: number): number {
  if (!(breakS >= HEAVY_BREAK_S)) return 0;
  return Math.min(1, 0.35 + (breakS - HEAVY_BREAK_S) * 0.8);
}

/** Body (everything that turns with facing), origin at the feet, facing +z. */
export function buildMinerBody(): BufferGeometry {
  const b = new GeoBuilder();
  // Boots + legs.
  for (const sx of [-0.085, 0.085]) {
    b.box(0.12, 0.07, 0.16, xf(sx, 0.035, 0.02), BOOT);
    b.box(0.1, 0.2, 0.11, xf(sx, 0.17, 0), JEANS);
  }
  // Torso: vest with a reflective stripe and straps.
  b.box(0.34, 0.27, 0.22, xf(0, 0.405, 0), VEST, (_x, y, _z, _nx, _ny, nz) => (Math.abs(y - 0.37) < 0.025 && nz > -0.5 ? STRIPE : -1));
  b.box(0.36, 0.04, 0.23, xf(0, 0.29, 0), 0x6b4a2a);
  b.box(0.05, 0.04, 0.01, xf(0, 0.29, 0.117), 0xe2b23f);
  // Left arm (the right one holds the tool and is part of the tool model).
  b.box(0.08, 0.2, 0.09, xf(-0.21, 0.42, 0, 0, 0, -0.12), VEST);
  b.ball(xf(-0.23, 0.31, 0, 0, 0, 0, 0.045), SKIN, 6, 4);
  // Head, ears, nose, cheeks.
  b.ball(xf(0, 0.655, 0, 0, 0, 0, 0.135, 0.13, 0.125), SKIN, 10, 8);
  for (const sx of [-0.13, 0.13]) b.ball(xf(sx, 0.65, 0, 0, 0, 0, 0.03), SKIN, 5, 4);
  b.ball(xf(0, 0.63, 0.13, 0, 0, 0, 0.032), 0xe8a07a, 6, 4);
  for (const sx of [-0.075, 0.075]) b.ball(xf(sx, 0.615, 0.1, 0, 0, 0, 0.025, 0.018, 0.01), 0xff9a8a, 5, 3);
  // Smile.
  b.box(0.05, 0.012, 0.01, xf(0, 0.585, 0.122), 0x7a3a2a);
  // Helmet: dome, brim, ridge, lamp.
  b.dome(xf(0, 0.7, 0, 0, 0, 0, 0.155, 0.125, 0.15), HELMET, 10, 4);
  b.cyl(0.175, 0.175, 0.025, 12, xf(0, 0.705, 0.005), 0xf0b020);
  b.box(0.03, 0.03, 0.3, xf(0, 0.815, 0), 0xf0b020);
  b.cyl(0.045, 0.05, 0.04, 8, xf(0, 0.76, 0.15, PI / 2, 0, 0), DARK);
  b.cyl(0.035, 0.035, 0.012, 8, xf(0, 0.76, 0.172, PI / 2, 0, 0), 0xfff6c0);
  return b.build();
}

/** Eyes (blink by scaling y about their centre). Origin at the eye line. */
export function buildMinerEyes(): BufferGeometry {
  const b = new GeoBuilder();
  for (const sx of [-0.05, 0.05]) {
    b.ball(xf(sx, 0, 0, 0, 0, 0, 0.022, 0.03, 0.012), DARK, 6, 4);
    b.ball(xf(sx + 0.007, 0.01, 0.009, 0, 0, 0, 0.007), 0xffffff, 4, 3);
  }
  return b.build();
}

/**
 * Tool for a tier, in tool-pivot space: grip (with the hand) at the origin, pointing along +y.
 * Returns the geometry; the tip distance (for the laser beam) is TOOL_TIP[tier].
 */
export const TOOL_TIP = [0.5, 0.46, 0.36, 0.38, 0.38, 0.4, 0.34, 0.36];

export function buildTool(tier: number): BufferGeometry {
  const b = new GeoBuilder();
  b.ball(xf(0, 0, 0, 0, 0, 0, 0.045), SKIN, 6, 4);
  b.box(0.075, 0.11, 0.08, xf(0, -0.075, 0), VEST);
  switch (Math.max(0, Math.min(TOOL_MODELS - 1, tier | 0))) {
    case 0: // Shovel
      b.cyl(0.016, 0.016, 0.36, 5, xf(0, 0.17, 0), WOOD);
      b.box(0.13, 0.13, 0.016, xf(0, 0.41, 0), STEEL);
      b.cone(0.065, 0.06, 4, xf(0, 0.505, 0, 0, PI / 4, 0, 1, 1, 0.18), STEEL);
      b.box(0.08, 0.02, 0.03, xf(0, 0.34, 0), 0x8a8f99);
      break;
    case 1: // Pickaxe
      b.cyl(0.017, 0.017, 0.42, 5, xf(0, 0.2, 0), WOOD);
      b.box(0.17, 0.035, 0.035, xf(0.07, 0.42, 0, 0, 0, -0.18), STEEL);
      b.box(0.17, 0.035, 0.035, xf(-0.07, 0.42, 0, 0, 0, 0.18), STEEL);
      b.cone(0.022, 0.07, 4, xf(0.18, 0.385, 0, 0, 0, -PI / 2 - 0.35), STEEL);
      b.cone(0.022, 0.07, 4, xf(-0.18, 0.385, 0, 0, 0, PI / 2 + 0.35), STEEL);
      b.box(0.05, 0.05, 0.05, xf(0, 0.43, 0), 0x8a8f99);
      break;
    case 2: // Iron Drill
    case 3: // Steel Drill
    case 4: // Diamond Drill
    case 5: { // Plasma Drill
      const body = [0x6b6f78, 0x3f7fd8, 0xf2f4f8, 0x6a3fb8][tier - 2];
      const bit = [0x9aa0aa, 0xd8dde6, 0x9ff6ff, 0xff5fd2][tier - 2];
      b.cyl(0.065, 0.07, 0.17, 8, xf(0, 0.1, 0), body);
      b.box(0.04, 0.09, 0.05, xf(0.06, -0.01, 0, 0, 0, 0.3), DARK);
      b.cyl(0.075, 0.075, 0.025, 8, xf(0, 0.19, 0), DARK);
      if (tier === 4) b.octa(0.07, xf(0, 0.29, 0, 0, 0, 0, 0.8, 1.5, 0.8), bit);
      else {
        b.cone(0.055, 0.17, 7, xf(0, 0.29, 0), bit);
        for (let i = 0; i < 2; i++) b.torus(0.04 - i * 0.012, 0.008, 3, 8, PI * 2, xf(0, 0.25 + i * 0.05, 0, PI / 2, 0, 0), tier === 5 ? 0xffd2f4 : 0x7a7f88);
      }
      if (tier === 5) for (let i = 0; i < 3; i++) b.torus(0.072, 0.01, 3, 10, PI * 2, xf(0, 0.04 + i * 0.05, 0, PI / 2, 0, 0), 0xff8ae6);
      break;
    }
    default: { // Laser / Void Laser
      const voidL = tier >= 7;
      const body = voidL ? 0x3a2a5c : 0xf2f4f8;
      const lens = voidL ? 0xc89bff : 0xff4a4a;
      b.box(0.09, 0.22, 0.09, xf(0, 0.14, 0), body);
      b.box(0.05, 0.1, 0.07, xf(0.06, 0.02, 0, 0, 0, 0.5), voidL ? 0x241a3a : 0x8a8f99);
      b.cyl(0.04, 0.05, 0.08, 8, xf(0, 0.28, 0), voidL ? 0x241a3a : 0x6b6f78);
      b.cyl(0.035, 0.035, 0.02, 8, xf(0, 0.325, 0), lens);
      b.box(0.1, 0.02, 0.1, xf(0, 0.2, 0), lens);
      if (voidL) for (let i = 0; i < 4; i++) b.ball(xf(Math.cos(i * 1.6) * 0.05, 0.08 + i * 0.04, 0.047, 0, 0, 0, 0.008), 0xffffff, 3, 2);
    }
  }
  return b.build();
}

export interface MinerOverride {
  active: boolean;
  /** World position of the feet. */
  x: number;
  y: number;
  visible: boolean;
  spin: number;
  squash: number;
}

/** The miner model + animation state. */
export class MinerModel {
  readonly root = new Group();
  private readonly body: Mesh;
  private readonly eyes: Mesh;
  private readonly toolPivot = new Group();
  private readonly tool: Mesh;
  private readonly beam: Mesh;
  private readonly toolCache: (BufferGeometry | null)[] = new Array(TOOL_MODELS).fill(null);
  private tier = -1;
  private turn = 0;
  private t = 0;
  private walkPhase = 0;
  private liftZ = 0;
  private swing = 0;
  private blinkIn = 2.5;
  private blinkT = 0;
  private squashT = 0;
  private toolAngle = 0.5;
  // Heavy-break detection: the last dig target, its progress slope and the impact squash.
  private hadTgt = false;
  private tgtX = 0;
  private tgtY = 0;
  private tgtProg = 0;
  private tgtStartProg = 0;
  private tgtStartT = 0;
  private tgtLastT = 0;
  private impactT = 0;
  private impactK = 0;
  private readonly dmg: DamagedCellView[] = [
    { x: 0, y: 0, progress: 0 },
    { x: 0, y: 0, progress: 0 },
    { x: 0, y: 0, progress: 0 },
    { x: 0, y: 0, progress: 0 },
  ];
  readonly override: MinerOverride = { active: false, x: 0, y: 0, visible: true, spin: 0, squash: 0 };

  constructor(mat: Material, glowMat: Material) {
    this.root.name = 'miner';
    this.body = new Mesh(buildMinerBody(), mat);
    this.body.name = 'miner-body';
    this.eyes = new Mesh(buildMinerEyes(), mat);
    this.eyes.name = 'miner-eyes';
    this.eyes.position.set(0, 0.665, 0.115);
    this.body.add(this.eyes);
    this.root.add(this.body);
    this.tool = new Mesh(new BufferGeometry(), mat);
    this.tool.name = 'miner-tool';
    this.toolPivot.add(this.tool);
    const beamGeo = new BoxGeometry(0.035, 1, 0.035);
    beamGeo.translate(0, 0.5, 0);
    const bb = new GeoBuilder().add(beamGeo, xf(0, 0, 0), 0xff4a4a);
    this.beam = new Mesh(bb.build(), glowMat);
    this.beam.name = 'miner-beam';
    this.beam.visible = false;
    this.toolPivot.add(this.beam);
    this.root.add(this.toolPivot);
    this.setTier(0);
  }

  setTier(tier: number): void {
    const t = Math.max(0, Math.min(TOOL_MODELS - 1, tier | 0));
    if (t === this.tier) return;
    this.tier = t;
    let g = this.toolCache[t];
    if (!g) g = this.toolCache[t] = buildTool(t);
    this.tool.geometry = g;
  }

  /** Strike moment (block:hit / break): a quick squash. */
  hit(): void {
    this.squashT = 0.14;
  }

  /** Heavy break: deeper squash, dip and tool recoil, strength 0..1. */
  impact(k: number): void {
    const s = k < 0 ? 0 : k > 1 ? 1 : k;
    if (s <= 0) return;
    this.impactK = Math.max(s, this.impactT > 0 ? this.impactK : 0);
    this.impactT = IMPACT_SQUASH_S;
  }

  /** Impact squash running (tests). */
  get impacting(): boolean {
    return this.impactT > 0;
  }

  /**
   * Watch the dig target: when it changes or ends after real progress and the old cell is no
   * longer remembered as damaged (PlayerApi.damaged drops broken cells), it broke. Its seconds per
   * block come from the progress slope while it was dug. Zero alloc.
   */
  private watchBreak(p: PlayerApi): void {
    const tgt = p.digTarget;
    if (this.hadTgt && (!tgt || tgt.x !== this.tgtX || tgt.y !== this.tgtY)) {
      this.hadTgt = false;
      if (this.tgtProg >= 0.3 && !this.remembered(p, this.tgtX, this.tgtY)) {
        const dp = this.tgtProg - this.tgtStartProg;
        const dur = this.tgtLastT - this.tgtStartT;
        const est = dp > 0.05 && dur > 0 ? dur / dp : 0;
        this.impact(heavyBreakStrength(est));
      }
    }
    if (tgt) {
      if (!this.hadTgt) {
        this.hadTgt = true;
        this.tgtX = tgt.x;
        this.tgtY = tgt.y;
        this.tgtStartProg = tgt.progress;
        this.tgtStartT = this.t;
      }
      this.tgtProg = tgt.progress;
      this.tgtLastT = this.t;
    }
  }

  private remembered(p: PlayerApi, x: number, y: number): boolean {
    if (typeof p.damaged !== 'function') return this.tgtProg < 0.85;
    const n = p.damaged(this.dmg);
    for (let i = 0; i < n; i++) if (this.dmg[i].x === x && this.dmg[i].y === y) return true;
    return false;
  }

  update(dt: number, p: PlayerApi, tier: number): void {
    this.setTier(tier);
    this.t += dt;
    const o = this.override;
    const facing = p.facing;
    const mode = p.mode;
    const r = this.root;
    r.visible = o.active ? o.visible : true;
    let fx = p.renderX;
    let fy = p.renderY - 0.5;
    if (o.active) {
      fx = o.x;
      fy = o.y;
    }
    // Facing: three-quarter turn toward the walking direction.
    const wantTurn = mode === 'lift' ? 0 : facing * 0.6;
    this.turn += (wantTurn - this.turn) * (1 - Math.exp(-12 * dt));
    this.body.rotation.y = this.turn;

    if (!o.active) this.watchBreak(p);
    else this.hadTgt = false;

    // Bob / breathing / squash.
    const walking = mode === 'walk' || mode === 'autoWalk';
    if (walking) this.walkPhase += dt * 15;
    let bob = walking ? Math.abs(Math.sin(this.walkPhase)) * 0.055 : 0;
    if (mode === 'float') bob = Math.sin(this.t * 3) * 0.04;
    let sy = 1 + Math.sin(this.t * 2.4) * 0.012;
    let sx = 1;
    if (this.squashT > 0) {
      this.squashT = Math.max(0, this.squashT - dt);
      const k = Math.sin((this.squashT / 0.14) * PI);
      sy -= 0.09 * k;
      sx += 0.06 * k;
    }
    let recoil = 0;
    if (this.impactT > 0) {
      this.impactT = Math.max(0, this.impactT - dt);
      const e = impactSquash(1 - this.impactT / IMPACT_SQUASH_S) * this.impactK;
      sy -= 0.17 * e;
      sx += 0.11 * e;
      if (e > 0) {
        bob -= 0.035 * e;
        recoil = 0.32 * e;
      }
    }
    if (o.active && o.squash > 0) {
      sy -= 0.3 * o.squash;
      sx += 0.22 * o.squash;
    }
    this.body.scale.set(sx, sy, sx);
    // Riding the lift underground: on the cut face, matching the cage (src/render/fx.ts LIFT_FACE_Z).
    const zWant = mode === 'lift' && fy < -1.5 && !o.active ? 0.62 : 0;
    this.liftZ += (zWant - this.liftZ) * (1 - Math.exp(-10 * dt));
    r.position.set(fx, fy + bob, this.liftZ);
    r.rotation.z = o.active ? o.spin : walking ? Math.sin(this.walkPhase) * 0.05 : 0;

    // Blink.
    this.blinkIn -= dt;
    if (this.blinkIn <= 0) {
      this.blinkT = 0.13;
      this.blinkIn = 2.2 + ((this.t * 7.13) % 2.6);
    }
    if (this.blinkT > 0) this.blinkT = Math.max(0, this.blinkT - dt);
    this.eyes.scale.y = this.blinkT > 0 ? 0.12 : 1;

    // Tool.
    const drill = this.tier >= 2;
    const laser = this.tier >= 6;
    const tp = this.toolPivot;
    tp.position.set(facing * 0.2, 0.36 * sy, 0.1);
    const tgt = p.digTarget;
    let want: number;
    this.beam.visible = false;
    if (mode === 'dig' && tgt && !o.active) {
      const dx = tgt.x + 0.5 - fx - facing * 0.2;
      const dy = -(tgt.y + 0.5) - (fy + 0.36);
      const aim = Math.atan2(-dx, dy);
      if (drill) {
        want = aim + Math.sin(this.t * 70) * 0.05;
        if (laser) {
          const dist = Math.sqrt(dx * dx + dy * dy) - TOOL_TIP[this.tier];
          if (dist > 0.05) {
            this.beam.visible = true;
            this.beam.position.set(0, TOOL_TIP[this.tier], 0);
            this.beam.scale.set(1 + Math.sin(this.t * 40) * 0.25, dist, 1);
          }
        }
        if (Math.sin(this.t * 22) > 0.95) this.squashT = Math.max(this.squashT, 0.06);
      } else {
        // Raise slowly, strike fast; the strike lands on the target direction.
        this.swing += dt / 0.3;
        if (this.swing >= 1) {
          this.swing -= 1;
          this.hit();
        }
        const s = this.swing;
        const raise = s < 0.7 ? s / 0.7 : 1 - (s - 0.7) / 0.3;
        const ease = raise * raise * (3 - 2 * raise);
        const down = tgt.y > p.y;
        const back = down ? facing * 2.0 : facing * 1.9;
        want = aim + back * ease;
      }
    } else if (mode === 'fall') {
      want = facing * 0.25;
      this.swing = 0;
    } else {
      want = drill ? facing * -2.4 : facing * 0.55;
      this.swing = 0.3;
    }
    // Shortest-arc smoothing.
    let d = want - this.toolAngle;
    while (d > PI) d -= 2 * PI;
    while (d < -PI) d += 2 * PI;
    this.toolAngle += d * (1 - Math.exp(-(mode === 'dig' ? 40 : 10) * dt));
    // Heavy-break recoil: the tool kicks back toward the miner's back for a moment.
    tp.rotation.z = this.toolAngle + facing * recoil;
  }

  dispose(): void {
    this.body.geometry.dispose();
    this.eyes.geometry.dispose();
    for (const g of this.toolCache) g?.dispose();
    this.beam.geometry.dispose();
  }
}
