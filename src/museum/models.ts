/**
 * Lane F. Code-built low-poly models for the Museum (SPEC §10, §14): the Museum building, the
 * mini models of Weird Finds on lawn plinths, the four fossil skeletons and the Buried Room props.
 * All original designs. Build-time only (allocates; never per frame). Each builder appends to a
 * GeoBuilder in world/prop space so a whole group merges into one draw call.
 */
import { Matrix4 } from 'three';
import { RARITY_COLORS } from '../core/ids';
import { GeoBuilder, xf } from '../characters/geo';

const PI = Math.PI;
const BONE = 0xf3ead2;
const BONE_DARK = 0xd8cba6;
const WOOD = 0x9b6a3f;
const WOOD_DARK = 0x6e4628;
const STONE = 0xc9c2b4;
const SAND = 0xead7ae;
const BLACK = 0x1f1b24;
const WHITE = 0xfbf7ee;
const BRASS = 0xe2b23f;
const RED = 0xe0483e;

/** Local transform composed onto a placement matrix. */
class Place {
  private readonly base = new Matrix4();
  private readonly tmp = new Matrix4();
  constructor(
    readonly b: GeoBuilder,
    x: number,
    y: number,
    z: number,
    ry = 0,
    s = 1,
  ) {
    this.base.copy(xf(x, y, z, 0, ry, 0, s));
  }
  m(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
    return this.tmp.multiplyMatrices(this.base, xf(x, y, z, rx, ry, rz, sx, sy, sz));
  }
}

// =====================================================================================
// Museum building (SURFACE_LAYOUT.museum): a little sandstone hall with columns and a bone crest.
// =====================================================================================

export function buildMuseumBuilding(b: GeoBuilder, x: number, z: number): void {
  const p = new Place(b, x, 0, z);
  const front = 1.05;
  // Plinth and steps.
  b.box(5.4, 0.3, 2.7, p.m(0, 0.15, 0), STONE);
  for (let i = 0; i < 3; i++) b.box(2.2 - i * 0.25, 0.1, 0.32, p.m(0, 0.05 + i * 0.1, front + 0.55 - i * 0.18), 0xd9d2c4);
  // Hall body.
  b.box(4.6, 2.1, 1.9, p.m(0, 1.35, -0.15), SAND, (_x, y) => (y > 2.0 ? 0xf1e2bf : -1));
  // Columns across the front porch.
  for (let i = 0; i < 4; i++) {
    const cx = -1.65 + i * 1.1;
    b.cyl(0.15, 0.17, 1.95, 8, p.m(cx, 1.3, front), WHITE);
    b.box(0.42, 0.12, 0.42, p.m(cx, 0.36, front), 0xe6e0d4);
    b.box(0.42, 0.12, 0.42, p.m(cx, 2.3, front), 0xe6e0d4);
  }
  // Entablature + pediment (triangular prism) + roof.
  b.box(4.9, 0.28, 2.6, p.m(0, 2.5, 0.1), 0xf4ead0);
  b.add(cylPrism(), p.m(0, 2.95, 0.1, 0, 0, 0, 2.55, 0.62, 1.32), 0xe9d5a4);
  b.box(5.0, 0.08, 2.7, p.m(0, 2.66, 0.1), 0xb98d5a);
  // Bone crest on the pediment.
  b.cyl(0.07, 0.07, 0.8, 6, p.m(0, 2.92, 1.4, 0, 0, PI / 2), BONE);
  for (const sx of [-0.4, 0.4]) for (const sy of [-0.07, 0.07]) b.ball(p.m(sx, 2.92 + sy, 1.4, 0, 0, 0, 0.1), BONE, 6, 4);
  // Door and windows.
  b.box(0.9, 1.35, 0.06, p.m(0, 0.98, 0.82), WOOD_DARK);
  b.box(0.12, 0.12, 0.04, p.m(0.28, 0.95, 0.86), BRASS);
  for (const sx of [-1.65, 1.65]) {
    b.box(0.62, 0.7, 0.05, p.m(sx, 1.55, 0.82), 0x6fb6e8);
    b.box(0.72, 0.08, 0.08, p.m(sx, 1.16, 0.85), WHITE);
  }
  // Flag on the roof.
  b.cyl(0.03, 0.03, 1.1, 5, p.m(1.9, 3.35, -0.4), 0x6b6b6b);
  b.box(0.55, 0.32, 0.03, p.m(2.18, 3.7, -0.4), 0xf2b632);
  // Two planters by the steps.
  for (const sx of [-1.4, 1.4]) {
    b.cyl(0.2, 0.16, 0.3, 7, p.m(sx, 0.45, front + 0.65), 0xa0583a);
    b.ico(0.22, 0, p.m(sx, 0.75, front + 0.65), 0x5fbf52);
  }
}

/** Triangular prism (3-sided cylinder lying along z), unit size: apex up. */
function cylPrism() {
  // A 3-segment cylinder rotated so one edge points up gives a triangular prism.
  const g = new GeoBuilder();
  g.cyl(1, 1, 1, 3, xf(0, 0, 0, PI / 2, 0, PI / 2 + PI / 6), 0xffffff);
  return g.build();
}

// =====================================================================================
// Plinths + Weird Find mini models (SPEC §10.4 "found items appear on little plinths").
// Models are ~0.3 units, origin at the bottom centre, facing +z (the camera).
// =====================================================================================

export function buildPlinth(b: GeoBuilder, x: number, z: number, tier: number): number {
  const p = new Place(b, x, 0, z);
  b.box(0.34, 0.08, 0.34, p.m(0, 0.04, 0), 0xbdb6a8);
  b.box(0.26, 0.3, 0.26, p.m(0, 0.23, 0), 0xe6e0d4);
  b.box(0.32, 0.05, 0.32, p.m(0, 0.405, 0), 0xf2ede3);
  // Tier-coloured name plate.
  b.box(0.16, 0.05, 0.01, p.m(0, 0.25, 0.135), RARITY_COLORS[Math.max(0, Math.min(6, tier))] ?? 0xb8bcc4);
  return 0.43;
}

type FindModel = (p: Place, tier: number) => void;

