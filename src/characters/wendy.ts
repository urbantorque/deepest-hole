/**
 * Lane F. Wendy (SPEC §9 Worm Migration, §14): a giant, friendly low-poly worm with big eyes, rosy
 * cheeks and a daisy behind her ear, tunnelling left to right across the whole field. Segmented
 * body (one InstancedMesh) with a travelling sine-wave wiggle and squash-stretch. Position comes
 * from ctx.events.wendy() (row y = top of her 2-row tunnel, progress t, headX when provided).
 * She sits slightly in front of the cut plane so she reads across rival lanes too (their tunnels
 * are visual only). Exists only while she is passing and near the camera. Zero alloc per frame.
 */
import { Color, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material } from 'three';
import type { Ctx } from '../core/context';
import { FIELD_COLS } from '../core/field';
import { GeoBuilder, xf } from './geo';

const PI = Math.PI;
export const WENDY_SEGMENTS = 16;
const SPACING = 0.82;
const Z = 0.1;
const SKIN = 0xff93bd;
const SKIN_B = 0xf27aa8;
const BAND = 0xffc4d8;

export function buildWendyHead(): import('three').BufferGeometry {
  const b = new GeoBuilder();
  b.ball(xf(0, 0, 0, 0, 0, 0, 1.0, 0.95, 0.95), SKIN, 14, 10);
  b.ball(xf(0.78, -0.08, 0, 0, 0, 0, 0.32, 0.4, 0.5), SKIN_B, 8, 6);
  // Eyes facing the camera, a little toward her travel direction.
  for (const s of [-1, 1]) {
    const ex = 0.32 + s * 0.24;
    b.ball(xf(ex, 0.3, 0.72, 0, 0, 0, 0.22, 0.27, 0.14), 0xffffff, 8, 6);
    b.ball(xf(ex + 0.04, 0.27, 0.83, 0, 0, 0, 0.12, 0.15, 0.06), 0x2b2540, 8, 5);
    b.ball(xf(ex + 0.08, 0.34, 0.87, 0, 0, 0, 0.04), 0xffffff, 4, 3);
    // Lashes.
    b.box(0.08, 0.025, 0.02, xf(ex + s * 0.12, 0.55, 0.78, 0, 0, s * 0.6), 0x2b2540);
  }
  // Cheeks and a wide smile.
  for (const s of [-1, 1]) b.ball(xf(0.32 + s * 0.52, 0.0, 0.78, 0, s * 0.3, 0, 0.16, 0.1, 0.06), 0xff5f8f, 6, 4);
  b.torus(0.22, 0.04, 3, 8, PI * 0.9, xf(0.36, 0.0, 0.86, -0.2, 0, PI + PI * 0.05), 0x7a2a46);
  // Daisy behind her ear.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    b.ball(xf(-0.25 + Math.cos(a) * 0.17, 0.92 + Math.sin(a) * 0.17, 0.3, 0, 0, a, 0.14, 0.07, 0.05), 0xffffff, 5, 3);
  }
  b.ball(xf(-0.25, 0.92, 0.34, 0, 0, 0, 0.09), 0xffd23a, 5, 4);
  return b.build();
}

export function buildWendySegment(): import('three').BufferGeometry {
  const b = new GeoBuilder();
  b.ball(xf(0, 0, 0, 0, 0, 0, 0.5, 0.92, 0.92), 0xffffff, 10, 7);
  // A soft ridge ring around each segment.
  b.torus(0.9, 0.06, 3, 12, PI * 2, xf(0, 0, 0, 0, PI / 2, 0), 0xe8e8e8);
  return b.build();
}

export class Wendy {
  private head: Mesh | null = null;
  private body: InstancedMesh | null = null;
  private headGeo: import('three').BufferGeometry | null = null;
  private segGeo: import('three').BufferGeometry | null = null;
  private phase = 0;
  private dirtT = 0;
  private readonly m = new Matrix4();
  private readonly pos = new Vector3();
  private readonly quat = new Quaternion();
  private readonly scl = new Vector3();

  constructor(
    private readonly ctx: Ctx,
    private readonly mat: Material | null,
  ) {}

  /** Build her geometry ahead of her first pass (idle time, QA R1-11). */
  prepare(): void {
    if (!this.headGeo) this.headGeo = buildWendyHead();
    if (!this.segGeo) this.segGeo = buildWendySegment();
  }

  get prepared(): boolean {
    return this.headGeo !== null && this.segGeo !== null;
  }

  private build(): void {
    if (this.head || !this.mat) return;
    this.prepare();
    this.head = new Mesh(this.headGeo as import('three').BufferGeometry, this.mat);
    this.head.name = 'wendy-head';
    this.body = new InstancedMesh(this.segGeo as import('three').BufferGeometry, this.mat, WENDY_SEGMENTS);
    this.body.name = 'wendy-body';
    this.body.frustumCulled = false;
    const c = new Color();
    for (let i = 0; i < WENDY_SEGMENTS; i++) {
      c.setHex(i === 2 || i === 3 ? BAND : i % 2 ? SKIN_B : SKIN);
      this.body.setColorAt(i, c);
    }
    if (this.body.instanceColor) this.body.instanceColor.needsUpdate = true;
    this.ctx.render.scene.add(this.head, this.body);
  }

  get visible(): boolean {
    return !!this.head && this.head.visible;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    let w: { y: number; t: number; durationS: number; headX?: number } | null = null;
    try {
      w = ctx.events.wendy();
    } catch {
      w = null;
    }
    let show = false;
    let wy = 0;
    if (w) {
      wy = -(w.y + ctx.balance.events.wendyTunnelRows * 0.5);
      let camY = wy;
      try {
        camY = ctx.render.camera.position.y;
      } catch {
        camY = wy;
      }
      show = Math.abs(camY - wy) < 30;
    }
    if (show) this.build();
    if (!this.head || !this.body) return;
    this.head.visible = show;
    this.body.visible = show;
    if (!show || !w) return;
    const headX = typeof w.headX === 'number' && Number.isFinite(w.headX) ? w.headX : -6 + w.t * (FIELD_COLS + 12);
    this.phase += dt * 7;
    const ph = this.phase;
    this.head.position.set(headX, wy + Math.sin(ph + 0.75) * 0.16, Z);
    this.head.rotation.set(0, 0, Math.sin(ph) * 0.08);
    const q = this.quat;
    for (let i = 0; i < WENDY_SEGMENTS; i++) {
      const a = ph - (i + 1) * 0.75;
      const taper = 1 - (i / WENDY_SEGMENTS) * 0.42;
      const pulse = 1 + 0.07 * Math.sin(a + 1.4);
      this.pos.set(headX - 0.95 - i * SPACING, wy + Math.sin(a) * 0.22 * taper, Z);
      q.setFromAxisAngle(AXIS_Z, Math.cos(a) * 0.18);
      this.scl.set(pulse, taper / pulse, taper / pulse);
      this.m.compose(this.pos, q, this.scl);
      this.body.setMatrixAt(i, this.m);
    }
    this.body.instanceMatrix.needsUpdate = true;
    // Dirt flying off her nose while she tunnels.
    this.dirtT -= dt;
    if (this.dirtT <= 0 && headX > -1 && headX < FIELD_COLS + 1) {
      this.dirtT = 0.14;
      try {
        ctx.render.particles.burst(headX + 1.0, wy, 0x8a6a48, 2, 1.2);
      } catch {
        /* optional */
      }
    }
  }
}

const AXIS_Z = new Vector3(0, 0, 1);
