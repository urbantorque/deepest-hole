/**
 * Lane A render: Gerald's cavern shell (SPEC §12, ARCHITECTURE §2). Rows [cavernTop, +cavernRows)
 * are air across the whole field; the chunks draw no near back wall there, and this shell gives the
 * cavern depth instead: a far back wall at z = CAVERN_BACK_Z, a ceiling and floor running back to it,
 * stalactites, glowing crystals and magma cracks. Uses the terrain material (lit region + lamp).
 * Gerald (Lane F) sits inside, behind the cut plane (z between -0.5 and CAVERN_BACK_Z).
 */
import { ConeGeometry, IcosahedronGeometry, type BufferGeometry } from 'three';
import { hash01 } from '../core/rng';
import { GeoBuilder, xform } from './geo';

export const CAVERN_BACK_Z = -16;
const X0 = -12;
const X1 = 70;
/** A stalactite shortened to under this length (rows) is left out instead. */
const MIN_STALACTITE = 0.6;

/**
 * A body the stalactites and stalagmites keep clear of (Gerald, QA R2-30): a world-space ellipsoid
 * plus a clearance (rows) for his breathing, yawn and the camera's view of his head.
 */
export interface CavernKeepOut {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
  clearance: number;
}

/**
 * Highest world y of the keep-out ellipsoid over the square of half-size r around (x, z) (covers a
 * cone base of radius r), or -Infinity when the square misses its footprint. With `anyZ` the depth
 * is ignored: the highest point over that x at any z (a stalactite behind his head still looks,
 * in perspective, as if it touched it).
 */
export function keepOutTop(k: CavernKeepOut, x: number, z: number, r: number, anyZ = false): number {
  const dx = Math.max(0, Math.abs(x - k.cx) - r);
  const dz = anyZ ? 0 : Math.max(0, Math.abs(z - k.cz) - r);
  const q = 1 - (dx / k.rx) ** 2 - (dz / k.rz) ** 2;
  return q > 0 ? k.cy + k.ry * Math.sqrt(q) : -Infinity;
}

export function buildCavernGeometry(top: number, rows: number, keepOut?: CavernKeepOut | null): BufferGeometry {
  const b = new GeoBuilder();
  const yTop = -top;
  const yBot = -(top + rows);
  const zf = -0.5;
  const zb = CAVERN_BACK_Z;
  // Back wall: tiles with warm-to-cold gradient (Magma above, Void below).
  const step = 2;
  for (let x = X0; x < X1; x += step)
    for (let y = yBot; y < yTop; y += step) {
      const t = (y - yBot) / (yTop - yBot); // 0 bottom .. 1 top
      const n = hash01(11, x, y, 1);
      const warm = t > 0.6;
      const c = warm ? (n < 0.5 ? 0x3a2420 : 0x33201c) : n < 0.5 ? 0x1d1828 : 0x231c30;
      const y1 = Math.min(yTop, y + step);
      b.quad(x, y, zb, x + step, y, zb, x + step, y1, zb, x, y1, zb, c, c, c, c);
    }
  // Ceiling (faces down) and floor (faces up).
  for (let x = X0; x < X1; x += step) {
    const n = hash01(11, x, 0, 2);
    const cc = n < 0.5 ? 0x2c1c18 : 0x352220;
    b.quad(x, yTop, zb, x + step, yTop, zb, x + step, yTop, zf, x, yTop, zf, 0x140c0a, 0x140c0a, cc, cc);
    const fc = n < 0.5 ? 0x2a2233 : 0x30283a;
    b.quad(x, yBot, zf, x + step, yBot, zf, x + step, yBot, zb, x, yBot, zb, fc, fc, 0x120e18, 0x120e18);
  }
  // Magma cracks along the upper back wall (glowing).
  for (let i = 0; i < 26; i++) {
    const x = X0 + hash01(13, i, 0, 1) * (X1 - X0);
    const y = yTop - 0.6 - hash01(13, i, 0, 2) * 3.5;
    const w = 1.5 + hash01(13, i, 0, 3) * 3;
    const a = (hash01(13, i, 0, 4) - 0.5) * 0.8;
    const dx = Math.cos(a) * w;
    const dy = Math.sin(a) * w;
    const z = zb + 0.02;
    b.quad(x, y - 0.06, z, x + dx, y + dy - 0.06, z, x + dx, y + dy + 0.06, z, x, y + 0.06, z, 0xff7a1a, 0xff9a3a, 0xff9a3a, 0xff7a1a, 1);
  }
  // Starfield specks low on the back wall.
  for (let i = 0; i < 90; i++) {
    const x = X0 + hash01(17, i, 0, 1) * (X1 - X0);
    const y = yBot + 0.3 + hash01(17, i, 0, 2) * (rows * 0.55);
    const s = 0.05 + hash01(17, i, 0, 3) * 0.07;
    const z = zb + 0.02;
    b.quad(x, y - s, z, x + s, y, z, x, y + s, z, x - s, y, z, 0xffffff, 0xdfe6ff, 0xffffff, 0xdfe6ff, 1);
  }
  // Stalactites and stalagmites (kept away from the cut plane so they never poke through cells).
  // QA R2-30: none spears Gerald. Over his body (at any depth) a stalactite ends `clearance` above
  // his highest point there, or is left out when that leaves a stub; no stalagmite grows where he sits.
  for (let i = 0; i < 34; i++) {
    const x = X0 + hash01(19, i, 0, 1) * (X1 - X0);
    const z = -3 - hash01(19, i, 0, 2) * 11;
    let h = 1.2 + hash01(19, i, 0, 3) * 2.8;
    const r = 0.35 + hash01(19, i, 0, 4) * 0.6;
    const down = i % 3 !== 0;
    const below = keepOut ? keepOutTop(keepOut, x, z, r, down) : -Infinity;
    if (down) {
      if (keepOut && below > -Infinity) {
        h = Math.min(h, yTop - (below + keepOut.clearance));
        if (h < MIN_STALACTITE) continue;
      }
      b.add(new ConeGeometry(r, h, 5), xform(x, yTop - h / 2, z, Math.PI, 0, 0), 0x3a2622);
    } else {
      if (below > -Infinity) continue;
      b.add(new ConeGeometry(r, h * 0.7, 5), xform(x, yBot + (h * 0.7) / 2, z), 0x2c2436);
    }
  }
  // Glowing crystal clusters on the floor.
  const glowCols = [0x4ff0ff, 0xff5fd2, 0xb45cff, 0x7dff5a];
  for (let i = 0; i < 18; i++) {
    const x = X0 + hash01(23, i, 0, 1) * (X1 - X0);
    const z = -2.5 - hash01(23, i, 0, 2) * 12;
    const c = glowCols[i % 4];
    for (let k = 0; k < 3; k++) {
      const h = 0.5 + hash01(23, i, k, 3) * 0.8;
      b.add(new ConeGeometry(0.16, h, 5), xform(x + (k - 1) * 0.22, yBot + h / 2, z + (k - 1) * 0.1, 0, 0, (k - 1) * 0.35), c, 0.85);
    }
    b.add(new IcosahedronGeometry(0.18, 0), xform(x, yBot + 0.1, z), c, 0.6);
  }
  return b.build(true);
}
