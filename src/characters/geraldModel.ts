/**
 * Lane F. Gerald (SPEC §12, §14): colossal, sleepy, round and friendly; part mole (velvet snout
 * with a ring of soft nose-nubs, big pink digging paws with pale claws), part whale (one huge
 * rounded body, a pale grooved belly, side flippers, a tail fluke and a blowhole). All original.
 * Soft shapes, <= 5k triangles in total (tests/f-characters.test.ts builds and counts them).
 *
 * Local space: origin at the cavern floor under his centre, +y up, +z toward the camera, units =
 * cells. He sits behind the cut plane: front of the snout at local z ~7.2 when the root is at
 * world z = -7.5 (cut plane z = +0.5 -> local 8).
 */
import { BufferGeometry } from 'three';
import { GeoBuilder, xf } from './geo';

const PI = Math.PI;
const BODY = 0x8f8ab8;
const BODY_TOP = 0x7d78a8;
const BELLY = 0xf1e4cf;
const BELLY_GROOVE = 0xe2d2ba;
const SNOUT = 0xa7a2cf;
const NOSE = 0xff9ab0;
const CHEEK = 0xffb6c4;
const PAW = 0xd9a9b3;
const CLAW = 0xfff1d8;
const DARK = 0x2b2540;
const MOUTH = 0x6b2a3a;

/** Body ellipsoid (local). */
export const GERALD_BODY = { cx: 0, cy: 6.0, cz: 0, rx: 12.5, ry: 7.0, rz: 6.2 } as const;
/** Feature anchors (local). */
export const GERALD_FACE = { eyeY: 9.0, eyeX: 3.2, noseY: 7.4, mouthY: 5.25, hatY: 12.9 } as const;

/** z of the body surface at (x, y), or the body centre if outside. */
export function bodySurfaceZ(x: number, y: number): number {
  const B = GERALD_BODY;
  const k = 1 - ((x - B.cx) / B.rx) ** 2 - ((y - B.cy) / B.ry) ** 2;
  return B.cz + (k > 0 ? B.rz * Math.sqrt(k) : 0);
}

export interface GeraldParts {
  /** Everything static (incl. the right closed eye and the closed smile). */
  body: BufferGeometry;
  /** Left closed eyelid arc (hidden when the eye opens). Origin at the eye centre. */
  leftLid: BufferGeometry;
  /** Left open eye (scale y 0..1 to open). Origin at the eye centre. */
  eyeOpen: BufferGeometry;
  /** Open mouth for the yawn (scale 0..1). Origin at the top of the mouth. */
  mouth: BufferGeometry;
}

function closedEye(b: GeoBuilder, x: number, y: number, z: number): void {
  // A sleepy "u" arc.
  b.torus(0.78, 0.15, 4, 10, PI, xf(x, y, z, -0.35, 0, PI), DARK);
}

