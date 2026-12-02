/**
 * Lane A render: block contents, readable at a glance (SPEC §3.1 "one strong visual", §4, §10).
 * One InstancedMesh per content kind, filled from the content records of the existing chunks
 * (only the player's diggable area carries contents; rival lanes render as plain rock).
 * Rebuilt only when the chunk set or a chunk's contents change (ChunkManager.contentVersion).
 *  - Ore: faceted gems poking out of the face, coloured by rarity (more/bigger gems for rarer ore),
 *    Rare+ glint in the dark, Secret cycles a rainbow (shader).
 *  - Worms (wiggle in the vertex shader), clay pots, 4-colour crystal clusters with glow,
 *    blue frost geodes, amber fossil eggs, glowing Weird Finds, fossil bones, room chests,
 *    green vapour puffs leaking from gas blocks (animated entirely on the GPU).
 *  - Roadmap Phase 3 (lane V): the Mother Lode geode (a dark rind bursting with Mythic-pink
 *    crystals, bigger than its block, glinting in the dark; voidfx.ts adds its pulsing beacon) and
 *    Crystal Temple chimes (a crystal pillar in the note colour, taller for a higher note).
 */
import {
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Group,
  IcosahedronGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { FINDS } from '../content/finds';
import { hash01 } from '../core/rng';
import type { Chunk } from './chunks';
import { GeoBuilder, xform } from './geo';
import { createContentMaterial, createVapourMaterial, type LampUniforms } from './materials';
import { CONTENT, CONTENT_KINDS } from './mesher';
import { GAS_PORE, LIN_CHIME, LIN_CRYSTAL, LIN_LODE_GLOW, LIN_RARITY, hexToLinear } from './palette';

/** Instances per content kind (index = CONTENT kind). One Mother Lode at a time; a temple's chimes. */
const CAPS = [1024, 64, 64, 384, 32, 32, 48, 48, 16, 192, 4, 32];
/** Mother Lode geode scale (bigger than its block, so it bulges out of the wall). */
export const LODE_SCALE = 1.22;
/** Chime pillar height scale for notes 0..3 (low to high: a higher note stands taller). */
export const CHIME_HEIGHT = [0.75, 0.9, 1.05, 1.2] as const;
/** Chime glow (content aFx.x) lit vs dark; CHIME_ALL_LIT lights every note (state.templeSolved). */
export const CHIME_LIT_GLOW = 1;
export const CHIME_DARK_GLOW = 0.3;
export const CHIME_ALL_LIT = 99;

/** Flag the first `instances` items of an instanced attribute for upload (QA R3-02). */
function uploadFirst(a: { itemSize: number; clearUpdateRanges(): void; addUpdateRange(start: number, count: number): void; needsUpdate: boolean }, instances: number): void {
  a.clearUpdateRanges();
  a.addUpdateRange(0, instances * a.itemSize);
  a.needsUpdate = true;
}
const GEM_COUNT = [1, 2, 2, 3, 3, 3, 3];
const GEM_SIZE = [0.12, 0.14, 0.16, 0.18, 0.205, 0.225, 0.24];
const GEM_GLOW = [0.12, 0.18, 0.28, 0.38, 0.5, 0.62, 0.62];
const TAU = Math.PI * 2;

const _p = new Vector3();
const _s = new Vector3();
const _e = new Euler();
const _q = new Quaternion();
const _m = new Matrix4();
const _find = new Float32Array(3);

/** Build-time content models (unit scale, origin on the block face, facing +z). */
function gemGeometry(): BufferGeometry {
  return new GeoBuilder()
    .add(new OctahedronGeometry(1, 0), xform(0, 0, 0, 0, 0, 0, 0.85, 1.2, 0.85), 0xffffff, 0, (_x, _y, _z, nx, ny) => 0.82 + 0.18 * ny + 0.08 * nx)
    .build();
}

function wormGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  const tilt = Math.PI / 2 - 0.55;
  b.add(new CapsuleGeometry(0.075, 0.2, 2, 7), xform(0, 0.02, 0.06, tilt, 0, 0), 0xff8fb2);
  b.add(new TorusGeometry(0.078, 0.018, 3, 8), xform(0, 0.045, 0.1, tilt, 0, 0), 0xe0648e);
  b.add(new SphereGeometry(0.022, 5, 4), xform(-0.035, 0.13, 0.215, 0, 0, 0), 0x1a1014);
  b.add(new SphereGeometry(0.022, 5, 4), xform(0.035, 0.13, 0.215, 0, 0, 0), 0x1a1014);
  return b.build();
}