const FIND_MODELS: Record<string, FindModel> = {
  duck(p) {
    const b = p.b;
    b.ball(p.m(0, 0.1, 0, 0, 0, 0, 0.15, 0.1, 0.11), 0xffd23a, 8, 6);
    b.ball(p.m(0.07, 0.22, 0.01, 0, 0, 0, 0.075), 0xffd23a, 8, 6);
    b.cone(0.035, 0.07, 6, p.m(0.15, 0.21, 0.02, 0, 0, -PI / 2), 0xff8a1e);
    b.ball(p.m(0.1, 0.25, 0.06, 0, 0, 0, 0.014), BLACK, 4, 3);
    b.ball(p.m(-0.12, 0.15, 0, 0, 0, 0, 0.05, 0.035, 0.04), 0xffd23a, 5, 4);
  },
  keys(p) {
    const b = p.b;
    b.torus(0.06, 0.012, 4, 10, PI * 2, p.m(0, 0.16, 0), 0xc9ccd2);
    b.box(0.03, 0.14, 0.012, p.m(-0.05, 0.06, 0.01, 0, 0, 0.3), 0xe7c34c);
    b.box(0.03, 0.12, 0.012, p.m(0.05, 0.07, 0.0, 0, 0, -0.35), 0xc9ccd2);
    b.box(0.06, 0.03, 0.03, p.m(0.02, 0.2, 0.03), 0x3b6fd1);
  },
  sandwich(p) {
    const b = p.b;
    const layers = [0xe8c27a, 0x7ccf52, 0xffd84a, 0xe0483e, 0xe8c27a];
    for (let i = 0; i < layers.length; i++) {
      const h = i === 0 || i === 4 ? 0.04 : 0.018;
      const y = 0.03 + i * 0.035;
      b.cyl(0.13, 0.13, h, 3, p.m(0, y, 0, 0, 0.4, 0), layers[i]);
    }
  },
  sock(p) {
    const b = p.b;
    const stripe = (_x: number, y: number) => (Math.floor(y * 30) % 2 === 0 ? 0xf6f2ea : 0xe0483e);
    b.box(0.08, 0.2, 0.07, p.m(-0.03, 0.15, 0), 0xffffff, stripe);
    b.box(0.15, 0.07, 0.07, p.m(0.02, 0.035, 0), 0xffffff, stripe);
  },
  phone(p) {
    const b = p.b;
    b.box(0.11, 0.24, 0.05, p.m(0, 0.12, 0), 0x4a4f57);
    b.box(0.08, 0.07, 0.01, p.m(0, 0.18, 0.026), 0x9fe0a8);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) b.box(0.018, 0.015, 0.01, p.m(-0.025 + c * 0.025, 0.06 + r * 0.025, 0.026), 0xd4d7dd);
    b.cyl(0.008, 0.008, 0.1, 4, p.m(0.035, 0.29, 0), 0x2b2b2b);
  },
  gnome(p) {
    const b = p.b;
    b.cyl(0.07, 0.09, 0.13, 7, p.m(0, 0.065, 0), 0x3b6fd1);
    b.ball(p.m(0, 0.17, 0.01, 0, 0, 0, 0.055), 0xf2c6a0, 6, 5);
    b.cone(0.05, 0.09, 6, p.m(0, 0.12, 0.05, 0.4, 0, 0), WHITE);
    b.cone(0.06, 0.14, 7, p.m(0, 0.27, -0.01, -0.15, 0, 0), RED);
    b.ball(p.m(0, 0.18, 0.06, 0, 0, 0, 0.015), 0xf09a80, 4, 3);
  },
  bottle(p) {
    const b = p.b;
    b.cyl(0.06, 0.06, 0.18, 8, p.m(0, 0.09, 0), 0x55b98a);
    b.cyl(0.025, 0.05, 0.06, 8, p.m(0, 0.21, 0), 0x55b98a);
    b.cyl(0.02, 0.02, 0.04, 6, p.m(0, 0.26, 0), 0xb98d5a);
    b.cyl(0.018, 0.018, 0.12, 5, p.m(0, 0.1, 0.0, 0, 0, 0.3), 0xf6efd8);
  },
  map(p) {
    const b = p.b;
    b.box(0.24, 0.006, 0.17, p.m(0, 0.02, 0, -0.5, 0, 0), 0xf1dfa8);
    for (const sx of [-0.12, 0.12]) b.cyl(0.02, 0.02, 0.18, 6, p.m(sx, 0.025, 0, -0.5 + PI / 2, 0, 0), 0xe6cc8a);
    b.box(0.07, 0.012, 0.012, p.m(0.03, 0.035, 0.04, -0.5, 0, 0.7), RED);
    b.box(0.07, 0.012, 0.012, p.m(0.03, 0.035, 0.04, -0.5, 0, -0.7), RED);
  },
  capsule(p) {
    const b = p.b;
    b.cyl(0.07, 0.07, 0.16, 8, p.m(0, 0.13, 0), 0xb8c0cc);
    b.ball(p.m(0, 0.21, 0, 0, 0, 0, 0.07), 0xb8c0cc, 8, 4);
    b.ball(p.m(0, 0.05, 0, 0, 0, 0, 0.07), 0xb8c0cc, 8, 4);
    b.cyl(0.072, 0.072, 0.03, 8, p.m(0, 0.13, 0), 0xff6fa8);
  },
  toothbrush(p) {
    const b = p.b;
    b.box(0.26, 0.03, 0.03, p.m(0, 0.06, 0, 0, 0, 0.25), 0x6fcf6a);
    b.box(0.06, 0.05, 0.035, p.m(0.12, 0.11, 0, 0, 0, 0.25), WHITE);
    for (let i = 0; i < 4; i++) b.cone(0.015, 0.04, 4, p.m(-0.1 + i * 0.05, 0.065 + i * 0.012, 0, 0, 0, 0.25), 0x3c9a4a);
  },
  door(p) {
    const b = p.b;
    b.box(0.22, 0.3, 0.05, p.m(0, 0.15, -0.01), STONE);
    b.box(0.15, 0.25, 0.03, p.m(0, 0.135, 0.02), WOOD);
    b.ball(p.m(0.045, 0.13, 0.04, 0, 0, 0, 0.012), BRASS, 4, 3);
    b.box(0.02, 0.02, 0.01, p.m(0, 0.22, 0.04), BLACK);
  },
  ladder(p) {
    const b = p.b;
    for (const sx of [-0.06, 0.06]) b.box(0.02, 0.32, 0.02, p.m(sx, 0.16, 0), WOOD);
    for (let i = 0; i < 5; i++) b.box(0.12, 0.015, 0.015, p.m(0, 0.04 + i * 0.065, 0), 0xc89a5f);
  },
  globe(p) {
    const b = p.b;
    b.cyl(0.08, 0.09, 0.05, 8, p.m(0, 0.025, 0), WOOD_DARK);
    b.ball(p.m(0, 0.13, 0, 0, 0, 0, 0.085), 0xcfe9ff, 10, 8);
    b.ball(p.m(0, 0.08, 0.02, 0, 0, 0, 0.04, 0.02, 0.04), WHITE, 6, 3);
    b.cyl(0.004, 0.004, 0.06, 3, p.m(0.0, 0.1, 0.01), 0x6e4628);
  },
  lavalamp(p) {
    const b = p.b;
    b.cyl(0.04, 0.07, 0.07, 8, p.m(0, 0.035, 0), 0x8a8f99);
    b.cyl(0.045, 0.035, 0.17, 8, p.m(0, 0.155, 0), 0xffb04a);
    b.ball(p.m(0.005, 0.12, 0.01, 0, 0, 0, 0.025, 0.035, 0.025), 0xff4a1e, 5, 4);
    b.ball(p.m(-0.01, 0.19, 0.01, 0, 0, 0, 0.02), 0xff4a1e, 5, 4);
    b.cyl(0.03, 0.04, 0.04, 8, p.m(0, 0.26, 0), 0x8a8f99);
  },
  sign(p) {
    const b = p.b;
    b.box(0.025, 0.3, 0.025, p.m(0, 0.15, -0.01), WOOD_DARK);
    b.box(0.24, 0.1, 0.02, p.m(0, 0.24, 0.01), WHITE);
    b.box(0.17, 0.02, 0.005, p.m(0, 0.245, 0.022), BLACK);
    b.box(0.08, 0.3, 0.005, p.m(0, 0.245, 0.0), WHITE);
  },
  crown(p) {
    const b = p.b;
    b.cyl(0.09, 0.09, 0.07, 8, p.m(0, 0.06, 0), BRASS);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      b.cone(0.025, 0.07, 4, p.m(Math.cos(a) * 0.08, 0.13, Math.sin(a) * 0.08), BRASS);
    }
    b.octa(0.025, p.m(0, 0.07, 0.09), RED);
  },
  teapot(p) {
    const b = p.b;
    b.ball(p.m(0, 0.1, 0, 0, 0, 0, 0.1, 0.085, 0.09), 0x6fb6e8, 8, 6);
    b.cyl(0.015, 0.025, 0.1, 5, p.m(0.11, 0.12, 0, 0, 0, -0.9), 0x6fb6e8);
    b.torus(0.04, 0.012, 4, 8, PI * 2, p.m(-0.1, 0.11, 0), 0x6fb6e8);
    b.ball(p.m(0, 0.19, 0, 0, 0, 0, 0.02), WHITE, 5, 3);
  },
  boot(p) {
    const b = p.b;
    b.box(0.09, 0.18, 0.09, p.m(-0.02, 0.11, 0), 0x7a4a2a);
    b.box(0.17, 0.06, 0.1, p.m(0.02, 0.03, 0), 0x7a4a2a);
    b.box(0.18, 0.015, 0.11, p.m(0.02, 0.003, 0), 0x2b2b2b);
  },
  umbrella(p) {
    const b = p.b;
    b.cone(0.15, 0.08, 8, p.m(0, 0.27, 0), 0xff6fa8);
    b.cyl(0.008, 0.008, 0.26, 4, p.m(0, 0.13, 0), 0x3a3a3a);
    b.torus(0.025, 0.007, 3, 6, PI, p.m(0.025, 0.01, 0, 0, 0, PI), 0x3a3a3a);
  },
  trophy(p) {
    const b = p.b;
    b.box(0.12, 0.04, 0.12, p.m(0, 0.02, 0), WOOD_DARK);
    b.cyl(0.015, 0.03, 0.08, 6, p.m(0, 0.08, 0), BRASS);
    b.cyl(0.08, 0.04, 0.11, 8, p.m(0, 0.17, 0), BRASS);
    for (const sx of [-1, 1]) b.torus(0.03, 0.01, 3, 6, PI, p.m(sx * 0.085, 0.18, 0, 0, 0, sx > 0 ? -PI / 2 : PI / 2), BRASS);
  },
  clock(p) {
    const b = p.b;
    b.cyl(0.11, 0.11, 0.05, 10, p.m(0, 0.13, 0, PI / 2, 0, 0), 0xe0483e);
    b.cyl(0.09, 0.09, 0.01, 10, p.m(0, 0.13, 0.027, PI / 2, 0, 0), WHITE);
    b.box(0.01, 0.06, 0.005, p.m(0, 0.155, 0.035), BLACK);
    b.box(0.045, 0.01, 0.005, p.m(0.02, 0.13, 0.035), BLACK);
    for (const sx of [-0.06, 0.06]) b.ball(p.m(sx, 0.25, 0, 0, 0, 0, 0.03), 0xe0483e, 5, 3);
  },
  shell(p) {
    const b = p.b;
    for (let i = 0; i < 5; i++) b.cone(0.03, 0.15, 4, p.m(0, 0.07, 0, -0.5, 0, (i - 2) * 0.35), 0xffc9b0);
    b.ball(p.m(0, 0.03, 0.02, 0, 0, 0, 0.05, 0.03, 0.04), 0xffb59a, 5, 3);
  },
  egg(p) {
    p.b.ball(p.m(0, 0.12, 0, 0, 0, 0, 0.08, 0.11, 0.08), 0xf6e7c8, 8, 6);
    p.b.ball(p.m(0.03, 0.16, 0.06, 0, 0, 0, 0.02), 0x9b6a3f, 4, 3);
  },
  bone(p) {
    const b = p.b;
    b.cyl(0.02, 0.02, 0.2, 5, p.m(0, 0.06, 0, 0, 0, PI / 2), BONE);
    for (const sx of [-0.1, 0.1]) for (const sy of [-0.02, 0.02]) b.ball(p.m(sx, 0.06 + sy, 0, 0, 0, 0, 0.03), BONE, 5, 3);
  },
  coin(p) {
    p.b.cyl(0.1, 0.1, 0.025, 10, p.m(0, 0.11, 0, PI / 2, 0, 0), BRASS);
    p.b.box(0.03, 0.08, 0.01, p.m(0, 0.11, 0.015), 0xffe58a);
  },
  robot(p) {
    const b = p.b;
    b.box(0.12, 0.12, 0.09, p.m(0, 0.08, 0), 0xb8c0cc);
    b.box(0.1, 0.08, 0.08, p.m(0, 0.19, 0), 0xd4d9e0);
    for (const sx of [-0.025, 0.025]) b.ball(p.m(sx, 0.2, 0.042, 0, 0, 0, 0.012), 0x4ff0ff, 4, 3);
    b.cyl(0.005, 0.005, 0.05, 3, p.m(0, 0.255, 0), 0x6b6b6b);
    b.ball(p.m(0, 0.285, 0, 0, 0, 0, 0.015), RED, 4, 3);
  },
  cup(p) {
    const b = p.b;
    b.cyl(0.07, 0.06, 0.13, 8, p.m(0, 0.07, 0), WHITE);
    b.torus(0.035, 0.01, 3, 6, PI * 2, p.m(0.075, 0.08, 0), WHITE);
    b.cyl(0.06, 0.06, 0.005, 8, p.m(0, 0.13, 0), 0x7a4a2a);
  },
  book(p) {
    const b = p.b;
    b.box(0.2, 0.05, 0.15, p.m(0, 0.025, 0), 0x3b6fd1);
    b.box(0.19, 0.04, 0.14, p.m(0.005, 0.03, 0), WHITE);
    b.box(0.2, 0.05, 0.15, p.m(0, 0.075, 0, 0, 0.2, 0), 0xb45cff);
  },
  rocket(p) {
    const b = p.b;
    b.cyl(0.04, 0.05, 0.18, 8, p.m(0, 0.12, 0), WHITE);
    b.cone(0.04, 0.08, 8, p.m(0, 0.25, 0), RED);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * PI * 2;
      b.box(0.01, 0.06, 0.05, p.m(Math.cos(a) * 0.05, 0.05, Math.sin(a) * 0.05, 0, -a, 0), RED);
    }
    b.ball(p.m(0, 0.15, 0.045, 0, 0, 0, 0.015), 0x6fb6e8, 5, 3);
  },
  hat(p) {
    const b = p.b;
    b.cyl(0.13, 0.13, 0.015, 10, p.m(0, 0.01, 0), 0x2b2b2b);
    b.cyl(0.08, 0.08, 0.15, 10, p.m(0, 0.09, 0), 0x2b2b2b);
    b.cyl(0.082, 0.082, 0.025, 10, p.m(0, 0.035, 0), RED);
  },
  gem(p, tier) {
    p.b.octa(0.09, p.m(0, 0.13, 0, 0, 0.4, 0, 1, 1.4, 1), RARITY_COLORS[Math.max(0, Math.min(6, tier))] ?? 0x9b6bff);
  },
  remote(p) {
    const b = p.b;
    b.box(0.07, 0.24, 0.03, p.m(0, 0.12, 0, 0, 0, 0.15), 0x2b2b33);
    b.ball(p.m(-0.012, 0.21, 0.017, 0, 0, 0, 0.014), RED, 4, 3);
    for (let i = 0; i < 4; i++) b.box(0.035, 0.012, 0.01, p.m(0.004 * i, 0.16 - i * 0.03, 0.017, 0, 0, 0.15), 0x9aa0aa);
  },
  jigsaw(p) {
    const b = p.b;
    b.box(0.16, 0.16, 0.03, p.m(0, 0.12, 0, 0, 0, 0.2), 0x4a9dff);
    b.cyl(0.035, 0.035, 0.03, 8, p.m(0.09, 0.14, 0, PI / 2, 0, 0), 0x4a9dff);
    b.cyl(0.035, 0.035, 0.03, 8, p.m(-0.015, 0.215, 0, PI / 2, 0, 0), 0x4a9dff);
  },
  calculator(p) {
    const b = p.b;
    b.box(0.14, 0.2, 0.03, p.m(0, 0.11, 0, -0.3, 0, 0), 0x6b6f78);
    b.box(0.11, 0.045, 0.01, p.m(0, 0.17, 0.02, -0.3, 0, 0), 0x9fe0a8);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) b.box(0.025, 0.02, 0.01, p.m(-0.035 + c * 0.035, 0.11 - r * 0.03, 0.018 + r * 0.009, -0.3, 0, 0), 0xe6e0d4);
  },
  kite(p) {
    const b = p.b;
    b.octa(0.12, p.m(0, 0.2, 0, 0, 0, 0, 0.8, 1.2, 0.12), 0xff6fa8);
    b.box(0.006, 0.2, 0.006, p.m(0.01, 0.06, 0.01, 0, 0, 0.2), 0x6e4628);
    for (let i = 0; i < 3; i++) b.box(0.03, 0.015, 0.01, p.m(0.02 + i * 0.01, 0.1 - i * 0.04, 0.012), 0xffd23a);
  },
  stoneduck(p) {
    const b = p.b;
    b.ball(p.m(0, 0.09, 0, 0, 0, 0, 0.14, 0.09, 0.1), 0x9a958c, 6, 4);
    b.ball(p.m(0.07, 0.2, 0, 0, 0, 0, 0.065), 0x9a958c, 6, 4);
    b.cone(0.03, 0.06, 4, p.m(0.14, 0.19, 0.01, 0, 0, -PI / 2), 0x8a857c);
    b.ball(p.m(0.09, 0.23, 0.055, 0, 0, 0, 0.012), BLACK, 3, 2);
  },
  sundial(p) {
    const b = p.b;
    b.cyl(0.12, 0.13, 0.05, 10, p.m(0, 0.025, 0), STONE);
    b.box(0.006, 0.08, 0.1, p.m(0, 0.08, 0, 0, 0, 0), 0x8a8f99);
    b.box(0.006, 0.1, 0.006, p.m(0, 0.09, 0.03, 0.7, 0, 0), 0x8a8f99);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      b.box(0.02, 0.006, 0.006, p.m(Math.cos(a) * 0.09, 0.052, Math.sin(a) * 0.09, 0, -a, 0), BLACK);
    }
  },
  bowling(p) {
    const b = p.b;
    b.ball(p.m(0, 0.12, 0, 0, 0, 0, 0.12), 0x3b2a6e, 10, 8);
    for (const [sx, sy] of [[-0.03, 0.17], [0.02, 0.18], [0, 0.13]]) b.ball(p.m(sx, sy, 0.1, 0, 0, 0, 0.018), BLACK, 4, 3);
  },
  painting(p) {
    const b = p.b;
    b.box(0.24, 0.18, 0.03, p.m(0, 0.12, 0, -0.15, 0, 0), 0xc7a77a);
    b.box(0.2, 0.14, 0.01, p.m(0, 0.12, 0.016, -0.15, 0, 0), 0xe8d5a8);
    b.box(0.07, 0.04, 0.005, p.m(-0.04, 0.12, 0.024, -0.15, 0, 0.2), 0x9b3a2a);
    b.box(0.01, 0.05, 0.005, p.m(0.05, 0.13, 0.024, -0.15, 0, 0), 0x3a2a1a);
    b.ball(p.m(0.05, 0.165, 0.025, 0, 0, 0, 0.012), 0x3a2a1a, 3, 2);
  },
  tablet(p) {
    const b = p.b;
    b.box(0.17, 0.24, 0.045, p.m(0, 0.12, 0, 0, 0.1, 0.05), 0xb8a98c);
    for (let i = 0; i < 4; i++) b.box(0.11 - (i % 2) * 0.03, 0.012, 0.006, p.m(-0.005, 0.19 - i * 0.04, 0.025, 0, 0.1, 0.05), 0x6e6250);
  },
  tooth(p) {
    const b = p.b;
    b.ball(p.m(0, 0.2, 0, 0, 0, 0, 0.1, 0.08, 0.08), WHITE, 7, 5);
    for (const sx of [-0.045, 0.045]) b.cone(0.04, 0.15, 5, p.m(sx, 0.08, 0, PI, 0, sx > 0 ? -0.15 : 0.15), WHITE);
  },
  tuningfork(p) {
    const b = p.b;
    b.cyl(0.012, 0.012, 0.12, 5, p.m(0, 0.06, 0), 0xc9ccd2);
    for (const sx of [-0.03, 0.03]) b.box(0.016, 0.16, 0.016, p.m(sx, 0.2, 0), 0xc9ccd2);
    b.box(0.076, 0.016, 0.016, p.m(0, 0.125, 0), 0xc9ccd2);
    b.ico(0.02, 0, p.m(0, 0.02, 0), 0x9ff6ff);
  },
  bowtie(p) {
    const b = p.b;
    for (const s of [-1, 1]) b.cone(0.07, 0.12, 4, p.m(s * 0.06, 0.12, 0, 0, 0, s * PI / 2, 1, 1, 0.35), 0x2b2b33);
    b.box(0.04, 0.05, 0.035, p.m(0, 0.12, 0), 0x2b2b33);
    b.ball(p.m(0.06, 0.15, 0.02, 0, 0, 0, 0.012), WHITE, 3, 2);
  },
  crystalball(p) {
    const b = p.b;
    b.cyl(0.06, 0.09, 0.06, 8, p.m(0, 0.03, 0), BRASS);
    b.ball(p.m(0, 0.15, 0, 0, 0, 0, 0.1), 0xc89bff, 10, 8);
    b.ball(p.m(0.03, 0.18, 0.06, 0, 0, 0, 0.025), WHITE, 4, 3);
  },
  disco(p) {
    const b = p.b;
    b.ico(0.11, 1, p.m(0, 0.13, 0), 0xd4d9e0, (x, y, z) => (Math.floor((x + y + z) * 40) % 3 === 0 ? 0xffffff : -1));
    b.cyl(0.004, 0.004, 0.06, 3, p.m(0, 0.27, 0), 0x6b6b6b);
  },
  thermometer(p) {
    const b = p.b;
    b.cyl(0.02, 0.02, 0.24, 6, p.m(0, 0.15, 0), WHITE);
    b.cyl(0.01, 0.01, 0.22, 4, p.m(0, 0.14, 0.012), RED);
    b.ball(p.m(0, 0.035, 0, 0, 0, 0, 0.035), RED, 6, 4);
  },
  extinguisher(p) {
    const b = p.b;
    b.cyl(0.055, 0.055, 0.2, 8, p.m(0, 0.1, 0), RED);
    b.dome(p.m(0, 0.2, 0, 0, 0, 0, 0.055, 0.04, 0.055), RED, 8, 3);
    b.box(0.07, 0.02, 0.02, p.m(0.02, 0.255, 0), 0x2b2b33);
    b.cyl(0.012, 0.012, 0.12, 4, p.m(-0.06, 0.2, 0, 0, 0, 0.5), 0x2b2b33);
    b.box(0.08, 0.05, 0.005, p.m(0, 0.12, 0.056), WHITE);
  },
  icecube(p) {
    const b = p.b;
    b.box(0.16, 0.16, 0.16, p.m(0, 0.08, 0, 0.1, 0.4, 0), 0xcff6ff);
    b.box(0.06, 0.06, 0.005, p.m(0.02, 0.11, 0.08, 0.1, 0.4, 0), 0xffffff);
  },
  alarmclock(p) {
    const b = p.b;
    b.cyl(0.1, 0.1, 0.06, 10, p.m(0, 0.13, 0, PI / 2, 0, 0), 0x4a9dff);
    b.cyl(0.085, 0.085, 0.01, 10, p.m(0, 0.13, 0.032, PI / 2, 0, 0), WHITE);
    b.box(0.008, 0.05, 0.005, p.m(0, 0.15, 0.04), BLACK);
    b.box(0.04, 0.008, 0.005, p.m(0.018, 0.13, 0.04), BLACK);
    for (const sx of [-0.07, 0.07]) {
      b.dome(p.m(sx, 0.225, 0, 0, 0, sx > 0 ? -0.4 : 0.4, 0.04, 0.03, 0.04), BRASS, 6, 2);
      b.cyl(0.008, 0.008, 0.05, 3, p.m(sx * 0.9, 0.035, 0), 0x2b2b33);
    }
  },
  manual(p) {
    const b = p.b;
    b.box(0.17, 0.22, 0.04, p.m(0, 0.15, 0, 0, 0, 0.4), 0xb45cff);
    b.box(0.16, 0.21, 0.036, p.m(0.004, 0.15, 0, 0, 0, 0.4), WHITE);
    b.box(0.17, 0.22, 0.01, p.m(0, 0.15, 0.021, 0, 0, 0.4), 0xb45cff);
    b.ball(p.m(0.0, 0.15, 0.03, 0, 0, 0, 0.03), 0xffd23a, 4, 3);
  },
  blackhole(p) {
    const b = p.b;
    b.ball(p.m(0, 0.14, 0, 0, 0, 0, 0.07), 0x0b0816, 8, 6);
    b.torus(0.11, 0.018, 3, 14, PI * 2, p.m(0, 0.14, 0, PI / 2 - 0.3, 0, 0.2), 0xff9a2e);
    b.torus(0.085, 0.01, 3, 12, PI * 2, p.m(0, 0.14, 0, PI / 2 - 0.3, 0, 0.2), 0xffd36e);
  },
  form(p) {
    const b = p.b;
    b.box(0.17, 0.23, 0.006, p.m(0, 0.12, 0, -0.2, 0, 0.08), WHITE);
    for (let i = 0; i < 5; i++) b.box(0.12, 0.008, 0.004, p.m(-0.005, 0.19 - i * 0.03, 0.006 + i * 0.006, -0.2, 0, 0.08), 0x9aa0b0);
    b.box(0.06, 0.03, 0.004, p.m(0.03, 0.06, 0.03, -0.2, 0, 0.08), 0xb45cff);
  },
  clipboard(p) {
    const b = p.b;
    b.box(0.17, 0.23, 0.015, p.m(0, 0.12, 0, -0.2, 0, -0.1), 0xa8743f);
    b.box(0.145, 0.19, 0.005, p.m(0, 0.11, 0.01, -0.2, 0, -0.1), WHITE);
    b.box(0.06, 0.025, 0.02, p.m(0, 0.235, 0.012, -0.2, 0, -0.1), BRASS);
    b.box(0.07, 0.035, 0.006, p.m(0.02, 0.07, 0.022, -0.2, 0, -0.1), RED);
  },
  generic(p, tier) {
    // A mystery parcel tied with a ribbon in the find's tier colour.
    const b = p.b;
    const c = RARITY_COLORS[Math.max(0, Math.min(6, tier))] ?? 0xb8bcc4;
    b.box(0.18, 0.15, 0.16, p.m(0, 0.075, 0, 0, 0.3, 0), 0xc89a5f);
    b.box(0.19, 0.155, 0.03, p.m(0, 0.075, 0, 0, 0.3, 0), c);
    b.box(0.03, 0.155, 0.17, p.m(0, 0.075, 0, 0, 0.3, 0), c);
    b.ball(p.m(0, 0.17, 0, 0, 0, 0, 0.035, 0.025, 0.035), c, 5, 3);
  },
};

