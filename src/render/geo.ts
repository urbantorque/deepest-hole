/**
 * Lane A render: build-time helper that merges three.js primitives into ONE vertex-coloured
 * BufferGeometry (one draw call per prop group). Build time only: allocates freely, never per frame.
 */
import { BufferAttribute, BufferGeometry, Color, Euler, Matrix3, Matrix4, Quaternion, Vector3 } from 'three';

const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _p = new Vector3();
const _s = new Vector3();
const _n3 = new Matrix3();
const _c = new Color();
const _v = new Vector3();
const _n = new Vector3();

/** Shared scratch transform: translate (x,y,z), rotate XYZ (rx,ry,rz), scale (sx,sy,sz). Consume immediately. */
export function xform(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx): Matrix4 {
  _p.set(x, y, z);
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _s.set(sx, sy, sz);
  return _m.compose(_p, _q, _s);
}

/** Per-vertex brightness multiplier from world position and normal. */
export type Shade = (px: number, py: number, pz: number, nx: number, ny: number, nz: number) => number;

export class GeoBuilder {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly glw: number[] = [];

  get vertexCount(): number {
    return this.pos.length / 3;
  }

  /** Append `src` transformed by `m` with colour `hex` (sRGB). Consumes (disposes) `src`. */
  add(src: BufferGeometry, m: Matrix4, hex: number, glow = 0, shade?: Shade): this {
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
      const k = shade ? shade(_v.x, _v.y, _v.z, _n.x, _n.y, _n.z) : 1;
      this.col.push(_c.r * k, _c.g * k, _c.b * k);
      this.glw.push(glow);
    }
    if (g !== src) g.dispose();
    src.dispose();
    return this;
  }

  /** Append a raw quad (a, b, c, d counter-clockwise from the front) with per-corner sRGB colours. */
  quad(
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dx: number, dy: number, dz: number,
    ca: number, cb: number, cc: number, cd: number,
    glow = 0,
  ): this {
    // normal = (b - a) x (c - a)
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    _n.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx).normalize();
    const pts = [ax, ay, az, bx, by, bz, cx, cy, cz, ax, ay, az, cx, cy, cz, dx, dy, dz];
    const cols = [ca, cb, cc, ca, cc, cd];
    for (let i = 0; i < 6; i++) {
      this.pos.push(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]);
      this.nor.push(_n.x, _n.y, _n.z);
      _c.setHex(cols[i]);
      this.col.push(_c.r, _c.g, _c.b);
      this.glw.push(glow);
    }
    return this;
  }

  /** Merged geometry. `fx` adds the terrain-material attributes (aGlow, aPhase = -1). */
  build(fx = false): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('color', new BufferAttribute(new Float32Array(this.col), 3));
    if (fx) {
      g.setAttribute('aGlow', new BufferAttribute(new Float32Array(this.glw), 1));
      g.setAttribute('aPhase', new BufferAttribute(new Float32Array(this.glw.length).fill(-1), 1));
    }
    g.computeBoundingSphere();
    return g;
  }
}