function potGeometry(): BufferGeometry {
  const pts = [
    new Vector2(0.0, -0.17),
    new Vector2(0.1, -0.17),
    new Vector2(0.16, -0.1),
    new Vector2(0.17, 0.0),
    new Vector2(0.13, 0.09),
    new Vector2(0.075, 0.13),
    new Vector2(0.095, 0.17),
    new Vector2(0.06, 0.18),
  ];
  return new GeoBuilder()
    .add(new LatheGeometry(pts, 8), xform(0, 0, 0, 0.2, 0, 0), 0xd9773e, 0, (_x, y) => (y > 0.12 ? 0.62 : y > -0.03 && y < 0.035 ? 1.3 : 1))
    // dark opening so the open lathe top never shows its culled inside
    .add(new CircleGeometry(0.062, 8), xform(0, 0.176, 0.035, -Math.PI / 2 + 0.2, 0, 0), 0x2a140a)
    .build();
}

function crystalGeometry(): BufferGeometry {
  return new GeoBuilder()
    .add(new CylinderGeometry(0.0, 0.075, 0.3, 6), xform(0, 0.27, 0), 0xffffff, 0, (_x, _y, _z, nx, _ny, nz) => 0.85 + 0.2 * nx + 0.1 * nz)
    .add(new CylinderGeometry(0.075, 0.075, 0.12, 6), xform(0, 0.06, 0), 0xffffff, 0, (_x, _y, _z, nx) => 0.75 + 0.2 * nx)
    .build();
}

function frostGeometry(): BufferGeometry {
  return new GeoBuilder()
    .add(new IcosahedronGeometry(0.27, 0), xform(0, 0, 0, 0, 0, 0, 1, 1, 0.65), 0xbff4ff, 0, (_x, _y, _z, _nx, ny) => 0.8 + 0.3 * ny)
    .add(new OctahedronGeometry(0.12, 0), xform(0.05, 0.04, 0.16), 0x7fdcff)
    .build();
}

function eggGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  b.add(new SphereGeometry(0.16, 9, 7), xform(0, 0, 0, 0, 0, 0, 1, 1.3, 1), 0xffb02e, 0, (_x, y) => 0.85 + 0.6 * y);
  b.add(new SphereGeometry(0.03, 4, 3), xform(-0.06, 0.06, 0.13), 0xc66d12);
  b.add(new SphereGeometry(0.025, 4, 3), xform(0.07, -0.03, 0.135), 0xc66d12);
  b.add(new SphereGeometry(0.02, 4, 3), xform(0.01, -0.12, 0.12), 0xc66d12);
  return b.build();
}

function findGeometry(): BufferGeometry {
  return new GeoBuilder()
    .add(new IcosahedronGeometry(0.13, 0), xform(0, 0, 0), 0xffffff)
    .add(new TorusGeometry(0.2, 0.018, 3, 12), xform(0, 0, 0, 0.35, 0.2, 0), 0xffffff)
    .build();
}

function boneGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  b.add(new CylinderGeometry(0.035, 0.035, 0.32, 5), xform(0, 0, 0, 0, 0, Math.PI / 2), 0xf4ecd6);
  for (const sx of [-0.16, 0.16]) for (const sy of [-0.035, 0.035]) b.add(new SphereGeometry(0.052, 5, 4), xform(sx, sy, 0), 0xf4ecd6);
  return b.build();
}

function chestGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  b.add(new BoxGeometry(0.62, 0.3, 0.42), xform(0, 0.15, 0), 0x8e5a2b);
  b.add(new BoxGeometry(0.66, 0.13, 0.46), xform(0, 0.365, 0), 0x6f4220);
  for (const sx of [-0.2, 0.2]) b.add(new BoxGeometry(0.06, 0.45, 0.47), xform(sx, 0.215, 0), 0xffcc3a);
  b.add(new BoxGeometry(0.1, 0.12, 0.05), xform(0, 0.28, 0.24), 0xffe07a);
  return b.build();
}

/** Crystal facets: lighter on top and toward the camera. */
const facet = (_x: number, _y: number, _z: number, nx: number, ny: number, nz: number): number => 0.72 + 0.22 * ny + 0.16 * nz + 0.06 * nx;

/**
 * The Mother Lode geode (unit scale, origin on the face): a squashed dark rind cracked open on a
 * dark cavity, a three-crystal heart pointing at the camera and a ring of crystals spraying outward.
 * Crystals are white so the instance colour (Mythic pink) shows pure; the rind stays dark.
 */
function lodeGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  b.add(new IcosahedronGeometry(0.42, 1), xform(0, 0, -0.04, 0, 0, 0, 1, 1, 0.42), 0x6a4a70, 0, (_x, _y, z) => 0.45 + 0.9 * Math.max(0, z));
  b.add(new CircleGeometry(0.3, 10), xform(0, 0, 0.13), 0x2a1430);
  b.add(new OctahedronGeometry(0.15, 0), xform(0, 0.03, 0.18, 0.5, 0, 0.1, 0.8, 1.7, 0.8), 0xffffff, 0, facet);
  b.add(new OctahedronGeometry(0.11, 0), xform(-0.11, -0.06, 0.16, 0.4, 0, 0.6, 0.75, 1.5, 0.75), 0xffffff, 0, facet);
  b.add(new OctahedronGeometry(0.1, 0), xform(0.11, -0.05, 0.16, 0.4, 0, -0.65, 0.75, 1.5, 0.75), 0xffffff, 0, facet);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * TAU + 0.3;
    b.add(new OctahedronGeometry(0.07, 0), xform(Math.cos(a) * 0.25, Math.sin(a) * 0.25, 0.1, 0, 0, a - Math.PI / 2, 0.7, 1.6, 0.7), 0xffffff, 0, facet);
  }
  return b.build();
}

/** A Crystal Temple chime (origin at the pillar's foot): a hexagonal crystal pillar, point and rings. */
function chimeGeometry(): BufferGeometry {
  const b = new GeoBuilder();
  b.add(new CylinderGeometry(0.1, 0.12, 0.48, 6), xform(0, 0.24, 0), 0xffffff, 0, facet);
  b.add(new CylinderGeometry(0.0, 0.1, 0.16, 6), xform(0, 0.56, 0), 0xffffff, 0, facet);
  b.add(new TorusGeometry(0.15, 0.022, 3, 8), xform(0, 0.04, 0, Math.PI / 2, 0, 0), 0xd8d8e8);
  b.add(new TorusGeometry(0.115, 0.016, 3, 8), xform(0, 0.36, 0, Math.PI / 2, 0, 0), 0xffffff);
  return b.build();
}

function vapourGeometry(cap: number): BufferGeometry {
  const g = new CircleGeometry(0.11, 7);
  g.setAttribute('aSeed', new InstancedBufferAttribute(new Float32Array(cap), 1));
  return g;
}

export class ContentLayer {
  readonly group = new Group();
  readonly meshes: InstancedMesh[] = [];
  private readonly fx: InstancedBufferAttribute[] = [];
  private readonly counts = new Int32Array(CONTENT_KINDS);
  private readonly white = new Float32Array([1, 1, 1]);
  private version = -1;
  /** Total instances placed in the last refresh (stats/tests). */
  instances = 0;
  /** Roadmap Phase 3: temple chimes with note < chimeLit are lit (CHIME_ALL_LIT once solved). */
  private chimeLit = 0;
  readonly materials: Material[] = [];

  constructor(uniforms: LampUniforms) {
    this.group.name = 'contents';
    const mat = createContentMaterial(uniforms);
    const wormMat = createContentMaterial(uniforms, true);
    const vapourColor = new Color();
    hexToLinear(GAS_PORE, _find, 0);
    vapourColor.setRGB(_find[0], _find[1], _find[2]);
    const vapourMat = createVapourMaterial(uniforms, vapourColor);
    this.materials.push(mat, wormMat, vapourMat);
    const geos: BufferGeometry[] = [
      gemGeometry(),
      wormGeometry(),
      potGeometry(),
      crystalGeometry(),
      frostGeometry(),
      eggGeometry(),
      findGeometry(),
      boneGeometry(),
      chestGeometry(),
      vapourGeometry(CAPS[CONTENT.Vapour]),
      lodeGeometry(),
      chimeGeometry(),
    ];
    for (let k = 0; k < CONTENT_KINDS; k++) {
      const cap = CAPS[k];
      const g = geos[k];
      let fx: InstancedBufferAttribute;
      if (k === CONTENT.Vapour) fx = g.getAttribute('aSeed') as InstancedBufferAttribute;
      else {
        fx = new InstancedBufferAttribute(new Float32Array(cap * 2), 2);
        g.setAttribute('aFx', fx);
      }
      const m = new InstancedMesh(g, k === CONTENT.Vapour ? vapourMat : k === CONTENT.Worm ? wormMat : mat, cap);
      if (k !== CONTENT.Vapour) m.instanceColor = new InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      m.count = 0;
      m.visible = false;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
      m.name = 'content-' + k;
      if (k === CONTENT.Vapour) m.renderOrder = 2;
      this.meshes.push(m);
      this.fx.push(fx);
      this.group.add(m);
    }
  }

