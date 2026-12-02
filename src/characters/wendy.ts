/**
 * Lane F. Wendy (SPEC §9 Worm Migration, §14): a giant, friendly low-poly worm with big eyes, rosy
 * cheeks and a daisy behind her ear, tunnelling left to right across the whole field. Segmented
 * body (one InstancedMesh) with a travelling sine-wave wiggle and squash-stretch. Position comes
 * from ctx.events.wendy() (row y = top of her 2-row tunnel, progress t, headX when provided).
 * She sits slightly in front of the cut plane so she reads across rival lanes too (their tunnels
 * are visual only). Exists only while she is passing and near the camera. Zero alloc per frame.
 * Roadmap Phase 3 (lane G, secondWendy twist): the same model also draws her twin, Wanda, from a
 * second source (src/events/wendy.ts WendyTwists.sisterView) when Wendy herself is not passing,
 * plus the twin's tunnel through the rival lanes (src/rivals/render.ts only knows Wendy's), kept
 * until the next twin pass or a new field.
 */
import { Color, InstancedMesh, Matrix4, Mesh, Quaternion, Vector3, type Material } from 'three';
import type { Ctx } from '../core/context';
import { DIG_MAX_X, DIG_MIN_X, FIELD_COLS } from '../core/field';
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

  /** The twin's last tunnel (rival lanes): top row, head x reached, -1 = none. */
  private twinY = -1;
  private twinHead = -6;
  private twinL: Mesh | null = null;
  private twinR: Mesh | null = null;

  constructor(
    private readonly ctx: Ctx,
    private readonly mat: Material | null,
    /** Roadmap Phase 3: a second pass to draw when Wendy is not passing (her twin), or null. */
    private readonly second: (() => { y: number; t: number; durationS: number; headX?: number } | null) | null = null,
  ) {
    ctx.bus.on('world:reset', () => {
      this.twinY = -1;
      if (this.twinL) this.twinL.visible = false;
      if (this.twinR) this.twinR.visible = false;
    });
  }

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

  /** The twin is passing at row y with her head at x: remember her tunnel (a new row = a new tunnel). */
  private trackTwin(y: number, head: number): void {
    if (y !== this.twinY) {
      this.twinY = y;
      this.twinHead = -6;
    }
    if (head > this.twinHead) this.twinHead = head;
  }

  /** The twin's tunnel through the rival lanes left and right of your diggable area. */
  private drawTwinTunnel(): void {
    if (this.twinY < 0 || !this.mat) {
      return;
    }
    if (!this.twinL) {
      const geo = new GeoBuilder().box(1, 1, 0.02, xf(0, 0, 0), TUNNEL_COLOR).build();
      this.twinL = new Mesh(geo, this.mat);
      this.twinR = new Mesh(geo, this.mat);
      this.twinL.name = 'wanda-tunnel';
      this.twinR.name = 'wanda-tunnel';
      this.ctx.render.scene.add(this.twinL, this.twinR);
    }
    const L = this.twinL;
    const R = this.twinR as Mesh;
    const rows = this.ctx.balance.events.wendyTunnelRows;
    const top = -this.twinY;
    const cy = top - rows * 0.5;
    let camY = cy;
    try {
      camY = this.ctx.render.camera.position.y;
    } catch {
      camY = cy;
    }
    const near = Math.abs(camY - cy) < 40;
    const head = this.twinHead;
    const l1 = Math.min(DIG_MIN_X, Math.max(0, head));
    L.visible = near && l1 > 0;
    if (L.visible) {
      L.position.set(l1 * 0.5, cy, TUNNEL_Z);
      L.scale.set(l1, rows, 1);
    }
    const r0 = DIG_MAX_X + 1;
    const r1 = Math.min(FIELD_COLS, head);
    R.visible = near && r1 > r0;
    if (R.visible) {
      R.position.set((r0 + r1) * 0.5, cy, TUNNEL_Z);
      R.scale.set(r1 - r0, rows, 1);
    }
  }

  update(dt: number): void {
    const ctx = this.ctx;
    let w: { y: number; t: number; durationS: number; headX?: number } | null = null;
    try {
      w = ctx.events.wendy();
    } catch {
      w = null;
    }
    if (!w && this.second) {
      w = this.second();
      if (w) this.trackTwin(w.y, typeof w.headX === 'number' && Number.isFinite(w.headX) ? w.headX : -6 + w.t * (FIELD_COLS + 12));
    }
    this.drawTwinTunnel();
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
/** Rival-lane tunnel boxes: src/rivals/render.ts's colour and depth, just behind its boxes. */
const TUNNEL_COLOR = 0x150f0b;
const TUNNEL_Z = 0.511;