/** Icon keys with a dedicated model (others fall back to 'generic'). */
export const FIND_MODEL_KEYS: readonly string[] = Object.keys(FIND_MODELS);

/** Append the mini model for a find icon, standing at (x, y, z) world. */
export function buildFindModel(b: GeoBuilder, icon: string, tier: number, x: number, y: number, z: number, scale = 1): void {
  const fn = FIND_MODELS[icon] ?? FIND_MODELS.generic;
  fn(new Place(b, x, y, z, 0, scale), tier);
}

// =====================================================================================
// Fossil skeletons (SPEC §10.2): big low-poly landmarks on the lawn for completed sets.
// =====================================================================================

function vertebrae(p: Place, pts: readonly number[], r0: number, r1: number, color = BONE): void {
  const n = pts.length / 2;
  for (let i = 0; i < n; i++) {
    const t = n > 1 ? i / (n - 1) : 0;
    const r = r0 + (r1 - r0) * t;
    p.b.ball(p.m(pts[i * 2], pts[i * 2 + 1], 0, 0, 0, 0, r, r * 0.85, r), i % 2 ? color : BONE_DARK, 6, 4);
  }
}

function ribs(p: Place, x0: number, x1: number, y: number, n: number, r: number): void {
  for (let i = 0; i < n; i++) {
    const x = x0 + ((x1 - x0) * i) / Math.max(1, n - 1);
    const rr = r * (0.75 + 0.25 * Math.sin((PI * (i + 0.5)) / n));
    p.b.torus(rr, 0.035, 3, 7, PI * 1.1, p.m(x, y, 0, 0, PI / 2, -PI * 0.05 - PI / 2), BONE);
  }
}