  /**
   * Light the temple chimes with note < `n` (a temple:chime strike; 0 = all dark, CHIME_ALL_LIT once
   * solved). Only a change costs anything: the next refresh re-fills the instances, like a break.
   */
  setChimeLit(n: number): void {
    const v = n > 0 ? n : 0;
    if (v === this.chimeLit) return;
    this.chimeLit = v;
    this.version = -1;
  }

  /** Re-fill all instances from the chunks' content records if anything changed. */
  refresh(chunks: readonly Chunk[], version: number, seed: number): boolean {
    if (version === this.version) return false;
    this.version = version;
    const counts = this.counts;
    counts.fill(0);
    for (let ci = 0; ci < chunks.length; ci++) {
      const c = chunks[ci];
      if (!c.built) continue;
      const list = c.content;
      for (let i = 0; i < list.count; i++) this.emit(list.kind[i], list.x[i], list.y[i], list.a[i], list.b[i], seed);
    }
    let total = 0;
    for (let k = 0; k < CONTENT_KINDS; k++) {
      const m = this.meshes[k];
      const n = counts[k];
      m.count = n;
      m.visible = n > 0;
      // QA R3-02: upload only the instances in use, not the whole capacity (~160 KB of instance
      // data on every refresh, i.e. on every block broken). Ranges always start at 0 and cover the
      // whole used part, so replacing a range that is still waiting loses nothing.
      if (n > 0) {
        uploadFirst(m.instanceMatrix, n);
        if (m.instanceColor) uploadFirst(m.instanceColor, n);
        uploadFirst(this.fx[k], n);
      }
      total += n;
    }
    this.instances = total;
    return true;
  }

  private put(kind: number, x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy: number, col: Float32Array, co: number, glow: number, glint: number): void {
    const i = this.counts[kind];
    if (i >= CAPS[kind]) return;
    const m = this.meshes[kind];
    _p.set(x, y, z);
    _e.set(rx, ry, rz);
    _q.setFromEuler(_e);
    _s.set(sx, sy, sx);
    _m.compose(_p, _q, _s);
    _m.toArray(m.instanceMatrix.array as Float32Array, i * 16);
    const ic = m.instanceColor;
    if (ic) {
      const a = ic.array as Float32Array;
      a[i * 3] = col[co];
      a[i * 3 + 1] = col[co + 1];
      a[i * 3 + 2] = col[co + 2];
    }
    const fx = this.fx[kind].array as Float32Array;
    if (kind === CONTENT.Vapour) fx[i] = glow;
    else {
      fx[i * 2] = glow;
      fx[i * 2 + 1] = glint;
    }
    this.counts[kind] = i + 1;
  }

