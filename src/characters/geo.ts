/**
 * Lane F. Build-time geometry helper for characters, pets and museum props: merges three.js
 * primitives into ONE vertex-coloured, non-indexed BufferGeometry (one draw call per part).
 * Build time only (allocates freely); never call from per-frame code.
 *
 * Colours are sRGB hex, converted to the linear working space by three's Color (same as Lane A's
 * props), so createLitMaterial() (vertexColors) shows them as authored.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  Euler,
  IcosahedronGeometry,
  Matrix3,
  Matrix4,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three';

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _n3 = new Matrix3();
const _c = new Color();
const _c2 = new Color();
const _v = new Vector3();
const _n = new Vector3();

/** Shared scratch transform: translate, rotate (XYZ Euler, radians), scale. Consume immediately. */
export function xf(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  _p.set(x, y, z);
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  return _m.compose(_p, _q, _s);
}

/**
 * Per-vertex colour override from the transformed position/normal: return an sRGB hex, or -1 to
 * keep the part colour. Used for bellies, stripes and soft gradients on big shapes.
 */
export type Paint = (px: number, py: number, pz: number, nx: number, ny: number, nz: number) => number;

export class GeoBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  get triangles(): number {
    return this.pos.length / 9;
  }

  /** Append `src` transformed by `m`, coloured `hex` (sRGB) times `shade`. Disposes `src`. */
  add(src: BufferGeometry, m: Matrix4, hex: number, paint?: Paint, shade = 1): this {
    const g = src.index ? src.toNonIndexed() : src;
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    _n3.getNormalMatrix(m);
    _c.setHex(hex);
    for (let i = 0; i < p.count; i++) {
      _v.fromBufferAttribute(p, i).applyMatrix4(m);
      _n.fromBufferAttribute(n, i).applyMatrix3(_n3).normalize();
      this.pos.push(_v.x, _v.y, _v.z);
      this.nor.push(_n.x, _n.y, _n.z);
      let c = _c;
      if (paint) {
        const h = paint(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z);
        if (h >= 0) c = _c2.setHex(h);
      }
      this.col.push(c.r * shade, c.g * shade, c.b * shade);
    }
    if (g !== src) g.dispose();
    src.dispose();
    return this;
  }

  // ---- primitive shortcuts (all centred on the transform origin) ----
  box(w: number, h: number, d: number, m: Matrix4, hex: number, paint?: Paint): this {
    return this.add(new BoxGeometry(w, h, d), m, hex, paint);
  }
  /** Ellipsoid: unit sphere scaled by the transform (use xf(..., sx, sy, sz)). */
  ball(m: Matrix4, hex: number, wSeg = 8, hSeg = 6, paint?: Paint): this {
    return this.add(new SphereGeometry(1, wSeg, hSeg), m, hex, paint);
  }
  /** Upper half of a unit sphere (helmets, domes, shells), scaled by the transform. */
  dome(m: Matrix4, hex: number, wSeg = 10, hSeg = 4, paint?: Paint): this {
    return this.add(new SphereGeometry(1, wSeg, hSeg, 0, Math.PI * 2, 0, Math.PI / 2), m, hex, paint);
  }
  /** Low-poly gem-like ball (icosahedron, detail 0 or 1). */
  ico(r: number, detail: number, m: Matrix4, hex: number, paint?: Paint): this {
    return this.add(new IcosahedronGeometry(r, detail), m, hex, paint);
  }
  cyl(rTop: number, rBot: number, h: number, seg: number, m: Matrix4, hex: number, paint?: Paint): this {
    return this.add(new CylinderGeometry(rTop, rBot, h, seg, 1), m, hex, paint);
  }
  cone(r: number, h: number, seg: number, m: Matrix4, hex: number): this {
    return this.add(new ConeGeometry(r, h, seg, 1), m, hex);
  }
  /** Torus arc in the XY plane (arc radians from +x, counter-clockwise). */
  torus(r: number, tube: number, radial: number, tubular: number, arc: number, m: Matrix4, hex: number): this {
    return this.add(new TorusGeometry(r, tube, radial, tubular, arc), m, hex);
  }
  octa(r: number, m: Matrix4, hex: number): this {
    return this.add(new OctahedronGeometry(r, 0), m, hex);
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Triangle count of a (possibly indexed) geometry. */
export function triangleCount(g: BufferGeometry): number {
  if (g.index) return g.index.count / 3;
  const p = g.getAttribute('position');
  return p ? p.count / 3 : 0;
}