function skeletonStand(p: Place, w: number): void {
  p.b.box(w, 0.18, 1.2, p.m(0, 0.09, 0), 0x9c968a);
  p.b.box(w - 0.15, 0.06, 1.05, p.m(0, 0.2, 0), 0xb8b2a4);
  p.b.box(0.5, 0.22, 0.04, p.m(0, 0.14, 0.61), BRASS);
}

const SKELETONS: ((p: Place) => void)[] = [
  // 0: Mole-asaurus Rex: upright, big-headed, tiny arms with huge mole digging claws.
  (p) => {
    const b = p.b;
    skeletonStand(p, 2.6);
    for (const sx of [-0.3, 0.3]) {
      b.cyl(0.07, 0.09, 0.75, 5, p.m(sx * 0.4, 0.62, sx, 0, 0, 0.15), BONE);
      b.cyl(0.06, 0.07, 0.6, 5, p.m(sx * 0.4 + 0.08, 1.2, sx, 0, 0, -0.25), BONE);
      b.box(0.3, 0.06, 0.16, p.m(sx * 0.4 - 0.04, 0.26, sx), BONE_DARK);
    }
    b.ball(p.m(0.05, 1.5, 0, 0, 0, 0.3, 0.32, 0.22, 0.24), BONE_DARK, 6, 4);
    vertebrae(p, [0.1, 1.55, 0.3, 1.8, 0.45, 2.02, 0.55, 2.2], 0.11, 0.09);
    ribs(p, 0.15, 0.45, 1.75, 4, 0.28);
    vertebrae(p, [-0.2, 1.4, -0.45, 1.25, -0.7, 1.05, -0.92, 0.85, -1.08, 0.62, -1.18, 0.42], 0.1, 0.045);
    // Skull + jaw + eye holes + teeth.
    b.box(0.62, 0.34, 0.36, p.m(0.85, 2.42, 0, 0, 0, -0.12), BONE);
    b.box(0.5, 0.1, 0.3, p.m(0.88, 2.17, 0, 0, 0, -0.05), BONE_DARK);
    for (const sz of [-0.12, 0.12]) b.ball(p.m(0.78, 2.5, sz * 1.6, 0, 0, 0, 0.07), BLACK, 5, 3);
    for (let i = 0; i < 5; i++) b.cone(0.025, 0.07, 4, p.m(0.68 + i * 0.09, 2.24, 0.13, PI, 0, 0), WHITE);
    // Tiny arms with big digging claws.
    for (const sz of [-0.18, 0.18]) {
      b.cyl(0.035, 0.035, 0.3, 4, p.m(0.58, 1.82, sz, 0, 0, 1.0), BONE);
      for (let k = 0; k < 3; k++) b.cone(0.03, 0.16, 4, p.m(0.74, 1.72 - k * 0.04, sz + (k - 1) * 0.04, 0, 0, 2.3), BONE_DARK);
    }
  },
  // 1: Great Earth Eel: a long spine arching in and out of the stand.
  (p) => {
    skeletonStand(p, 2.8);
    const pts: number[] = [];
    for (let i = 0; i < 18; i++) {
      const t = i / 17;
      pts.push(-1.25 + t * 2.4, 0.25 + Math.max(0, Math.sin(t * PI * 2.2 + 0.25)) * 1.05 + t * 0.35);
    }
    vertebrae(p, pts, 0.1, 0.13);
    for (let i = 2; i < 16; i += 2) p.b.torus(0.17, 0.025, 3, 6, PI, p.m(pts[i * 2], pts[i * 2 + 1], 0, 0, PI / 2, PI), BONE_DARK);
    // Skull at the high end with a long jaw and a crest fin.
    const hx = pts[17 * 2] + 0.2;
    const hy = pts[17 * 2 + 1] + 0.1;
    p.b.box(0.5, 0.24, 0.26, p.m(hx, hy, 0, 0, 0, 0.25), BONE);
    p.b.box(0.42, 0.08, 0.2, p.m(hx + 0.02, hy - 0.16, 0, 0, 0, 0.1), BONE_DARK);
    p.b.ball(p.m(hx - 0.05, hy + 0.06, 0.12, 0, 0, 0, 0.05), BLACK, 5, 3);
    p.b.cone(0.1, 0.35, 4, p.m(hx - 0.15, hy + 0.25, 0, 0, 0, 0.5), BONE_DARK);
  },
  // 2: Crystal Penguin: upright, flippers out, crystals growing through the bones.
  (p) => {
    const b = p.b;
    skeletonStand(p, 2.0);
    for (const sx of [-0.18, 0.18]) {
      b.cyl(0.05, 0.05, 0.4, 5, p.m(sx, 0.42, 0), BONE);
      b.box(0.24, 0.05, 0.2, p.m(sx + 0.04, 0.24, 0.06), BONE_DARK);
    }
    b.ball(p.m(0, 0.72, 0, 0, 0, 0, 0.3, 0.16, 0.24), BONE_DARK, 6, 4);
    vertebrae(p, [0, 0.82, 0, 1.0, 0, 1.18, 0, 1.36, 0, 1.52], 0.08, 0.07);
    for (let i = 0; i < 5; i++) b.torus(0.22 - Math.abs(i - 2) * 0.03, 0.03, 3, 8, PI * 1.6, p.m(0, 0.92 + i * 0.13, 0, PI / 2, 0, PI * 0.7), BONE);
    for (const sx of [-1, 1]) {
      b.box(0.5, 0.06, 0.12, p.m(sx * 0.42, 1.2, 0, 0, 0, sx * -0.6), BONE);
      b.box(0.3, 0.05, 0.1, p.m(sx * 0.72, 0.98, 0, 0, 0, sx * -1.0), BONE_DARK);
    }
    b.ball(p.m(0, 1.78, 0, 0, 0, 0, 0.24, 0.22, 0.22), BONE, 7, 5);
    b.cone(0.07, 0.3, 4, p.m(0, 1.72, 0.3, PI / 2, 0, 0), 0xffd36e);
    for (const sx of [-0.09, 0.09]) b.ball(p.m(sx, 1.84, 0.18, 0, 0, 0, 0.05), BLACK, 5, 3);
    const crystal = [0x9ff6ff, 0x4ff0ff, 0xb45cff];
    const spots = [0.25, 1.35, 0.18, -0.2, 1.05, 0.15, 0.1, 2.0, -0.05, 0.55, 0.3, 0.3, -0.5, 0.3, 0.2];
    for (let i = 0; i < spots.length; i += 3) b.octa(0.1, p.m(spots[i], spots[i + 1], spots[i + 2], 0, i, 0.3, 0.8, 1.5, 0.8), crystal[(i / 3) % 3]);
  },
  // 3: Lava Lizard King: low and long, four legs, a crown on the skull.
  (p) => {
    const b = p.b;
    skeletonStand(p, 3.0);
    const spine: number[] = [];
    for (let i = 0; i < 12; i++) spine.push(-0.6 + i * 0.14, 0.82 + Math.sin(i * 0.5) * 0.04);
    vertebrae(p, spine, 0.09, 0.1);
    ribs(p, -0.4, 0.5, 0.78, 6, 0.24);
    const tail: number[] = [];
    for (let i = 1; i <= 8; i++) tail.push(-0.6 - i * 0.13, 0.8 - i * 0.07 + Math.sin(i * 0.9) * 0.05);
    vertebrae(p, tail, 0.08, 0.035);
    for (const lx of [-0.45, 0.45]) for (const sz of [-0.25, 0.25]) {
      b.cyl(0.045, 0.055, 0.42, 5, p.m(lx, 0.56, sz, sz > 0 ? 0.35 : -0.35, 0, 0), BONE);
      b.cyl(0.04, 0.045, 0.3, 5, p.m(lx + 0.05, 0.3, sz * 1.5, 0, 0, 0.3), BONE_DARK);
      for (let k = 0; k < 3; k++) b.cone(0.02, 0.1, 3, p.m(lx + 0.16, 0.24, sz * 1.5 + (k - 1) * 0.05, 0, 0, -PI / 2), BONE);
    }
    b.box(0.5, 0.22, 0.3, p.m(1.0, 0.98, 0, 0, 0, -0.15), BONE);
    b.box(0.4, 0.07, 0.24, p.m(1.05, 0.83, 0, 0, 0, -0.05), BONE_DARK);
    for (const sz of [-0.1, 0.1]) b.ball(p.m(0.95, 1.05, sz * 1.6, 0, 0, 0, 0.05), BLACK, 5, 3);
    // Crown.
    b.cyl(0.14, 0.14, 0.1, 8, p.m(0.9, 1.15, 0), BRASS);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      b.cone(0.035, 0.12, 4, p.m(0.9 + Math.cos(a) * 0.12, 1.26, Math.sin(a) * 0.12), BRASS);
    }
    b.octa(0.04, p.m(0.9, 1.16, 0.15), RED);
    // Glowing magma cracks on the stand.
    b.box(0.9, 0.02, 0.04, p.m(-0.3, 0.235, 0.35, 0, 0.3, 0), 0xff7a1a);
    b.box(0.6, 0.02, 0.04, p.m(0.5, 0.235, -0.2, 0, -0.5, 0), 0xff9a3a);
  },
];

