/**
 * Lane F. The 16 original pet species as low-poly models (SPEC §7, §14), one per SPECIES `shape`
 * (src/pets/species.ts). Each faces +x, stands on y = 0, ~0.5 units tall at scale 1, coloured
 * from the species' base colour plus accents. Hauler pets (pack rat, camel cricket) carry a tiny
 * sack. Nothing here resembles existing IP: chunky shapes, dot eyes, soft colours.
 */
import { BufferGeometry, Color } from 'three';
import type { SpeciesDef } from '../pets/species';
import { GeoBuilder, xf } from './geo';

const PI = Math.PI;
const EYE = 0x1f1b24;
const PINK = 0xff9ab0;
const SACK = 0xc8a46a;

function shadeHex(hex: number, k: number): number {
  const c = new Color(hex);
  c.r = Math.min(1, c.r * k);
  c.g = Math.min(1, c.g * k);
  c.b = Math.min(1, c.b * k);
  return c.getHex();
}

/** Two dot eyes with highlights on a head centred at (x, y), facing +x/+z. */
function eyes(b: GeoBuilder, x: number, y: number, r: number, gap = 0.07): void {
  for (const sz of [-gap, gap]) {
    b.ball(xf(x, y, sz, 0, 0, 0, r * 0.6, r, r), EYE, 6, 4);
    b.ball(xf(x + r * 0.3, y + r * 0.35, sz + r * 0.3, 0, 0, 0, r * 0.35), 0xffffff, 4, 3);
  }
}

function legs(b: GeoBuilder, xs: readonly number[], z: number, h: number, r: number, hex: number): void {
  for (const x of xs) for (const sz of [-z, z]) b.cyl(r, r * 0.9, h, 5, xf(x, h / 2, sz), hex);
}

function sack(b: GeoBuilder, x: number, y: number): void {
  b.ball(xf(x, y, 0, 0, 0, 0.3, 0.13, 0.12, 0.12), SACK, 7, 5);
  b.cyl(0.05, 0.07, 0.05, 6, xf(x + 0.04, y + 0.12, 0, 0, 0, 0.3), 0xa8844a);
  b.box(0.26, 0.02, 0.2, xf(x + 0.08, y - 0.05, 0, 0, 0, -0.5), 0x8a6a3a);
}

type Builder = (b: GeoBuilder, c: number) => void;