  private emit(kind: number, x: number, y: number, a: number, b: number, seed: number): void {
    const cx = x + 0.5;
    const cy = -(y + 0.5);
    const floorY = -(y + 1);
    const h0 = hash01(seed, x, y, 0x3100 + kind);
    const h1 = hash01(seed, x, y, 0x3110 + kind);
    const h2 = hash01(seed, x, y, 0x3120 + kind);
    const W = this.white;
    switch (kind) {
      case CONTENT.Gem: {
        const r = a < 0 ? 0 : a > 6 ? 6 : a;
        const n = GEM_COUNT[r];
        const bx = cx + (h0 - 0.5) * 0.28;
        const by = cy + (h1 - 0.5) * 0.28;
        const glint = r === 6 ? 2.5 : r >= 2 ? 1 : 0;
        for (let j = 0; j < n; j++) {
          const hj = hash01(seed, x, y, 0x3200 + j);
          const hk = hash01(seed, x, y, 0x3210 + j);
          const ox = n === 1 ? 0 : (hj - 0.5) * 0.3;
          const oy = n === 1 ? 0 : (hk - 0.5) * 0.3;
          const s = GEM_SIZE[r] * (j === 0 ? 1.1 : 0.7 + 0.35 * hj);
          this.put(kind, bx + ox, by + oy, 0.51, hj * TAU, hk * TAU, h2 * TAU, s, s, LIN_RARITY, r * 3, GEM_GLOW[r], glint);
        }
        return;
      }
      case CONTENT.Worm:
        this.put(kind, cx + (h0 - 0.5) * 0.3, cy + (h1 - 0.5) * 0.25, 0.48, 0, 0, (h2 - 0.5) * 1.4, 1.15, 1.15, W, 0, 0.08, 0);
        return;
      case CONTENT.Pot:
        this.put(kind, cx + (h0 - 0.5) * 0.2, cy + (h1 - 0.5) * 0.12, 0.47, 0, h2 * TAU, (h0 - 0.5) * 0.3, 1.2, 1.2, W, 0, 0, 0);
        return;
      case CONTENT.Crystal: {
        const cc = a >= 0 && a < 4 ? a : 0;
        const bx = cx + (h0 - 0.5) * 0.2;
        const by = cy - 0.14 + (h1 - 0.5) * 0.1;
        for (let j = 0; j < 3; j++) {
          const hj = hash01(seed, x, y, 0x3300 + j);
          const rz = (j - 1) * 0.62 + (hj - 0.5) * 0.25;
          const s = j === 1 ? 1.25 : 0.85 + 0.2 * hj;
          this.put(kind, bx + (j - 1) * 0.07, by, 0.44, 0.55, 0, rz, s, s, LIN_CRYSTAL, cc * 3, 0.55, 0.5);
        }
        return;
      }
      case CONTENT.Frost:
        this.put(kind, cx, cy, 0.5, h0 * TAU, h1 * TAU, 0, 1, 1, W, 0, 0.45, 0.4);
        return;
      case CONTENT.Egg:
        if (b) this.put(kind, cx, floorY + 0.34, 0.05, 0, 0, (h0 - 0.5) * 0.2, 1.6, 1.6, W, 0, 0.7, 1);
        else this.put(kind, cx + (h0 - 0.5) * 0.2, cy + (h1 - 0.5) * 0.2, 0.5, 0.3, 0, (h2 - 0.5) * 0.6, 1, 1, W, 0, 0.6, 1);
        return;
      case CONTENT.Find: {
        const def = a >= 0 && a < FINDS.length ? FINDS[a] : undefined;
        const tier = def ? Math.min(6, Math.max(0, def.tier)) : 0;
        // Find glow: rarity colour washed toward warm white so it reads as "object", not "ore".
        const o = tier * 3;
        _find[0] = LIN_RARITY[o] * 0.55 + 0.45;
        _find[1] = LIN_RARITY[o + 1] * 0.55 + 0.42;
        _find[2] = LIN_RARITY[o + 2] * 0.55 + 0.3;
        this.put(kind, cx + (h0 - 0.5) * 0.2, cy + (h1 - 0.5) * 0.2, 0.52, h0 * TAU, h1 * TAU, h2 * TAU, 1, 1, _find, 0, 0.75, 1.2);
        return;
      }
      case CONTENT.Bone:
        if (b) this.put(kind, cx, floorY + 0.09, 0.0, 0, 0, (h0 - 0.5) * 0.3, 1.6, 1.6, W, 0, 0.25, 0.8);
        else this.put(kind, cx, cy, 0.5, 0, 0, h0 * Math.PI, 1, 1, W, 0, 0.22, 0.8);
        return;
      case CONTENT.Chest:
        if (b) this.put(kind, cx, floorY + 0.01, 0.0, 0, (h0 - 0.5) * 0.4, 0, 1.15, 1.15, W, 0, 0.12, 0.6);
        else this.put(kind, cx, cy - 0.2, 0.45, 0, 0, 0, 0.8, 0.8, W, 0, 0.12, 0.6);
        return;
      case CONTENT.Vapour:
        for (let j = 0; j < 3; j++) {
          const hj = hash01(seed, x, y, 0x3400 + j);
          this.put(kind, cx + (hj - 0.5) * 0.5, cy + 0.15, 0.56 + j * 0.01, 0, 0, 0, 1, 1, W, 0, hj, 0);
        }
        return;
      case CONTENT.Lode:
        // Strong glow (reads inside the lamp) and a glint (twinkles outside it, a few rows away).
        this.put(kind, cx, cy, 0.5, 0, 0, (h0 - 0.5) * 0.5, LODE_SCALE, LODE_SCALE, LIN_LODE_GLOW, 0, 0.8, 1.3);
        return;
      case CONTENT.Chime: {
        const note = a >= 0 && a < 4 ? a : 0;
        const s = CHIME_HEIGHT[note];
        // Lit (rung in order, or the temple solved): washed toward white and fully glowing. Dark:
        // the note colour dimmed, a faint glow, so the scale still reads.
        const o = note * 3;
        const lit = note < this.chimeLit;
        for (let k = 0; k < 3; k++) _find[k] = lit ? LIN_CHIME[o + k] * 0.65 + 0.35 : LIN_CHIME[o + k] * 0.55;
        this.put(kind, cx + (h0 - 0.5) * 0.06, cy - 0.33, 0.47, 0.2, h1 * TAU, 0, 1, s, _find, 0, lit ? CHIME_LIT_GLOW : CHIME_DARK_GLOW, lit ? 1 : 0.5);
        return;
      }
      default:
        return;
    }
  }
}