export function buildGeraldParts(): GeraldParts {
  const B = GERALD_BODY;
  const F = GERALD_FACE;
  const b = new GeoBuilder();
  // Body: one huge soft ellipsoid; pale grooved belly underneath the front, darker back.
  b.ball(xf(B.cx, B.cy, B.cz, 0, 0, 0, B.rx, B.ry, B.rz), BODY, 28, 18, (x, y, z, _nx, ny, nz) => {
    void x;
    void z;
    if (nz > 0.2 && y < B.cy + 0.9 && ny < 0.35) return Math.floor((y + 40) * 1.2) % 2 ? BELLY : BELLY_GROOVE;
    if (y > B.cy + B.ry * 0.62) return BODY_TOP;
    return -1;
  });
  // Side flippers (whale) and forearms + big mole digging paws resting on the floor.
  for (const s of [-1, 1]) {
    b.ball(xf(s * 12.1, 4.6, 1.0, 0, s * -0.3, s * 0.55, 2.7, 0.5, 1.3), BODY_TOP, 10, 6);
    b.ball(xf(s * 6.4, 2.1, 3.7, 0.3, 0, s * -0.25, 1.4, 2.2, 1.4), BODY, 10, 8);
    b.ball(xf(s * 6.2, 0.6, 5.3, 0, 0, 0, 2.1, 0.75, 1.55), PAW, 12, 8);
    for (let k = 0; k < 5; k++) {
      const cx = s * 6.2 + (k - 2) * 0.82;
      b.cone(0.24, 0.95, 5, xf(cx, 0.45, 6.75, PI / 2, 0, 0), CLAW);
    }
  }
  // Tail fluke curled round to the front on the right.
  b.ball(xf(10.4, 1.1, 3.9, 0, -0.65, 0, 3.0, 1.1, 1.3), BODY, 10, 6);
  for (const s of [-1, 1]) b.ball(xf(12.6 + s * 0.4, 0.55, 5.9 + s * 1.0, 0, -0.2 + s * 0.7, 0, 1.9, 0.32, 1.0), BODY_TOP, 10, 6);
  // Blowhole on top.
  b.torus(0.5, 0.14, 4, 10, PI * 2, xf(0, B.cy + B.ry - 0.12, 0.8, PI / 2 - 0.1, 0, 0), DARK);
  // Snout (mole), nose with nostrils, a ring of soft nose-nubs, whiskers.
  const snoutZ = bodySurfaceZ(0, 7.1) - 0.6;
  b.ball(xf(0, 7.1, snoutZ, 0, 0, 0, 2.4, 1.6, 1.5), SNOUT, 14, 8);
  const noseZ = snoutZ + 1.3;
  b.ball(xf(0, F.noseY, noseZ, 0, 0, 0, 1.0, 0.75, 0.55), NOSE, 12, 8);
  for (const sx of [-0.36, 0.36]) b.ball(xf(sx, F.noseY - 0.12, noseZ + 0.45, 0, 0, 0, 0.16, 0.2, 0.1), MOUTH, 6, 4);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * PI * 2 + PI / 8;
    b.ball(xf(Math.cos(a) * 1.15, F.noseY + Math.sin(a) * 0.9, noseZ - 0.1, 0, 0, 0, 0.24), NOSE, 5, 3);
  }
  for (const s of [-1, 1])
    for (let k = 0; k < 3; k++) b.box(2.2, 0.06, 0.06, xf(s * 3.3, 7.0 + (k - 1) * 0.32, snoutZ + 0.5, 0, s * 0.25, s * (k - 1) * 0.16), 0x4a4560);
  // Closed smile under the snout.
  b.torus(1.05, 0.11, 4, 10, PI * 0.9, xf(0, F.mouthY + 0.5, bodySurfaceZ(0, F.mouthY) + 0.15, -0.25, 0, PI + PI * 0.05), MOUTH);
  // Cheeks.
  for (const s of [-1, 1]) b.ball(xf(s * 4.6, 7.0, bodySurfaceZ(4.6, 7.0) - 0.05, 0, s * 0.35, 0, 1.0, 0.62, 0.3), CHEEK, 10, 6);
  // Right eye: closed (the left one is a separate part so it can open).
  closedEye(b, F.eyeX, F.eyeY, bodySurfaceZ(F.eyeX, F.eyeY) + 0.12);
  const body = b.build();

  const lid = new GeoBuilder();
  closedEye(lid, 0, 0, 0);

  const eye = new GeoBuilder();
  eye.ball(xf(0, 0, 0, 0, 0, 0, 1.0, 0.88, 0.35), 0xfbf8f2, 12, 8);
  eye.ball(xf(0.18, -0.12, 0.27, 0, 0, 0, 0.5, 0.52, 0.18), DARK, 10, 6);
  eye.ball(xf(0.32, 0.08, 0.42, 0, 0, 0, 0.14, 0.14, 0.06), 0xffffff, 6, 4);

  const mouth = new GeoBuilder();
  mouth.ball(xf(0, -1.0, 0, 0, 0, 0, 1.45, 1.1, 0.28), MOUTH, 12, 8);
  mouth.ball(xf(0, -1.65, 0.16, 0, 0, 0, 0.85, 0.42, 0.18), 0xff7a8a, 8, 5);
  for (const sx of [-0.45, 0.45]) mouth.box(0.32, 0.3, 0.1, xf(sx, -0.12, 0.2), 0xfffaf0);

  return { body, leftLid: lid.build(), eyeOpen: eye.build(), mouth: mouth.build() };
}

/** Number of distinct rebirth hats (SPEC §12 P2); hat index = (rebirths - 1) % HAT_COUNT. */
export const HAT_COUNT = 8;

/**
 * Gerald's rebirth hat for `rebirths` (0 = none): party hat, crown, tiny beanie, top hat, flower
 * crown, chef's hat, cowboy hat, propeller cap. Local to the hat anchor (top of his head).
 */