const SHAPES: Record<SpeciesDef['shape'], Builder> = {
  mole(b, c) {
    b.ball(xf(0, 0.2, 0, 0, 0, 0, 0.27, 0.2, 0.21), c, 10, 7);
    b.ball(xf(0.25, 0.18, 0, 0, 0, 0, 0.09, 0.08, 0.08), shadeHex(c, 1.25), 6, 4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      b.ball(xf(0.34, 0.18 + Math.sin(a) * 0.045, Math.cos(a) * 0.045, 0, 0, 0, 0.025), PINK, 4, 3);
    }
    eyes(b, 0.2, 0.28, 0.025, 0.08);
    for (const sz of [-0.15, 0.15]) {
      b.ball(xf(0.15, 0.05, sz, 0, 0, 0, 0.1, 0.04, 0.08), PINK, 6, 4);
      for (let k = 0; k < 3; k++) b.cone(0.015, 0.06, 3, xf(0.25, 0.04, sz + (k - 1) * 0.04, 0, 0, -PI / 2), 0xfff1d8);
    }
    b.cone(0.03, 0.1, 4, xf(-0.29, 0.15, 0, 0, 0, PI / 2 + 0.3), PINK);
  },
  beetle(b, c) {
    b.dome(xf(-0.03, 0.12, 0, 0, 0, 0, 0.27, 0.22, 0.2), c, 10, 4, (_x, _y, z) => (Math.abs(z) < 0.012 ? 0x1f2b4a : -1));
    b.box(0.5, 0.05, 0.36, xf(-0.03, 0.12, 0), shadeHex(c, 0.6));
    b.ball(xf(0.24, 0.16, 0, 0, 0, 0, 0.09, 0.08, 0.09), 0x2b2f3a, 7, 5);
    b.cone(0.045, 0.16, 6, xf(0.36, 0.18, 0, 0, 0, -PI / 2), 0xb7bec8);
    b.torus(0.03, 0.008, 3, 6, PI * 2, xf(0.32, 0.18, 0, 0, PI / 2, 0), 0x7a7f88);
    eyes(b, 0.29, 0.2, 0.02, 0.05);
    for (let i = 0; i < 3; i++) for (const sz of [-1, 1]) b.cyl(0.012, 0.012, 0.16, 3, xf(-0.12 + i * 0.12, 0.06, sz * 0.18, sz * 0.9, 0, 0), 0x1f1b24);
  },
  hound(b, c) {
    b.ball(xf(-0.02, 0.24, 0, 0, 0, 0, 0.22, 0.13, 0.13), c, 9, 6);
    b.ball(xf(0.2, 0.36, 0, 0, 0, 0, 0.12, 0.11, 0.11), c, 8, 6);
    b.box(0.1, 0.07, 0.09, xf(0.3, 0.33, 0), shadeHex(c, 1.15));
    b.ball(xf(0.36, 0.35, 0, 0, 0, 0, 0.03), EYE, 4, 3);
    eyes(b, 0.27, 0.41, 0.02, 0.06);
    for (const sz of [-0.09, 0.09]) b.ball(xf(0.15, 0.4, sz, 0.3 * Math.sign(sz), 0, 0.6, 0.04, 0.09, 0.03), shadeHex(c, 0.7), 5, 4);
    legs(b, [-0.13, 0.12], 0.07, 0.16, 0.035, shadeHex(c, 0.85));
    b.cone(0.03, 0.14, 4, xf(-0.25, 0.32, 0, 0, 0, 0.8), c);
    for (let i = 0; i < 3; i++) b.ico(0.04, 0, xf(-0.1 + i * 0.08, 0.36, 0.02 - i * 0.02), shadeHex(c, 0.75));
  },
  pig(b, c) {
    b.ball(xf(0, 0.22, 0, 0, 0, 0, 0.24, 0.17, 0.17), c, 10, 7);
    b.ball(xf(0.2, 0.28, 0, 0, 0, 0, 0.11), c, 8, 6);
    b.cyl(0.055, 0.06, 0.06, 7, xf(0.31, 0.27, 0, 0, 0, PI / 2), shadeHex(c, 1.12));
    for (const sz of [-0.022, 0.022]) b.ball(xf(0.34, 0.27, sz, 0, 0, 0, 0.01), 0x7a3a4a, 3, 2);
    eyes(b, 0.27, 0.33, 0.018, 0.055);
    for (const sz of [-0.07, 0.07]) b.cone(0.035, 0.07, 3, xf(0.17, 0.39, sz, 0, 0, -0.3), shadeHex(c, 0.9));
    legs(b, [-0.12, 0.12], 0.08, 0.1, 0.035, shadeHex(c, 0.9));
    b.torus(0.035, 0.01, 3, 6, PI * 1.6, xf(-0.25, 0.26, 0), shadeHex(c, 0.9));
    // A little truffle in its mouth? No: a dirt smudge on the snout says it all.
    b.ball(xf(0.32, 0.22, 0.05, 0, 0, 0, 0.02), 0x6e4628, 3, 2);
  },
  worm(b, c) {
    const pts = [-0.24, 0.07, -0.12, 0.08, 0.0, 0.11, 0.1, 0.2, 0.16, 0.31];
    for (let i = 0; i < 5; i++) {
      const r = 0.085 - i * 0.004;
      const tail = i === 0;
      b.ball(xf(pts[i * 2], pts[i * 2 + 1], 0, 0, 0, 0, r * 1.1, r, r), tail ? 0xf7ff9a : i % 2 ? c : shadeHex(c, 0.85), 8, 6);
    }
    eyes(b, 0.21, 0.34, 0.02, 0.05);
    b.torus(0.03, 0.007, 3, 6, PI, xf(0.23, 0.29, 0.0, 0, PI / 2, PI), 0x3a5a1a);
  },
  moth(b, c) {
    b.ball(xf(0, 0.25, 0, 0, 0, 0.2, 0.15, 0.1, 0.1), shadeHex(c, 0.75), 8, 6);
    b.ball(xf(-0.15, 0.2, 0, 0, 0, 0.3, 0.1, 0.07, 0.07), 0xfff2a0, 7, 5);
    b.ball(xf(0.15, 0.3, 0, 0, 0, 0, 0.08), shadeHex(c, 0.9), 7, 5);
    eyes(b, 0.21, 0.33, 0.02, 0.05);
    for (const sz of [-1, 1]) {
      b.ball(xf(0.02, 0.36, sz * 0.18, sz * 0.5, 0, 0.3, 0.17, 0.02, 0.15), c, 8, 3);
      b.ball(xf(-0.1, 0.27, sz * 0.15, sz * 0.4, 0, -0.2, 0.12, 0.02, 0.1), shadeHex(c, 1.1), 7, 3);
      b.cyl(0.006, 0.006, 0.16, 3, xf(0.22, 0.42, sz * 0.04, sz * 0.3, 0, -0.5), 0x3a2a1a);
    }
  },
  newt(b, c) {
    b.ball(xf(0, 0.1, 0, 0, 0, 0, 0.2, 0.08, 0.1), c, 9, 6);
    b.ball(xf(0.2, 0.12, 0, 0, 0, 0, 0.09, 0.07, 0.08), c, 8, 6);
    eyes(b, 0.25, 0.18, 0.02, 0.055);
    b.cone(0.06, 0.25, 5, xf(-0.3, 0.09, 0, 0, 0, PI / 2), c);
    legs(b, [-0.1, 0.12], 0.09, 0.05, 0.025, shadeHex(c, 0.8));
    // Horseshoe magnet riding on its back.
    b.torus(0.075, 0.025, 4, 10, PI, xf(0, 0.27, 0, 0, 0, 0), 0xe0483e);
    for (const sx of [-0.075, 0.075]) b.box(0.05, 0.05, 0.05, xf(sx, 0.22, 0), 0xd8dde6);
    for (let i = 0; i < 3; i++) b.ball(xf(-0.08 + i * 0.08, 0.16, 0.075, 0, 0, 0, 0.018), 0xffd23a, 3, 2);
  },
  hedgehog(b, c) {
    b.ball(xf(0, 0.18, 0, 0, 0, 0, 0.21, 0.17, 0.17), shadeHex(c, 0.9), 9, 6);
    b.ball(xf(0.18, 0.14, 0, 0, 0, 0, 0.1, 0.08, 0.08), 0xe6d3b8, 7, 5);
    b.ball(xf(0.28, 0.14, 0, 0, 0, 0, 0.022), EYE, 4, 3);
    eyes(b, 0.22, 0.19, 0.018, 0.05);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * PI * 1.4 + 0.2;
      const zz = ((i % 3) - 1) * 0.08;
      b.cone(0.03, 0.13, 4, xf(-0.02 - Math.cos(a) * 0.16, 0.18 + Math.sin(a) * 0.15, zz, 0, 0, PI / 2 - a), shadeHex(c, 1.2));
    }
    legs(b, [-0.08, 0.1], 0.08, 0.05, 0.025, 0x8a8f99);
  },
  armadillo(b, c) {
    b.dome(xf(0, 0.08, 0, 0, 0, 0, 0.26, 0.24, 0.18), c, 10, 4, (x) => (Math.floor((x + 1) * 22) % 2 ? shadeHex(c, 0.8) : -1));
    b.ball(xf(0.25, 0.12, 0, 0, 0, 0, 0.09, 0.07, 0.07), shadeHex(c, 1.1), 7, 5);
    b.cone(0.03, 0.07, 4, xf(0.34, 0.11, 0, 0, 0, -PI / 2), PINK);
    for (const sz of [-0.04, 0.04]) b.cone(0.025, 0.07, 3, xf(0.22, 0.2, sz, 0, 0, 0.3), shadeHex(c, 0.85));
    eyes(b, 0.29, 0.15, 0.016, 0.045);
    legs(b, [-0.12, 0.12], 0.1, 0.08, 0.03, shadeHex(c, 0.75));
    b.cone(0.03, 0.18, 4, xf(-0.3, 0.07, 0, 0, 0, PI / 2 + 0.2), c);
  },
  crab(b, c) {
    b.ball(xf(0, 0.17, 0, 0, 0, 0, 0.18, 0.1, 0.22), c, 10, 6);
    for (const sz of [-1, 1]) {
      b.cyl(0.01, 0.01, 0.1, 3, xf(0.1, 0.29, sz * 0.06), shadeHex(c, 0.8));
      b.ball(xf(0.1, 0.35, sz * 0.06, 0, 0, 0, 0.03), 0xffffff, 5, 4);
      b.ball(xf(0.125, 0.355, sz * 0.065, 0, 0, 0, 0.016), EYE, 4, 3);
      b.ball(xf(0.24, 0.17, sz * 0.22, 0, 0, 0, 0.09, 0.06, 0.06), shadeHex(c, 1.1), 7, 5);
      b.cone(0.04, 0.08, 4, xf(0.33, 0.19, sz * 0.22, 0, 0, -PI / 2 - 0.3), shadeHex(c, 1.1));
      for (let i = 0; i < 3; i++) b.cyl(0.012, 0.012, 0.18, 3, xf(-0.08 + i * 0.07, 0.07, sz * 0.24, sz * 1.0, 0, 0), shadeHex(c, 0.8));
    }
    b.box(0.08, 0.012, 0.02, xf(0.17, 0.15, 0), 0x7a2a1a);
  },
  rat(b, c) {
    b.ball(xf(-0.02, 0.17, 0, 0, 0, 0, 0.2, 0.13, 0.13), c, 9, 6);
    b.ball(xf(0.18, 0.2, 0, 0, 0, 0, 0.09, 0.08, 0.08), c, 8, 6);
    b.cone(0.05, 0.1, 6, xf(0.29, 0.19, 0, 0, 0, -PI / 2), shadeHex(c, 1.15));
    b.ball(xf(0.34, 0.19, 0, 0, 0, 0, 0.015), PINK, 3, 2);
    for (const sz of [-0.06, 0.06]) b.ball(xf(0.15, 0.3, sz, 0, 0, 0, 0.05, 0.06, 0.02), PINK, 6, 4);
    eyes(b, 0.23, 0.24, 0.016, 0.045);
    legs(b, [-0.1, 0.1], 0.07, 0.06, 0.025, PINK);
    b.torus(0.15, 0.012, 3, 8, PI * 0.8, xf(-0.34, 0.2, 0, 0, 0, PI * 0.9), PINK);
    sack(b, -0.06, 0.34);
  },
  cricket(b, c) {
    b.ball(xf(0, 0.2, 0, 0, 0, -0.2, 0.2, 0.13, 0.12), c, 9, 6);
    b.ball(xf(0.18, 0.16, 0, 0, 0, 0, 0.08, 0.09, 0.08), shadeHex(c, 0.9), 7, 5);
    eyes(b, 0.22, 0.2, 0.02, 0.05);
    for (const sz of [-1, 1]) {
      b.cyl(0.006, 0.006, 0.3, 3, xf(0.3, 0.33, sz * 0.04, sz * 0.2, 0, -0.9), shadeHex(c, 0.7));
      b.cyl(0.02, 0.015, 0.22, 4, xf(-0.12, 0.2, sz * 0.13, 0, 0, 0.9), shadeHex(c, 0.8));
      b.cyl(0.012, 0.012, 0.2, 3, xf(-0.2, 0.09, sz * 0.13, 0, 0, -0.5), shadeHex(c, 0.8));
      b.cyl(0.01, 0.01, 0.12, 3, xf(0.1, 0.06, sz * 0.1, sz * 0.4, 0, 0), shadeHex(c, 0.8));
    }
    sack(b, -0.02, 0.36);
  },
  golem(b, c) {
    b.ico(0.17, 0, xf(0, 0.22, 0, 0, 0.3, 0, 1, 1.05, 0.9), 0x8a8f99);
    b.ico(0.1, 0, xf(0.1, 0.42, 0, 0, 0.6, 0), 0x9aa0aa);
    b.box(0.07, 0.03, 0.12, xf(0.17, 0.44, 0), 0x2b2540);
    for (const sz of [-0.035, 0.035]) b.box(0.012, 0.025, 0.02, xf(0.2, 0.445, sz), 0xbff6ff);
    for (const sz of [-1, 1]) {
      b.ico(0.07, 0, xf(0.04, 0.18, sz * 0.19), 0x7a7f88);
      b.octa(0.07, xf(-0.02, 0.39, sz * 0.13, 0, 0, sz * 0.3, 0.8, 1.6, 0.8), c);
      b.box(0.08, 0.1, 0.08, xf(0, 0.05, sz * 0.08), 0x7a7f88);
    }
    b.octa(0.05, xf(-0.12, 0.3, 0, 0, 0, 0.5, 0.8, 1.4, 0.8), shadeHex(c, 1.2));
  },
  snail(b, c) {
    b.ball(xf(0.02, 0.06, 0, 0, 0, 0, 0.26, 0.06, 0.1), 0xf2d3a8, 9, 5);
    b.ball(xf(0.22, 0.12, 0, 0, 0, 0, 0.07, 0.09, 0.07), 0xf2d3a8, 7, 5);
    for (const sz of [-0.035, 0.035]) {
      b.cyl(0.01, 0.01, 0.12, 3, xf(0.25, 0.25, sz, sz * 4, 0, -0.3), 0xf2d3a8);
      b.ball(xf(0.28, 0.31, sz * 1.4, 0, 0, 0, 0.022), EYE, 4, 3);
    }
    for (let i = 0; i < 3; i++) b.torus(0.11 - i * 0.03, 0.05 - i * 0.01, 5, 10, PI * 2, xf(-0.05, 0.21 + i * 0.015, 0, 0, 0, 0), i % 2 ? shadeHex(c, 0.8) : c);
    b.ball(xf(-0.05, 0.21, 0, 0, 0, 0, 0.05, 0.05, 0.06), shadeHex(c, 0.7), 6, 4);
    // A four-leaf clover sprouting from the shell.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * PI * 2;
      b.ball(xf(-0.05 + Math.cos(a) * 0.04, 0.38, Math.sin(a) * 0.04, 0, a, 0, 0.04, 0.01, 0.03), 0x3fbf4a, 5, 3);
    }
    b.cyl(0.006, 0.006, 0.06, 3, xf(-0.05, 0.35, 0), 0x2f8f3a);
  },
  slug(b, c) {
    b.ball(xf(0, 0.08, 0, 0, 0, 0, 0.28, 0.08, 0.1), c, 10, 6);
    b.ball(xf(0.18, 0.12, 0, 0, 0, 0, 0.1, 0.09, 0.08), c, 8, 6);
    for (const sz of [-0.035, 0.035]) {
      b.cyl(0.012, 0.012, 0.13, 3, xf(0.22, 0.24, sz, sz * 4, 0, -0.25), c);
      b.ball(xf(0.24, 0.3, sz * 1.4, 0, 0, 0, 0.025), EYE, 4, 3);
    }
    for (let i = 0; i < 4; i++) b.octa(0.035, xf(-0.15 + i * 0.08, 0.15 + (i % 2) * 0.02, 0, 0, i, 0.2, 0.7, 1.5, 0.7), 0xe8fbff);
    b.torus(0.03, 0.007, 3, 6, PI, xf(0.27, 0.1, 0.0, 0, PI / 2, PI), 0x3a6a8a);
  },
  axolotl(b, c) {
    b.ball(xf(-0.02, 0.12, 0, 0, 0, 0, 0.2, 0.09, 0.1), c, 9, 6);
    b.ball(xf(0.18, 0.16, 0, 0, 0, 0, 0.11, 0.09, 0.1), c, 8, 6);
    eyes(b, 0.25, 0.2, 0.018, 0.06);
    b.torus(0.04, 0.008, 3, 6, PI, xf(0.28, 0.13, 0.0, 0, PI / 2, PI), 0xd8607a);
    for (const sz of [-1, 1]) for (let k = 0; k < 3; k++) b.cone(0.02, 0.1, 4, xf(0.14, 0.2 + k * 0.035, sz * 0.11, sz * (0.9 + k * 0.25), 0, 0.4), 0xff8aa8);
    b.ball(xf(-0.28, 0.13, 0, 0, 0, 0, 0.14, 0.05, 0.02), shadeHex(c, 0.95), 7, 4);
    legs(b, [-0.1, 0.1], 0.08, 0.05, 0.02, shadeHex(c, 0.92));
  },
};

/** Build the model for a species (by its `shape`) in its base colour. */
export function buildPetModel(def: SpeciesDef): BufferGeometry {
  const b = new GeoBuilder();
  (SHAPES[def.shape] ?? SHAPES.mole)(b, def.color);
  return b.build();
}

/** Guard pets curled up in a ball (SPEC §7 "rolls into a ball"): banded armour sphere. */
export function buildGuardBall(color: number): BufferGeometry {
  const b = new GeoBuilder();
  b.ball(xf(0, 0, 0, 0, 0, 0, 0.2), color, 10, 8, (_x, y) => (Math.floor((y + 1) * 18) % 2 ? shadeHex(color, 0.75) : -1));
  return b.build();
}

/** Sniffer arrow (points along +x), drawn with the glow material. */
export function buildSnifferArrow(): BufferGeometry {
  const b = new GeoBuilder();
  b.box(0.18, 0.05, 0.03, xf(-0.06, 0, 0), 0xffd23a);
  b.cone(0.07, 0.12, 4, xf(0.08, 0, 0, 0, 0, -PI / 2, 1, 1, 0.4), 0xffd23a);
  return b.build();
}

export const PET_SHAPES = Object.keys(SHAPES) as SpeciesDef['shape'][];