/** Append the skeleton of fossil set `set` standing at (x, 0, z). */
export function buildSkeleton(b: GeoBuilder, set: number, x: number, z: number): void {
  const fn = SKELETONS[set] ?? SKELETONS[0];
  fn(new Place(b, x, 0, z, 0, 1));
}

// =====================================================================================
// Buried Room props (SPEC §10.3): hut, lantern, note, nest, bones, rowboat (+ P2 kinds).
// (cx, cy) = template cell; floorY = world y of the room floor (top of the bottom shell row).
// Props stay inside z in [-0.48, 0.3]: behind the cut plane, in front of the back wall.
// =====================================================================================

export interface PropSpot {
  /** World x of the cell centre. */
  x: number;
  /** World y of the cell centre. */
  y: number;
  floorY: number;
  ceilY: number;
}

export function buildRoomProp(b: GeoBuilder, glow: GeoBuilder, kind: string, s: PropSpot): void {
  const p = new Place(b, s.x, s.floorY, 0);
  switch (kind) {
    case 'hut': {
      b.box(1.7, 1.25, 0.6, p.m(0, 0.63, -0.18), WOOD, (_x, y) => (Math.floor((y - s.floorY) * 6) % 2 ? 0x8d5e36 : -1));
      b.add(cylPrism(), p.m(0, 1.48, -0.18, 0, 0, 0, 1.05, 0.5, 0.36), 0xb8452f);
      b.box(0.42, 0.75, 0.04, p.m(0.3, 0.38, 0.13), WOOD_DARK);
      b.box(0.36, 0.3, 0.04, p.m(-0.45, 0.75, 0.13), 0xffd36e);
      b.box(0.06, 0.4, 0.05, p.m(-0.45, 0.75, 0.15), WOOD_DARK);
      b.box(0.5, 0.12, 0.3, p.m(-0.95, 0.06, 0.05), 0x7c7c7c);
      b.cyl(0.05, 0.05, 0.4, 5, p.m(-0.95, 0.2, 0.05, 0, 0, PI / 2), 0x5b3a22);
      break;
    }
    case 'lantern': {
      const ly = s.ceilY - 0.5;
      b.cyl(0.012, 0.012, 0.35, 3, xf(s.x, s.ceilY - 0.175, -0.1), 0x3a3a3a);
      b.cyl(0.1, 0.14, 0.06, 6, xf(s.x, ly + 0.15, -0.1), 0x3a3a3a);
      b.cyl(0.14, 0.12, 0.05, 6, xf(s.x, ly - 0.15, -0.1), 0x3a3a3a);
      glow.cyl(0.1, 0.1, 0.25, 6, xf(s.x, ly, -0.1), 0xffd36e);
      break;
    }
    case 'note': {
      const ny = s.y;
      b.box(0.42, 0.32, 0.01, xf(s.x, ny, -0.47, 0, 0, 0.06), 0xf7efd9);
      for (let i = 0; i < 3; i++) b.box(0.3 - i * 0.05, 0.02, 0.005, xf(s.x - 0.02, ny + 0.08 - i * 0.07, -0.462, 0, 0, 0.06), 0x4a4a5a);
      b.ball(xf(s.x, ny + 0.14, -0.455, 0, 0, 0, 0.025), RED, 4, 3);
      break;
    }
    case 'nest': {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * PI * 2;
        b.cyl(0.035, 0.035, 0.7, 4, p.m(Math.cos(a) * 0.3, 0.1 + (i % 2) * 0.05, -0.1 + Math.sin(a) * 0.18, 0, a + PI / 2, PI / 2 + 0.15), i % 2 ? 0xa07a4a : 0x7d5a32);
      }
      b.ball(p.m(0.35, 0.1, 0.1, 0, 0, 0, 0.09, 0.12, 0.09), 0xf6e7c8, 6, 5);
      b.ball(p.m(-0.38, 0.08, 0.05, 0.4, 0, 0.6, 0.08, 0.05, 0.08), 0xf6e7c8, 6, 4);
      break;
    }
    case 'bones': {
      b.cyl(0.035, 0.035, 0.5, 5, p.m(-0.1, 0.05, 0.05, 0, 0.3, PI / 2), BONE);
      for (const sx of [-0.35, 0.15]) b.ball(p.m(sx, 0.05, 0.05 + (sx < 0 ? -0.08 : 0.08), 0, 0, 0, 0.05), BONE, 5, 3);
      b.ball(p.m(0.35, 0.13, -0.15, 0, 0, 0, 0.15, 0.13, 0.13), BONE, 6, 4);
      b.ball(p.m(0.4, 0.15, -0.03, 0, 0, 0, 0.035), BLACK, 4, 3);
      b.cyl(0.025, 0.025, 0.35, 4, p.m(-0.25, 0.03, -0.25, 0, -0.6, PI / 2), BONE_DARK);
      break;
    }
    case 'rowboat': {
      b.box(2.4, 0.34, 0.6, p.m(0, 0.27, -0.12), WOOD, (_x, y) => (y < s.floorY + 0.25 ? 0x7d5a32 : -1));
      for (const sx of [-1.25, 1.25]) b.add(cylPrism(), p.m(sx, 0.27, -0.12, 0, 0, sx > 0 ? -PI / 2 : PI / 2, 0.34, 0.2, 0.3), WOOD);
      b.box(0.2, 0.06, 0.62, p.m(0.3, 0.42, -0.12), WOOD_DARK);
      b.box(0.2, 0.06, 0.62, p.m(-0.5, 0.42, -0.12), WOOD_DARK);
      b.cyl(0.025, 0.025, 1.5, 4, p.m(0.2, 0.62, 0.2, 0, 0, 1.1), 0xc89a5f);
      b.box(0.08, 0.3, 0.03, p.m(0.85, 0.32, 0.2, 0, 0, 1.1), 0xc89a5f);
      b.ball(p.m(-0.9, 0.5, 0.1, 0, 0, 0, 0.12, 0.08, 0.1), 0x6fb6e8, 5, 3);
      break;
    }
    case 'pillars': {
      for (const sx of [-1.4, 1.4]) {
        b.cyl(0.18, 0.2, 2.6, 6, p.m(sx, 1.3, -0.2), 0xb9a8ff);
        b.octa(0.2, p.m(sx, 2.7, -0.2), 0x9ff6ff);
      }
      break;
    }
    case 'coinPile': {
      for (let i = 0; i < 14; i++) b.cyl(0.12, 0.12, 0.03, 7, p.m(((i * 37) % 9) / 9 - 0.45, 0.02 + (i % 5) * 0.035, -0.1 + ((i * 13) % 5) * 0.05, 0.2, i, 0), BRASS);
      b.ball(p.m(0, 0.15, -0.1, 0, 0, 0, 0.45, 0.18, 0.3), 0xf2c94c, 7, 4);
      break;
    }
    case 'pod': {
      b.ball(p.m(0, 0.6, -0.15, 0, 0, 0, 0.75, 0.55, 0.32), 0xb8c0cc, 10, 6);
      glow.ball(xf(s.x, s.floorY + 0.75, 0.12, 0, 0, 0, 0.35, 0.2, 0.08), 0x7dff5a, 8, 4);
      for (const sx of [-0.5, 0.5]) b.cyl(0.04, 0.06, 0.35, 4, p.m(sx, 0.12, -0.1, 0, 0, sx > 0 ? -0.4 : 0.4), 0x8a8f99);
      break;
    }
    default: {
      b.box(0.6, 0.5, 0.5, p.m(0, 0.25, -0.15), WOOD);
      b.box(0.62, 0.06, 0.52, p.m(0, 0.4, -0.15), WOOD_DARK);
    }
  }
}