export function buildGeraldHat(rebirths: number): BufferGeometry | null {
  if (rebirths <= 0) return null;
  const b = new GeoBuilder();
  switch ((rebirths - 1) % HAT_COUNT) {
    case 0: // Party hat
      b.add(
        new GeoBuilder().cone(1.1, 3.0, 10, xf(0, 0, 0), 0xffffff).build(),
        xf(0, 1.45, 0, -0.12, 0, 0.12),
        0xff6fa8,
        (_x, y) => (Math.floor(y * 1.6) % 2 ? 0xffd23a : -1),
      );
      b.ball(xf(-0.35, 3.0, -0.35, 0, 0, 0, 0.38), 0x4ff0ff, 8, 6);
      break;
    case 1: // Crown
      b.cyl(1.5, 1.4, 0.9, 12, xf(0, 0.4, 0), 0xffc62e);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * PI * 2;
        b.cone(0.32, 0.9, 4, xf(Math.cos(a) * 1.45, 1.25, Math.sin(a) * 1.45), 0xffc62e);
        b.octa(0.2, xf(Math.cos(a) * 1.5, 0.45, Math.sin(a) * 1.5), [0xe0483e, 0x4a9dff, 0x5fd35f][i % 3]);
      }
      break;
    case 2: // Tiny beanie
      b.dome(xf(0, 0.0, 0, 0, 0, 0, 1.1, 0.9, 1.1), 0x4a9dff, 10, 4, (_x, y) => (Math.floor(y * 4) % 2 ? 0x2f7fe0 : -1));
      b.cyl(1.15, 1.15, 0.3, 10, xf(0, 0.05, 0), 0xf2f4f8);
      b.ball(xf(0, 1.0, 0, 0, 0, 0, 0.32), 0xf2f4f8, 6, 4);
      break;
    case 3: // Top hat
      b.cyl(2.0, 2.0, 0.15, 14, xf(0, 0.05, 0), 0x2b2b33);
      b.cyl(1.2, 1.25, 2.2, 12, xf(0, 1.2, 0), 0x2b2b33);
      b.cyl(1.26, 1.28, 0.35, 12, xf(0, 0.4, 0), 0xb45cff);
      break;
    case 4: // Flower crown
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * PI * 2;
        const c = [0xff6fa8, 0xffd23a, 0xffffff][i % 3];
        b.ball(xf(Math.cos(a) * 1.7, 0.25, Math.sin(a) * 1.7, 0, 0, 0, 0.45, 0.25, 0.45), c, 6, 4);
        b.ball(xf(Math.cos(a) * 1.7, 0.42, Math.sin(a) * 1.7, 0, 0, 0, 0.16), 0xffa83a, 4, 3);
      }
      b.torus(1.7, 0.12, 3, 14, PI * 2, xf(0, 0.18, 0, PI / 2, 0, 0), 0x5fbf52);
      break;
    case 5: // Chef's hat
      b.cyl(1.1, 1.1, 0.9, 10, xf(0, 0.45, 0), 0xfbfbf8);
      b.ball(xf(0, 1.45, 0, 0, 0, 0, 1.55, 0.9, 1.55), 0xfbfbf8, 10, 6);
      break;
    case 6: // Cowboy hat
      b.ball(xf(0, 0.12, 0, 0, 0, 0, 2.6, 0.18, 2.0), 0xb0743f, 12, 6);
      b.cyl(1.0, 1.25, 1.3, 10, xf(0, 0.75, 0), 0xb0743f);
      b.cyl(1.27, 1.27, 0.25, 10, xf(0, 0.3, 0), 0x6e4628);
      break;
    default: // Propeller cap
      b.dome(xf(0, 0, 0, 0, 0, 0, 1.25, 0.9, 1.25), 0xe0483e, 10, 4, (x) => (x > 0 ? 0xffd23a : -1));
      b.box(1.6, 0.1, 0.9, xf(0, 0.05, 1.35), 0x4a9dff);
      b.cyl(0.08, 0.08, 0.5, 5, xf(0, 1.1, 0), 0x3a3a3a);
      for (const s of [-1, 1]) b.ball(xf(s * 0.8, 1.35, 0, 0, 0, 0, 0.8, 0.08, 0.22), 0x4a9dff, 6, 3);
  }
  return b.build();
}
