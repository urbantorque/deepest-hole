/**
 * Lane A render: pooled particles (SPEC §14 juice, §18: pooled, <= 200 alive, zero alloc per frame).
 * One pool (flat typed arrays) drawn by two InstancedMeshes, both with per-instance alpha:
 *  - `mesh`: faceted low-poly chunks, lit by the sun direction in the vertex shader (debris, coins,
 *    gems, drifting ore). Debris arcs, bounces once or twice on the floor found at spawn, and fades.
 *  - `glow`: soft camera-facing quads with a radial falloff computed in the shader (no texture).
 *    Each instance is additive (sparkles, flashes, gold/crystal shards, drill sparks, laser embers,
 *    the laser scorch) or normal (dust, puffs, poofs) through premultiplied blending, one draw call.
 * Kinds: debris (block colour, gravity, bounce), sparkle (rare ore, twinkle), poof (gas blast), trail
 * (worm boost), dust (rumble), gold / crystal shards (events), flash (fault-line chain ripple), coin
 * (pots), drift (pulled ore), spark (drill hits), ember (laser hits), puff (dig dust), gem (ore pop),
 * ring (Roadmap Phase 3: temple chimes, the Mother Lode).
 * Extras (Roadmap Phase 3, lane V): persistent instances that are not pool particles (Void debris,
 * the Mother Lode beacon, voidfx.ts) are appended after the pool in the same two draw calls, into
 * capacity reserved for them at construction (`extraChunks`, `extraQuads`).
 */
import {
  AddEquation,
  Color,
  CustomBlending,
  DynamicDrawUsage,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import type { ParticlesApi } from '../core/contracts';

export const P_DEBRIS = 0;
export const P_SPARKLE = 1;
export const P_POOF = 2;
export const P_TRAIL = 3;
export const P_DUST = 4;
export const P_GOLD = 5;
export const P_SHARD = 6;
export const P_FLASH = 7;
export const P_COIN = 8;
export const P_DRIFT = 9;
export const P_SPARK = 10;
export const P_EMBER = 11;
export const P_PUFF = 12;
export const P_GEM = 13;
export const P_RING = 14;
export const KIND_COUNT = 15;

/** Quad shapes in the glow shader (aFx.y). */
export const SHAPE_DOT = 0;
export const SHAPE_STAR = 1;
export const SHAPE_STREAK = 2;
export const SHAPE_RING = 3;

export type AmbientKind = 'gold' | 'crystal' | 'dust' | 'none';

// ---- per-kind tables (index = kind) ----------------------------------------------------------
//                                 DEB  SPK  POOF TRL  DUST GOLD SHRD FLSH COIN DRFT SPRK EMBR PUFF GEM  RING
const GRAVITY = new Float32Array([-22, 0.6, 0.3, 0, -1.6, -0.3, -5.5, 0, -18, 0, -14, 0.9, 0.5, -9, 0]);
const DRAG = new Float32Array([0.6, 1.8, 3.2, 2, 0.4, 0.5, 0.2, 0, 0.5, 0, 1.2, 1.6, 4, 1.5, 0]);
/** 1 = faceted lit chunk (`mesh`), 0 = soft quad (`glow`). */
const CHUNK = new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 1, 0]);
/** Quads: 1 = additive glow, 0 = normal (alpha) blend. */
const ADDITIVE = new Uint8Array([0, 1, 0, 1, 0, 1, 1, 1, 0, 0, 1, 1, 0, 0, 1]);
/** Quad shape: 0 soft dot, 1 four-point star, 2 streak along the velocity, 3 ring. */
const SHAPE = new Uint8Array([0, 1, 0, 0, 0, 1, 2, 0, 0, 0, 2, 0, 0, 0, 3]);
/** Quad size factor (a soft dot needs more room than a solid cube of the same nominal size). */
const QUAD_SCALE = new Float32Array([1, 2.4, 1.6, 1.8, 1.9, 2.1, 1, 1.3, 1, 1, 1, 1.7, 1, 1, 1]);
/** Chunks: brightness floor / facet glint (0 = plain lit rock, 1 = glowing gem). */
const CHUNK_GLOW = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0.45, 0.6, 0, 0, 0, 0.7, 0]);
/** Floor bounces allowed (0 = no floor) and restitution. */
const MAX_BOUNCES = new Uint8Array([2, 0, 0, 0, 0, 0, 0, 0, 2, 0, 1, 0, 0, 0, 0]);
const RESTITUTION = new Float32Array([0.38, 0, 0, 0, 0, 0, 0, 0, 0.45, 0, 0.3, 0, 0, 0, 0]);
/** Kinds that give way first when the pool is nearly full (keeps room for gems and sparkles). */
const FILLER = new Uint8Array([1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, 0]);
/** Pool slots only non-filler kinds may use. */
export const POOL_RESERVE = 16;
/** Gem pop: seconds of flying out of the face before homing to the miner. */
export const GEM_POP_S = 0.2;
/** Below this upward speed a bounce settles instead. */
const SETTLE_VY = 0.45;
/** A floor holds a particle this far (cells) past its column's edges, then it falls by. */
export const FLOOR_SLACK = 0.45;

const _c = new Color();
const TAU = Math.PI * 2;

