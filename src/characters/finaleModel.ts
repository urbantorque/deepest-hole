/**
 * Roadmap Phase 3 (lane G). The finale's props: the snack in flight and the ore gems of the rain,
 * one InstancedMesh (one draw call) of small faceted gems in the characters' glow material. Slot 0
 * is the snack (a flat biscuit-coloured gem), slots 1.. are the rain's gems in rarity colours.
 * Built on the first finale (a few hundred triangles), hidden otherwise. Zero allocation per frame.
 */
import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material } from 'three';
import type { Ctx } from '../core/context';
import { RARITY_COLORS } from '../core/ids';
import type { GeraldFinale } from './finale';
import type { Gerald } from './gerald';
import { GeoBuilder, xf } from './geo';

const SNACK_COLOR = 0xd9924e;
const AXIS_Y = new Vector3(0, 1, 0);

export function buildGemGeometry(): BufferGeometry {
  // White, so the instance colour is the gem's colour.
  return new GeoBuilder().octa(0.3, xf(0, 0, 0, 0, 0, 0, 1, 1.25, 1), 0xffffff).build();
}

export class FinaleProps {
  private mesh: InstancedMesh | null = null;
  private t = 0;
  private readonly m = new Matrix4();
  private readonly pos = new Vector3();
  private readonly q = new Quaternion();
  private readonly scl = new Vector3();

  constructor(
    private readonly ctx: Ctx,
    private readonly mat: Material | null,
    private readonly finale: GeraldFinale,
    private readonly gerald: Gerald,
  ) {}

  private build(): void {
    if (this.mesh || !this.mat) return;
    const n = 1 + this.finale.gems.length;
    const mesh = new InstancedMesh(buildGemGeometry(), this.mat, n);
    mesh.name = 'finale-props';
    mesh.frustumCulled = false;
    const c = new Color();
    c.setHex(SNACK_COLOR);
    mesh.setColorAt(0, c);
    for (let i = 0; i < this.finale.gems.length; i++) {
      c.setHex(RARITY_COLORS[this.finale.gems[i].rarity] ?? RARITY_COLORS[2]);
      mesh.setColorAt(i + 1, c);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = false;
    this.ctx.render.scene.add(mesh);
    this.mesh = mesh;
  }

  get visible(): boolean {
    return !!this.mesh && this.mesh.visible;
  }

  private hide(i: number): void {
    this.scl.set(0, 0, 0);
    this.pos.set(0, 0, 0);
    this.m.compose(this.pos, this.q.identity(), this.scl);
    (this.mesh as InstancedMesh).setMatrixAt(i, this.m);
  }

  update(dt: number): void {
    const f = this.finale;
    const show = f.running && (f.toss >= 0 || f.beat === 'rain');
    if (!show) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    this.build();
    const mesh = this.mesh;
    if (!mesh) return;
    mesh.visible = true;
    this.t += dt;
    // The snack: an arc from the miner's hands to Gerald's mouth.
    if (f.toss >= 0) {
      const g = this.gerald;
      const u = f.toss > 1 ? 1 : f.toss;
      const x0 = f.minerX;
      const y0 = f.floorY() + 1.1;
      const x1 = g.mouthX();
      const y1 = g.mouthY();
      const z1 = g.mouthZ();
      this.pos.set(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(u * Math.PI) * 2.2, 0.3 + (z1 - 0.3) * u);
      this.q.setFromAxisAngle(AXIS_Y, this.t * 9);
      this.scl.set(1.1, 0.5, 1.1);
      this.m.compose(this.pos, this.q, this.scl);
      mesh.setMatrixAt(0, this.m);
    } else this.hide(0);
    const rain = f.beat === 'rain';
    for (let i = 0; i < f.gems.length; i++) {
      const gm = f.gems[i];
      if (!rain || gm.state !== 1) {
        this.hide(i + 1);
        continue;
      }
      this.pos.set(gm.x, gm.y, 0.15);
      this.q.setFromAxisAngle(AXIS_Y, this.t * 3 + i);
      this.scl.set(1, 1, 1);
      this.m.compose(this.pos, this.q, this.scl);
      mesh.setMatrixAt(i + 1, this.m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}