/** Simple deterministic PRNG for particle spread (no Math.random dependence in tests). */
class Lcg {
  private s = 0x2545f491;
  next(): number {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
}

export interface ViewRect {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
}

export type SolidFn = (x: number, y: number) => boolean;

/**
 * Persistent instances drawn with the pool (Roadmap Phase 3: Void debris, the Mother Lode beacon).
 * writeExtras runs once per update(), after the pooled particles, and appends with addChunk/addQuad.
 */
export interface ParticleExtras {
  writeExtras(p: Particles): void;
}

/**
 * Floor under world point (wx, wy): checks the cell containing the point (a point on a top face
 * lands there; one inside rock gets no floor), then at most `maxCells` cells below it, and returns
 * the top face (world y) of the first solid one, or NaN (no bounce) when there is none.
 */
export function floorBelow(isSolid: SolidFn | null, wx: number, wy: number, maxCells = 3): number {
  if (!isSolid || !Number.isFinite(wx) || !Number.isFinite(wy)) return NaN;
  const col = Math.floor(wx);
  const row0 = Math.floor(-wy);
  for (let k = 0; k <= maxCells; k++) {
    const r = row0 + k;
    if (isSolid(col, r)) {
      const top = -r;
      return top <= wy + 1e-6 ? top : NaN;
    }
  }
  return NaN;
}

/**
 * Vertical speed after a floor contact: reflected and damped by `restitution`, or 0 (settle) once
 * the rebound would be too small to read.
 */
export function bounceVy(vy: number, restitution: number): number {
  const up = -vy * restitution;
  return up > SETTLE_VY ? up : 0;
}

/**
 * Per-instance alpha over a particle's life. t = life left / max life (1 at spawn, 0 at death);
 * `seed` decorrelates twinkles. Every kind ends at (near) 0, so nothing pops out of existence.
 */
export function particleAlpha(kind: number, t: number, seed: number): number {
  const tt = t < 0 ? 0 : t > 1 ? 1 : t;
  const u = 1 - tt;
  switch (kind) {
    case P_DEBRIS:
    case P_COIN:
      return tt < 0.35 ? tt / 0.35 : 1;
    case P_GEM:
    case P_DRIFT:
      return tt < 0.15 ? tt / 0.15 : 1;
    case P_SPARKLE:
    case P_GOLD:
      return (0.55 + 0.45 * Math.abs(Math.sin(tt * 9 + seed))) * Math.min(1, tt * 3) * Math.min(1, u * 10 + 0.2);
    case P_POOF:
      return Math.min(1, u * 6) * Math.pow(tt, 1.2) * 0.85;
    case P_PUFF:
      return Math.min(1, u * 6) * Math.pow(tt, 1.2) * 0.5;
    case P_DUST:
      return Math.min(1, u * 5) * Math.min(1, tt * 2.5) * 0.65;
    case P_TRAIL:
      return tt * 0.9;
    case P_SHARD:
      return Math.min(1, u * 5) * Math.min(1, tt * 3);
    case P_FLASH:
      return tt * tt;
    case P_SPARK:
      return tt;
    case P_EMBER:
      return Math.min(1, u * 5) * tt * (0.72 + 0.28 * Math.sin(seed * 7 + tt * 40));
    case P_RING:
      return Math.min(1, u * 10 + 0.25) * Math.pow(tt, 0.8);
    default:
      return tt;
  }
}

// ---- materials -------------------------------------------------------------------------------

const BLEND = {
  transparent: true,
  depthWrite: false,
  blending: CustomBlending,
  blendEquation: AddEquation,
  blendSrc: OneFactor,
  blendDst: OneMinusSrcAlphaFactor,
} as const;

/** Lit faceted chunks: sun-direction Lambert + facet glint for glowing kinds, premultiplied alpha. */
function createChunkMaterial(): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec4 aCol;
      attribute float aGlow;
      varying vec4 vCol;
      varying float vShade;
      void main() {
        vec3 n = normalize(mat3(instanceMatrix) * normal + vec3(0.0, 1e-5, 0.0));
        float l = max(dot(n, vec3(-0.32, 0.58, 0.75)), 0.0);
        float spec = pow(max(dot(n, vec3(-0.16, 0.3, 0.94)), 0.0), 14.0);
        vShade = mix(0.48 + 0.66 * l, 0.95 + 0.25 * l, aGlow) + spec * (0.12 + 0.9 * aGlow);
        vCol = aCol;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vCol;
      varying float vShade;
      void main() {
        vec3 c = linearToOutputTexel(vec4(vCol.rgb * vShade, 1.0)).rgb;
        gl_FragColor = vec4(c * vCol.a, vCol.a);
      }
    `,
    ...BLEND,
  });
  m.name = 'particles-chunk';
  return m;
}

/** Soft quads: radial falloff (dot / star / streak) with a hot core; per-instance additive switch. */
function createGlowMaterial(): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexShader: /* glsl */ `
      attribute vec4 aCol;
      attribute vec2 aFx;
      varying vec4 vCol;
      varying vec2 vFx;
      varying vec2 vQ;
      void main() {
        vQ = uv * 2.0 - 1.0;
        vCol = aCol;
        vFx = aFx;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vCol;
      varying vec2 vFx;
      varying vec2 vQ;
      void main() {
        vec2 q = vQ;
        float d2 = dot(q, q);
        float f;
        float core;
        if (vFx.y < 0.5) {
          f = max(0.0, 1.0 - d2);
          f *= f;
          core = f * f;
        } else if (vFx.y < 1.5) {
          float ax = abs(q.x);
          float ay = abs(q.y);
          core = exp(-d2 * 9.0);
          float rays = max(exp(-ax * 18.0) * (1.0 - ay), exp(-ay * 18.0) * (1.0 - ax));
          f = clamp(max(core, rays * 0.85), 0.0, 1.0);
        } else if (vFx.y < 2.5) {
          float ax = abs(q.x);
          float ay = abs(q.y);
          f = max(0.0, 1.0 - ax * ax) * max(0.0, 1.0 - ay * ay);
          f *= f;
          core = f * f;
        } else {
          float rd = (sqrt(d2) - 0.7) / 0.13;
          f = exp(-rd * rd) * (1.0 - smoothstep(0.9, 1.0, sqrt(d2)));
          core = f * f * 0.5;
        }
        vec3 rgb = mix(vCol.rgb, vec3(1.0), core * 0.55 * vFx.x);
        vec3 c = linearToOutputTexel(vec4(rgb, 1.0)).rgb;
        float a = vCol.a * f;
        gl_FragColor = vec4(c * a, a * (1.0 - vFx.x));
      }
    `,
    ...BLEND,
  });
  m.name = 'particles-glow';
  return m;
}

export class Particles implements ParticlesApi {
  readonly max: number;
  readonly ambientMax: number;
  /** Faceted chunks (debris, coins, gems). */
  readonly mesh: InstancedMesh;
  /** Soft quads (glow, dust, sparks, embers, scorch). */
  readonly glow: InstancedMesh;
  alive = 0;
  readonly px: Float32Array;
  readonly py: Float32Array;
  readonly pz: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly vz: Float32Array;
  readonly life: Float32Array;
  readonly maxLife: Float32Array;
  readonly size: Float32Array;
  private readonly rot: Float32Array;
  private readonly spin: Float32Array;
  private readonly rot2: Float32Array;
  private readonly spin2: Float32Array;
  private readonly sxA: Float32Array;
  private readonly syA: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  readonly kind: Uint8Array;
  /** Floor (world y of a top face) found at spawn, NaN = none; its column; bounces so far. */
  readonly floorY: Float32Array;
  private readonly floorX: Float32Array;
  readonly bounces: Uint8Array;
  private readonly chunkCol: InstancedBufferAttribute;
  private readonly chunkGlow: InstancedBufferAttribute;
  private readonly glowCol: InstancedBufferAttribute;
  private readonly glowFx: InstancedBufferAttribute;
  private ambientAlive = 0;
  private ambientKind: AmbientKind = 'none';
  private ambientAcc = 0;
  private readonly rnd = new Lcg();
  private solid: SolidFn | null = null;
  private time = 0;
  // Laser scorch (one quad outside the pool, refreshed every frame while lasering).
  private scorchX = 0;
  private scorchY = 0;
  private scorchWant = 0;
  private scorchA = 0;
  private scorchFresh = false;
  private readonly scorchRgb = new Float32Array(3);
  /** Visible region, set by the renderer each frame (ambient spawns fill it). */
  readonly view: ViewRect = { cx: 25.5, cy: -5, halfW: 11, halfH: 6.2 };
  /** Where popped gems fly to (the miner), set by the renderer each frame. */
  readonly homePos = { x: 25.5, y: 0.5 };
  /** Instance capacity of `mesh` / `glow`: the pool plus the scorch plus room for extras. */
  readonly chunkCap: number;
  readonly quadCap: number;
  /** Extra instance writers (set once by the renderer; iterated per update, never reallocated). */
  extras: readonly ParticleExtras[] = [];
  /** Write cursors while extras append (valid inside writeExtras only). */
  private wc = 0;
  private wq = 0;

  constructor(max = 200, extraChunks = 0, extraQuads = 0) {
    this.max = max;
    this.chunkCap = max + Math.max(0, extraChunks | 0);
    this.quadCap = max + 1 + Math.max(0, extraQuads | 0);
    this.ambientMax = Math.floor(max * 0.35);
    this.px = new Float32Array(max);
    this.py = new Float32Array(max);
    this.pz = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.vz = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.rot2 = new Float32Array(max);
    this.spin2 = new Float32Array(max);
    this.sxA = new Float32Array(max);
    this.syA = new Float32Array(max);
    this.cr = new Float32Array(max);
    this.cg = new Float32Array(max);
    this.cb = new Float32Array(max);
    this.kind = new Uint8Array(max);
    this.floorY = new Float32Array(max);
    this.floorX = new Float32Array(max);
    this.bounces = new Uint8Array(max);

    const chunkGeo = new IcosahedronGeometry(0.6, 0);
    this.chunkCol = new InstancedBufferAttribute(new Float32Array(this.chunkCap * 4), 4);
    this.chunkGlow = new InstancedBufferAttribute(new Float32Array(this.chunkCap), 1);
    chunkGeo.setAttribute('aCol', this.chunkCol);
    chunkGeo.setAttribute('aGlow', this.chunkGlow);
    this.mesh = new InstancedMesh(chunkGeo, createChunkMaterial(), this.chunkCap);

    const cap = this.quadCap; // pool + the laser scorch + extras
    const quadGeo = new PlaneGeometry(1, 1);
    this.glowCol = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    this.glowFx = new InstancedBufferAttribute(new Float32Array(cap * 2), 2);
    quadGeo.setAttribute('aCol', this.glowCol);
    quadGeo.setAttribute('aFx', this.glowFx);
    this.glow = new InstancedMesh(quadGeo, createGlowMaterial(), cap);

    for (const a of [this.chunkCol, this.chunkGlow, this.glowCol, this.glowFx]) a.setUsage(DynamicDrawUsage);
    for (const m of [this.mesh, this.glow]) {
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
    }
    this.mesh.renderOrder = 3;
    this.glow.renderOrder = 4;
    this.mesh.name = 'particles';
    this.glow.name = 'particles-glow';
  }

  /** World solidity for debris floors (renderer: ctx.world.isSolid). */
  setSolid(fn: SolidFn | null): void {
    this.solid = fn;
  }

  /** Miner position popped gems home to (renderer: player.renderX/renderY each frame). */
  home(x: number, y: number): void {
    this.homePos.x = x;
    this.homePos.y = y;
  }

  private isAmbient(k: number): boolean {
    return k === P_GOLD || k === P_SHARD || k === P_DUST;
  }

  /** Spawn one particle; returns its slot, or -1 when the pool is full. */
  spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, hex: number): number {
    const amb = this.isAmbient(kind);
    if (this.alive >= this.max) return -1;
    if (amb && this.ambientAlive >= this.ambientMax) return -1;
    if (FILLER[kind] === 1 && this.alive >= this.max - POOL_RESERVE) return -1;
    const i = this.alive++;
    if (amb) this.ambientAlive++;
    const r = this.rnd;
    this.kind[i] = kind;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.rot[i] = r.next() * TAU;
    this.spin[i] = (r.next() - 0.5) * 14;
    this.rot2[i] = r.next() * TAU;
    this.spin2[i] = (r.next() - 0.5) * 10;
    this.sxA[i] = 1;
    this.syA[i] = 1;
    this.floorY[i] = NaN;
    this.floorX[i] = 0;
    this.bounces[i] = 0;
    _c.setHex(hex);
    this.cr[i] = _c.r;
    this.cg[i] = _c.g;
    this.cb[i] = _c.b;
    return i;
  }

  /** Rock look for a chunk: uneven proportions and a per-chunk shade/hue jitter (lit rock, not a flat cube). */
  private rockify(i: number, shade: number): void {
    const r = this.rnd;
    this.sxA[i] = 0.75 + r.next() * 0.55;
    this.syA[i] = 0.65 + r.next() * 0.45;
    const lum = 1 + (r.next() - 0.5) * 2 * shade;
    this.cr[i] *= lum * (1 + (r.next() - 0.5) * 0.08);
    this.cg[i] *= lum * (1 + (r.next() - 0.5) * 0.08);
    this.cb[i] *= lum * (1 + (r.next() - 0.5) * 0.08);
  }

  /**
   * Floor for a bouncing particle, computed once at spawn: the column it is predicted to land in
   * (ballistic estimate from its launch velocity), scanning at most 3 cells down. NaN = no bounce.
   */
  land(i: number): void {
    const solid = this.solid;
    if (!solid) return;
    const x0 = this.px[i];
    const y0 = this.py[i];
    let f = floorBelow(solid, x0, y0, 3);
    let col = Math.floor(x0);
    const g = -GRAVITY[this.kind[i]];
    if (g > 0) {
      const h = Math.max(0, y0 - (f === f ? f : y0 - 2));
      const vy0 = this.vy[i];
      const t = (vy0 + Math.sqrt(vy0 * vy0 + 2 * g * h)) / g;
      const xl = x0 + this.vx[i] * t * 0.8;
      const cl = Math.floor(xl);
      if (cl !== col) {
        f = floorBelow(solid, xl, y0, 3);
        col = cl;
      }
    }
    this.floorY[i] = f;
    this.floorX[i] = col;
  }

  // ---- ParticlesApi -------------------------------------------------------------------------

  /** Generic burst (other lanes, misc fx): chunky lit debris that bounces where it can. */
  burst(wx: number, wy: number, color: number, count: number, speed = 1): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = r.next() * TAU;
      const s = (1.8 + r.next() * 3.2) * speed;
      const i = this.spawn(
        P_DEBRIS,
        wx + (r.next() - 0.5) * 0.6,
        wy + (r.next() - 0.5) * 0.6,
        0.55 + r.next() * 0.1,
        Math.cos(a) * s,
        Math.abs(Math.sin(a)) * s + 1.5,
        r.next() * 1.2,
        0.55 + r.next() * 0.4,
        0.07 + r.next() * 0.08,
        color,
      );
      if (i < 0) return;
      this.rockify(i, 0.14);
      this.land(i);
    }
  }

  /**
   * Break debris for cell (cx, cy) (already cleared): chunks of varied size (a few big ones on
   * heavy breaks) that arc out of the hole, bounce on the floor below and fade. strength 0..1.
   */
  debris(cx: number, cy: number, color: number, count: number, strength: number): void {
    const r = this.rnd;
    const wx = cx + 0.5;
    const wy = -(cy + 0.5);
    const big = strength > 0.65 ? 2 : strength > 0.25 ? 1 : 0;
    const speed = 0.9 + 0.4 * strength;
    for (let k = 0; k < count; k++) {
      const isBig = k < big;
      const a = (0.08 + r.next() * 0.84) * Math.PI;
      const s = (1.5 + r.next() * 2.6) * speed * (isBig ? 0.65 : 1);
      const size = isBig ? 0.19 + r.next() * 0.08 : 0.06 + r.next() * 0.1;
      const i = this.spawn(
        P_DEBRIS,
        wx + (r.next() - 0.5) * 0.7,
        wy + (r.next() - 0.5) * 0.7,
        0.53 + r.next() * 0.17,
        Math.cos(a) * s,
        Math.sin(a) * s * 0.85 + 0.9,
        r.next() * 1.1,
        0.8 + r.next() * 0.45 + (isBig ? 0.3 : 0),
        size,
        color,
      );
      if (i < 0) return;
      this.rockify(i, 0.16);
      this.land(i);
    }
  }

  /** Hit chips (Shovel, Pickaxe): small chunks thrown off the face along its normal. */
  chips(x: number, y: number, nx: number, ny: number, color: number, count: number): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = Math.atan2(ny, nx) + (r.next() - 0.5) * 2.1;
      const s = 1.4 + r.next() * 1.8;
      const i = this.spawn(
        P_DEBRIS,
        x + nx * 0.05 + (ny !== 0 ? (r.next() - 0.5) * 0.5 : 0),
        y + ny * 0.05 + (nx !== 0 ? (r.next() - 0.5) * 0.5 : 0),
        0.54 + r.next() * 0.08,
        Math.cos(a) * s,
        Math.sin(a) * s + 1.3,
        r.next() * 0.8,
        0.45 + r.next() * 0.25,
        0.04 + r.next() * 0.045,
        color,
      );
      if (i < 0) return;
      this.rockify(i, 0.12);
      this.land(i);
    }
  }

  /** Soft dust puff (normal blend) at a contact point, lightened toward pale dust. */
  dustPuff(x: number, y: number, nx: number, ny: number, color: number, count: number, size: number): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const i = this.spawn(
        P_PUFF,
        x + nx * 0.12 + (r.next() - 0.5) * 0.25,
        y + ny * 0.12 + (r.next() - 0.5) * 0.25,
        0.6,
        nx * (0.5 + r.next() * 0.5) + (r.next() - 0.5) * 0.6,
        ny * (0.5 + r.next() * 0.5) + 0.25 + r.next() * 0.3,
        0.2,
        0.45 + r.next() * 0.2,
        size * (0.8 + r.next() * 0.4),
        color,
      );
      if (i < 0) return;
      this.cr[i] = this.cr[i] * 0.55 + 0.32;
      this.cg[i] = this.cg[i] * 0.55 + 0.29;
      this.cb[i] = this.cb[i] * 0.55 + 0.25;
    }
  }

  /** Drill sparks: bright additive streaks spraying off the face, skittering once on the floor. */
  sparks(x: number, y: number, nx: number, ny: number, color: number, count: number): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = Math.atan2(ny, nx) + (r.next() - 0.5) * 2.4;
      const s = 3.6 + r.next() * 3.8;
      const i = this.spawn(P_SPARK, x + nx * 0.04, y + ny * 0.04, 0.58, Math.cos(a) * s, Math.sin(a) * s + 1.2, r.next() * 1.2, 0.18 + r.next() * 0.16, 0.05 + r.next() * 0.02, color);
      if (i < 0) return;
      this.land(i);
    }
  }

  /** Laser embers: glowing motes lifting off the scorched face. */
  embers(x: number, y: number, nx: number, ny: number, color: number, count: number): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const i = this.spawn(
        P_EMBER,
        x + nx * 0.06 + (r.next() - 0.5) * 0.2,
        y + ny * 0.06 + (r.next() - 0.5) * 0.2,
        0.58,
        nx * (0.6 + r.next() * 0.8) + (r.next() - 0.5) * 0.9,
        ny * (0.6 + r.next() * 0.8) + 0.3 + r.next() * 0.6,
        0.3 + r.next() * 0.4,
        0.5 + r.next() * 0.35,
        0.045 + r.next() * 0.035,
        color,
      );
      if (i < 0) return;
    }
  }

  /**
   * Laser scorch: a glowing spot on the block face. Call every frame while lasering; it eases to
   * `intensity` (0..1) and fades out by itself once calls stop. Lives outside the pool.
   */
  scorch(x: number, y: number, intensity: number, color: number): void {
    this.scorchX = x;
    this.scorchY = y;
    this.scorchWant = intensity < 0 ? 0 : intensity > 1 ? 1 : intensity;
    this.scorchFresh = true;
    _c.setHex(color);
    this.scorchRgb[0] = _c.r;
    this.scorchRgb[1] = _c.g;
    this.scorchRgb[2] = _c.b;
  }

  /** Current scorch alpha (tests). */
  get scorchAlpha(): number {
    return this.scorchA;
  }

  /** Ore pop: gem-coloured facets burst out of the face toward the camera, then home to the miner. */
  gems(x: number, y: number, color: number, count: number): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const i = this.spawn(
        P_GEM,
        x + (r.next() - 0.5) * 0.3,
        y + (r.next() - 0.5) * 0.3,
        0.6,
        (r.next() - 0.5) * 2.4,
        2 + r.next() * 1.3,
        2.6 + r.next() * 1.1,
        0.95,
        0.12 + r.next() * 0.04,
        color,
      );
      if (i < 0) return;
      this.syA[i] = 1.25; // a little taller than wide: reads as a cut gem
      this.sxA[i] = 0.85;
    }
  }

  sparkle(wx: number, wy: number, color: number, count = 6): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = r.next() * TAU;
      const s = 0.6 + r.next() * 1.6;
      if (this.spawn(P_SPARKLE, wx + (r.next() - 0.5) * 0.5, wy + (r.next() - 0.5) * 0.5, 0.62, Math.cos(a) * s, Math.sin(a) * s + 0.4, 0, 0.5 + r.next() * 0.4, 0.06 + r.next() * 0.05, color) < 0) return;
    }
  }

  ambient(kind: AmbientKind): void {
    this.ambientKind = kind;
  }

  get ambientMode(): AmbientKind {
    return this.ambientKind;
  }

  poof(wx: number, wy: number): void {
    const r = this.rnd;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * TAU + r.next() * 0.3;
      const s = 2.2 + r.next() * 1.8;
      if (this.spawn(P_POOF, wx, wy, 0.6, Math.cos(a) * s, Math.sin(a) * s, 0.5, 0.55 + r.next() * 0.3, 0.22 + r.next() * 0.16, k % 3 === 0 ? 0xb8f27a : 0xf2f2ea) < 0) return;
    }
  }

  trail(wx: number, wy: number, color: number): void {
    const r = this.rnd;
    this.spawn(P_TRAIL, wx + (r.next() - 0.5) * 0.35, wy + (r.next() - 0.5) * 0.5, 0.6, 0, 0.2, 0, 0.5, 0.09 + r.next() * 0.05, color);
  }

  /** Bright expanding flash (fault-line chain ripple). */
  flash(wx: number, wy: number, color: number): void {
    this.spawn(P_FLASH, wx, wy, 0.58, 0, 0, 0, 0.22, 0.9, color);
  }

  /**
   * Expanding ring (Roadmap Phase 3: temple chimes, the Mother Lode): grows from a quarter of `size`
   * to 1.25 x `size` (world units, diameter) over `life` seconds while it fades.
   */
  ring(wx: number, wy: number, color: number, size = 1.2, life = 0.5): void {
    this.spawn(P_RING, wx, wy, 0.6, 0, 0, 0, life, size, color);
  }

  /**
   * Extras only (inside ParticleExtras.writeExtras): one lit faceted chunk, rotation rot about z then
   * rot2 about x, scale (s * sx, s * sy, s). Returns false when the reserved capacity is full.
   */
  addChunk(x: number, y: number, z: number, rot: number, rot2: number, sx: number, sy: number, s: number, r: number, g: number, b: number, a: number, glow: number): boolean {
    if (this.wc >= this.chunkCap) return false;
    this.putChunk(this.wc++, x, y, z, rot, rot2, s * sx, s * sy, s, r, g, b, a, glow);
    return true;
  }

  /**
   * Extras only: one soft quad (rotation c/sn about z, size lx by ly, linear colour, `add` 1 =
   * additive, `shape` SHAPE_*). Returns false when the reserved capacity is full.
   */
  addQuad(x: number, y: number, z: number, c: number, sn: number, lx: number, ly: number, r: number, g: number, b: number, a: number, add: number, shape: number): boolean {
    if (this.wq >= this.quadCap) return false;
    this.wq = this.writeQuad(
      this.glow.instanceMatrix.array as Float32Array,
      this.glowCol.array as Float32Array,
      this.glowFx.array as Float32Array,
      this.wq,
      x, y, z, c, sn, lx, ly, r, g, b, a, add, shape,
    );
    return true;
  }

  /** Ore floating from a block to the miner (Void drift, Magnet pets): arrives in ~0.55 s. */
  drift(wx: number, wy: number, tx: number, ty: number, color: number, count = 3): void {
    const r = this.rnd;
    const life = 0.55;
    for (let k = 0; k < count; k++) {
      const ox = (r.next() - 0.5) * 0.4;
      const oy = (r.next() - 0.5) * 0.4;
      if (this.spawn(P_DRIFT, wx + ox, wy + oy, 0.62, (tx - wx - ox) / life, (ty - wy - oy) / life, 0, life, 0.08 + r.next() * 0.04, color) < 0) return;
    }
  }

  /** Coin shower (pot burst): gold nuggets that bounce. */
  coins(wx: number, wy: number, count: number): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = Math.PI * (0.15 + 0.7 * r.next());
      const s = 3 + r.next() * 3;
      const i = this.spawn(P_COIN, wx, wy, 0.62, Math.cos(a) * s, Math.sin(a) * s + 1, 0.3, 0.7 + r.next() * 0.3, 0.12, k % 4 === 0 ? 0xfff0a0 : 0xffc83a);
      if (i < 0) return;
      this.syA[i] = 0.45; // flat-ish coins
      this.land(i);
    }
  }

  clear(): void {
    this.alive = 0;
    this.ambientAlive = 0;
    this.scorchA = 0;
    this.scorchWant = 0;
    this.scorchFresh = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.glow.count = 0;
    this.glow.visible = false;
  }

  /** Per frame: ambient emitters, integrate (+ floor bounces, gem homing), compact, write instances. Zero alloc. */
  update(dt: number): void {
    this.time += dt;
    this.emitAmbient(dt);
    const hx = this.homePos.x;
    const hy = this.homePos.y;
    let n = this.alive;
    for (let i = 0; i < n; ) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        if (this.isAmbient(this.kind[i])) this.ambientAlive--;
        n--;
        this.moveTo(n, i);
        continue;
      }
      const k = this.kind[i];
      const drag = Math.max(0, 1 - DRAG[k] * dt);
      if (k === P_GEM && this.maxLife[i] - this.life[i] > GEM_POP_S) {
        // Home to the miner: steer the velocity toward a closing speed, pull z back to the face.
        const dx = hx - this.px[i];
        const dy = hy - this.py[i];
        const kk = 1 - Math.exp(-11 * dt);
        this.vx[i] += (dx * 9 - this.vx[i]) * kk;
        this.vy[i] += (dy * 9 - this.vy[i]) * kk;
        this.vz[i] += ((0.62 - this.pz[i]) * 9 - this.vz[i]) * kk;
        if (dx * dx + dy * dy < 0.04) this.life[i] = Math.min(this.life[i], 0.06);
      } else {
        this.vx[i] *= drag;
        this.vy[i] = this.vy[i] * drag + GRAVITY[k] * dt;
        this.vz[i] *= drag;
        if (k === P_GOLD) this.vx[i] += Math.sin(this.life[i] * 3 + i) * 0.6 * dt;
      }
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      this.rot[i] += this.spin[i] * dt;
      this.rot2[i] += this.spin2[i] * dt;
      // Floor contact (debris, coins, sparks): bounce once or twice with damping, then settle.
      const f = this.floorY[i];
      if (f === f && this.vy[i] < 0) {
        const rad = this.size[i] * 0.55 * this.syA[i];
        const fx = this.floorX[i];
        if (this.py[i] - rad <= f && this.px[i] >= fx - FLOOR_SLACK && this.px[i] <= fx + 1 + FLOOR_SLACK) {
          this.py[i] = f + rad;
          if (this.bounces[i] < MAX_BOUNCES[k]) {
            this.bounces[i]++;
            this.vy[i] = bounceVy(this.vy[i], RESTITUTION[k]);
            this.vx[i] *= 0.55;
            this.vz[i] *= 0.4;
            this.spin[i] *= 0.5;
            this.spin2[i] *= 0.5;
            if (this.vy[i] === 0) this.bounces[i] = MAX_BOUNCES[k];
          } else {
            this.vy[i] = 0;
            const rest = Math.max(0, 1 - 10 * dt);
            this.vx[i] *= rest;
            this.vz[i] *= rest;
            this.spin[i] *= rest;
            this.spin2[i] *= rest;
          }
        }
      }
      i++;
    }
    this.alive = n;
    this.writeInstances(n, dt);
  }

  private writeInstances(n: number, dt: number): void {
    const gm = this.glow.instanceMatrix.array as Float32Array;
    const gc = this.glowCol.array as Float32Array;
    const gf = this.glowFx.array as Float32Array;
    const hx = this.homePos.x;
    const hy = this.homePos.y;
    let nc = 0;
    let nq = 0;
    for (let i = 0; i < n; i++) {
      const k = this.kind[i];
      const t = this.life[i] / this.maxLife[i]; // 1 -> 0
      const a = particleAlpha(k, t, i * 1.7);
      let s = this.size[i];
      if (CHUNK[k] === 1) {
        if (k === P_GEM) {
          const age = this.maxLife[i] - this.life[i];
          s *= age < 0.08 ? 0.55 + age * 9 : 1.27 - Math.min(0.27, (age - 0.08) * 2.5);
          const dx = hx - this.px[i];
          const dy = hy - this.py[i];
          const d2 = dx * dx + dy * dy;
          if (age > GEM_POP_S && d2 < 0.36) s *= 0.4 + d2 * 1.66;
        } else if (k !== P_DRIFT) s *= 0.7 + 0.3 * Math.min(1, t / 0.2);
        this.putChunk(nc, this.px[i], this.py[i], this.pz[i], this.rot[i], this.rot2[i], s * this.sxA[i], s * this.syA[i], s, this.cr[i], this.cg[i], this.cb[i], a, CHUNK_GLOW[k]);
        nc++;
        continue;
      }
      s *= QUAD_SCALE[k];
      if (k === P_POOF) s *= 0.6 + (1 - t) * 1.2;
      else if (k === P_PUFF) s *= 0.5 + (1 - t) * 1.5;
      else if (k === P_FLASH) s *= 0.3 + (1 - t) * 1.1;
      else if (k === P_EMBER) s *= 0.6 + 0.4 * t;
      else if (k === P_RING) s *= 0.25 + (1 - t);
      let c: number;
      let sn: number;
      let lx = s;
      let ly = s;
      if (SHAPE[k] === 2) {
        // Streak along the velocity; longer the faster it moves.
        const vx = this.vx[i];
        const vy = this.vy[i];
        const sp = Math.sqrt(vx * vx + vy * vy);
        if (sp > 1e-4) {
          c = vx / sp;
          sn = vy / sp;
        } else {
          c = 1;
          sn = 0;
        }
        lx = s * (1.2 + Math.min(6, sp * 0.9));
        ly = s * 0.45;
      } else if (SHAPE[k] === 1) {
        c = Math.cos(this.rot[i] * 0.25);
        sn = Math.sin(this.rot[i] * 0.25);
      } else {
        c = 1;
        sn = 0;
      }
      nq = this.writeQuad(gm, gc, gf, nq, this.px[i], this.py[i], this.pz[i], c, sn, lx, ly, this.cr[i], this.cg[i], this.cb[i], a, ADDITIVE[k], SHAPE[k]);
    }
    // Laser scorch: eases up while refreshed, fades out fast once lasering stops.
    if (this.scorchFresh) this.scorchA += (this.scorchWant - this.scorchA) * (1 - Math.exp(-14 * dt));
    else this.scorchA = Math.max(0, this.scorchA - dt * 5);
    this.scorchFresh = false;
    if (this.scorchA > 0.01) {
      const sa = this.scorchA;
      const fl = 1 + 0.08 * Math.sin(this.time * 37) + 0.05 * Math.sin(this.time * 23.3);
      const sz = (0.36 + 0.3 * sa) * fl;
      const b = 0.75 + 0.6 * sa;
      const rgb = this.scorchRgb;
      nq = this.writeQuad(gm, gc, gf, nq, this.scorchX, this.scorchY, 0.53, 1, 0, sz, sz, rgb[0] * b, rgb[1] * b, rgb[2] * b, Math.min(1, 0.35 + 0.75 * sa), 1, 0);
    }
    // Extras (Void debris, Mother Lode beacon) go after the pool, in their reserved capacity.
    if (this.extras.length > 0) {
      this.wc = nc;
      this.wq = nq;
      for (let e = 0; e < this.extras.length; e++) this.extras[e].writeExtras(this);
      nc = this.wc;
      nq = this.wq;
    }
    this.mesh.count = nc;
    this.mesh.visible = nc > 0;
    if (nc > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.chunkCol.needsUpdate = true;
      this.chunkGlow.needsUpdate = true;
    }
    this.glow.count = nq;
    this.glow.visible = nq > 0;
    if (nq > 0) {
      this.glow.instanceMatrix.needsUpdate = true;
      this.glowCol.needsUpdate = true;
      this.glowFx.needsUpdate = true;
    }
  }

  /** One chunk instance at slot j: Rz(rot) * Rx(rot2) * scale(sx, sy, sz), column-major. */
  private putChunk(j: number, x: number, y: number, z: number, rot: number, rot2: number, sx: number, sy: number, sz: number, r: number, g: number, b: number, a: number, glow: number): void {
    const mm = this.mesh.instanceMatrix.array as Float32Array;
    const ct = Math.cos(rot);
    const st = Math.sin(rot);
    const cp = Math.cos(rot2);
    const sp = Math.sin(rot2);
    const o = j * 16;
    mm[o] = ct * sx;
    mm[o + 1] = st * sx;
    mm[o + 2] = 0;
    mm[o + 3] = 0;
    mm[o + 4] = -st * cp * sy;
    mm[o + 5] = ct * cp * sy;
    mm[o + 6] = sp * sy;
    mm[o + 7] = 0;
    mm[o + 8] = st * sp * sz;
    mm[o + 9] = -ct * sp * sz;
    mm[o + 10] = cp * sz;
    mm[o + 11] = 0;
    mm[o + 12] = x;
    mm[o + 13] = y;
    mm[o + 14] = z;
    mm[o + 15] = 1;
    const mc = this.chunkCol.array as Float32Array;
    const co = j * 4;
    mc[co] = r;
    mc[co + 1] = g;
    mc[co + 2] = b;
    mc[co + 3] = a;
    (this.chunkGlow.array as Float32Array)[j] = glow;
  }

  /** One quad instance (rotation about z, scale lx/ly). Returns the next slot. */
  private writeQuad(
    m: Float32Array,
    col: Float32Array,
    fx: Float32Array,
    j: number,
    x: number,
    y: number,
    z: number,
    c: number,
    sn: number,
    lx: number,
    ly: number,
    r: number,
    g: number,
    b: number,
    a: number,
    add: number,
    shape: number,
  ): number {
    const o = j * 16;
    m[o] = c * lx;
    m[o + 1] = sn * lx;
    m[o + 2] = 0;
    m[o + 3] = 0;
    m[o + 4] = -sn * ly;
    m[o + 5] = c * ly;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = 0;
    m[o + 9] = 0;
    m[o + 10] = 1;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    const co = j * 4;
    col[co] = r;
    col[co + 1] = g;
    col[co + 2] = b;
    col[co + 3] = a;
    fx[j * 2] = add;
    fx[j * 2 + 1] = shape;
    return j + 1;
  }

  private moveTo(from: number, to: number): void {
    if (from === to) return;
    this.kind[to] = this.kind[from];
    this.px[to] = this.px[from];
    this.py[to] = this.py[from];
    this.pz[to] = this.pz[from];
    this.vx[to] = this.vx[from];
    this.vy[to] = this.vy[from];
    this.vz[to] = this.vz[from];
    this.life[to] = this.life[from];
    this.maxLife[to] = this.maxLife[from];
    this.size[to] = this.size[from];
    this.rot[to] = this.rot[from];
    this.spin[to] = this.spin[from];
    this.rot2[to] = this.rot2[from];
    this.spin2[to] = this.spin2[from];
    this.sxA[to] = this.sxA[from];
    this.syA[to] = this.syA[from];
    this.cr[to] = this.cr[from];
    this.cg[to] = this.cg[from];
    this.cb[to] = this.cb[from];
    this.floorY[to] = this.floorY[from];
    this.floorX[to] = this.floorX[from];
    this.bounces[to] = this.bounces[from];
  }

  private emitAmbient(dt: number): void {
    const kind = this.ambientKind;
    if (kind === 'none') {
      this.ambientAcc = 0;
      return;
    }
    const rate = kind === 'dust' ? 40 : kind === 'gold' ? 14 : 10; // per second
    this.ambientAcc += rate * dt;
    const v = this.view;
    const r = this.rnd;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      const x = v.cx + (r.next() * 2 - 1) * v.halfW;
      if (kind === 'dust') {
        if (this.spawn(P_DUST, x, v.cy + v.halfH * (0.2 + r.next() * 0.9), 0.62, (r.next() - 0.5) * 0.3, -0.5 - r.next(), 0, 2.2, 0.035 + r.next() * 0.04, 0xcbb89a) < 0) break;
      } else if (kind === 'gold') {
        const y = v.cy + (r.next() * 2 - 1) * v.halfH;
        if (this.spawn(P_GOLD, x, y, 0.65 + r.next() * 0.5, (r.next() - 0.5) * 0.6, 0.3 + r.next() * 0.5, 0, 2.4, 0.06 + r.next() * 0.05, r.next() < 0.3 ? 0xfff3b0 : 0xffc83a) < 0) break;
      } else {
        const c = r.next();
        const hex = c < 0.25 ? 0x4ff0ff : c < 0.5 ? 0xff5fd2 : c < 0.75 ? 0xffe14f : 0x7dff5a;
        if (this.spawn(P_SHARD, x, v.cy + v.halfH * (0.6 + r.next() * 0.5), 0.6 + r.next() * 0.4, (r.next() - 0.5) * 0.4, -2 - r.next() * 2, 0, 2.6, 0.06 + r.next() * 0.05, hex) < 0) break;
      }
    }
  }
}
