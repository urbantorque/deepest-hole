/**
 * Lane A render: pooled particles (SPEC §14 juice, §18: pooled, <= 200 alive, zero alloc per frame).
 * One InstancedMesh of small unlit cubes; simulation in flat typed arrays; matrices written directly.
 * Kinds: debris (block colour, gravity), sparkle (rare ore, twinkle), poof (gas blast), trail (worm
 * boost), dust (rumble), gold / crystal shards (events), flash (fault-line chain ripple), coin (pots).
 */
import { BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, MeshBasicMaterial } from 'three';
import type { ParticlesApi } from '../core/contracts';

export const P_DEBRIS = 0;
export const P_SPARKLE = 1;
export const P_POOF = 2;
export const P_TRAIL = 3;
export const P_DUST = 4;
export const P_GOLD = 5;
export const P_SHARD = 6;
export const P_FLASH = 7;
export const P_COIN = 8;
export const P_DRIFT = 9;

export type AmbientKind = 'gold' | 'crystal' | 'dust' | 'none';

const GRAVITY = [-22, 0.6, 0.3, 0, -1.6, -0.3, -5.5, 0, -18, 0];
const DRAG = [0.6, 1.8, 3.2, 2, 0.4, 0.5, 0.2, 0, 0.5, 0];
const _c = new Color();

/** Simple deterministic PRNG for particle spread (no Math.random dependence in tests). */
class Lcg {
  private s = 0x2545f491;
  next(): number {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
}

export interface ViewRect {
  cx: number;
  cy: number;
  halfW: number;
  halfH: number;
}

export class Particles implements ParticlesApi {
  readonly max: number;
  readonly ambientMax: number;
  readonly mesh: InstancedMesh;
  alive = 0;
  private readonly px: Float32Array;
  private readonly py: Float32Array;
  private readonly pz: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly vz: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly size: Float32Array;
  private readonly rot: Float32Array;
  private readonly spin: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly kind: Uint8Array;
  private ambientAlive = 0;
  private ambientKind: AmbientKind = 'none';
  private ambientAcc = 0;
  private readonly rnd = new Lcg();
  /** Visible region, set by the renderer each frame (ambient spawns fill it). */
  readonly view: ViewRect = { cx: 25.5, cy: -5, halfW: 11, halfH: 6.2 };

  constructor(max = 200) {
    this.max = max;
    this.ambientMax = Math.floor(max * 0.35);
    this.px = new Float32Array(max);
    this.py = new Float32Array(max);
    this.pz = new Float32Array(max);
    this.vx = new Float32Array(max);
    this.vy = new Float32Array(max);
    this.vz = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.size = new Float32Array(max);
    this.rot = new Float32Array(max);
    this.spin = new Float32Array(max);
    this.cr = new Float32Array(max);
    this.cg = new Float32Array(max);
    this.cb = new Float32Array(max);
    this.kind = new Uint8Array(max);
    const mat = new MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), mat, max);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.instanceColor.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = 3;
    this.mesh.name = 'particles';
  }

  private isAmbient(k: number): boolean {
    return k === P_GOLD || k === P_SHARD || k === P_DUST;
  }

  /** Spawn one particle; returns false when the pool is full. */
  spawn(kind: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, hex: number): boolean {
    const amb = this.isAmbient(kind);
    if (this.alive >= this.max) return false;
    if (amb && this.ambientAlive >= this.ambientMax) return false;
    const i = this.alive++;
    if (amb) this.ambientAlive++;
    this.kind[i] = kind;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.size[i] = size;
    this.rot[i] = this.rnd.next() * 6.283;
    this.spin[i] = (this.rnd.next() - 0.5) * 14;
    _c.setHex(hex);
    this.cr[i] = _c.r;
    this.cg[i] = _c.g;
    this.cb[i] = _c.b;
    return true;
  }

  // ---- ParticlesApi -------------------------------------------------------------------------

  burst(wx: number, wy: number, color: number, count: number, speed = 1): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = r.next() * 6.283;
      const s = (1.8 + r.next() * 3.2) * speed;
      if (!this.spawn(P_DEBRIS, wx + (r.next() - 0.5) * 0.6, wy + (r.next() - 0.5) * 0.6, 0.55, Math.cos(a) * s, Math.abs(Math.sin(a)) * s + 1.5, (r.next() - 0.2) * 2, 0.45 + r.next() * 0.35, 0.07 + r.next() * 0.08, color)) return;
    }
  }

  sparkle(wx: number, wy: number, color: number, count = 6): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = r.next() * 6.283;
      const s = 0.6 + r.next() * 1.6;
      if (!this.spawn(P_SPARKLE, wx + (r.next() - 0.5) * 0.5, wy + (r.next() - 0.5) * 0.5, 0.62, Math.cos(a) * s, Math.sin(a) * s + 0.4, 0, 0.5 + r.next() * 0.4, 0.06 + r.next() * 0.05, color)) return;
    }
  }

  ambient(kind: AmbientKind): void {
    this.ambientKind = kind;
  }

  get ambientMode(): AmbientKind {
    return this.ambientKind;
  }

  poof(wx: number, wy: number): void {
    const r = this.rnd;
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * 6.283 + r.next() * 0.3;
      const s = 2.2 + r.next() * 1.8;
      if (!this.spawn(P_POOF, wx, wy, 0.6, Math.cos(a) * s, Math.sin(a) * s, 0.5, 0.55 + r.next() * 0.3, 0.22 + r.next() * 0.16, k % 3 === 0 ? 0xb8f27a : 0xf2f2ea)) return;
    }
  }

  trail(wx: number, wy: number, color: number): void {
    const r = this.rnd;
    this.spawn(P_TRAIL, wx + (r.next() - 0.5) * 0.35, wy + (r.next() - 0.5) * 0.5, 0.6, 0, 0.2, 0, 0.5, 0.09 + r.next() * 0.05, color);
  }

  /** Bright expanding flash (fault-line chain ripple). */
  flash(wx: number, wy: number, color: number): void {
    this.spawn(P_FLASH, wx, wy, 0.58, 0, 0, 0, 0.22, 0.9, color);
  }

  /** Ore floating from a block to the miner (Void drift, Magnet pets): arrives in ~0.55 s. */
  drift(wx: number, wy: number, tx: number, ty: number, color: number, count = 3): void {
    const r = this.rnd;
    const life = 0.55;
    for (let k = 0; k < count; k++) {
      const ox = (r.next() - 0.5) * 0.4;
      const oy = (r.next() - 0.5) * 0.4;
      if (!this.spawn(P_DRIFT, wx + ox, wy + oy, 0.62, (tx - wx - ox) / life, (ty - wy - oy) / life, 0, life, 0.08 + r.next() * 0.04, color)) return;
    }
  }

  /** Coin shower (pot burst). */
  coins(wx: number, wy: number, count: number): void {
    const r = this.rnd;
    for (let k = 0; k < count; k++) {
      const a = Math.PI * (0.15 + 0.7 * r.next());
      const s = 3 + r.next() * 3;
      if (!this.spawn(P_COIN, wx, wy, 0.62, Math.cos(a) * s, Math.sin(a) * s + 1, 0.3, 0.7 + r.next() * 0.3, 0.12, k % 4 === 0 ? 0xfff0a0 : 0xffc83a)) return;
    }
  }

  clear(): void {
    this.alive = 0;
    this.ambientAlive = 0;
    this.mesh.count = 0;
    this.mesh.visible = false;
  }

  /** Per frame: ambient emitters, integrate, compact, write instance buffers. Zero alloc. */
  update(dt: number): void {
    this.emitAmbient(dt);
    let n = this.alive;
    for (let i = 0; i < n; ) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        if (this.isAmbient(this.kind[i])) this.ambientAlive--;
        n--;
        this.moveTo(n, i);
        continue;
      }
      const k = this.kind[i];
      const drag = Math.max(0, 1 - DRAG[k] * dt);
      this.vx[i] *= drag;
      this.vy[i] = this.vy[i] * drag + GRAVITY[k] * dt;
      this.vz[i] *= drag;
      if (k === P_GOLD) this.vx[i] += Math.sin(this.life[i] * 3 + i) * 0.6 * dt;
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      this.rot[i] += this.spin[i] * dt;
      i++;
    }
    this.alive = n;
    const m = this.mesh.instanceMatrix.array as Float32Array;
    const col = (this.mesh.instanceColor as InstancedBufferAttribute).array as Float32Array;
    for (let i = 0; i < n; i++) {
      const k = this.kind[i];
      const t = this.life[i] / this.maxLife[i]; // 1 -> 0
      let s = this.size[i];
      if (k === P_POOF) s *= 0.6 + (1 - t) * 1.2;
      else if (k === P_FLASH) s *= 0.3 + (1 - t) * 1.1;
      else if (k === P_SPARKLE || k === P_GOLD || k === P_DRIFT) s *= 0.4 + 0.6 * Math.abs(Math.sin(t * 9 + i));
      else s *= Math.min(1, t * 2.5);
      const c = Math.cos(this.rot[i]) * s;
      const sn = Math.sin(this.rot[i]) * s;
      const o = i * 16;
      m[o] = c;
      m[o + 1] = sn;
      m[o + 2] = 0;
      m[o + 3] = 0;
      m[o + 4] = -sn;
      m[o + 5] = c;
      m[o + 6] = 0;
      m[o + 7] = 0;
      m[o + 8] = 0;
      m[o + 9] = 0;
      m[o + 10] = k === P_FLASH ? 0.02 : s;
      m[o + 11] = 0;
      m[o + 12] = this.px[i];
      m[o + 13] = this.py[i];
      m[o + 14] = this.pz[i];
      m[o + 15] = 1;
      const fade = k === P_FLASH ? t : 1;
      col[i * 3] = this.cr[i] * fade;
      col[i * 3 + 1] = this.cg[i] * fade;
      col[i * 3 + 2] = this.cb[i] * fade;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      (this.mesh.instanceColor as InstancedBufferAttribute).needsUpdate = true;
    }
  }

  private moveTo(from: number, to: number): void {
    if (from === to) return;
    this.kind[to] = this.kind[from];
    this.px[to] = this.px[from];
    this.py[to] = this.py[from];
    this.pz[to] = this.pz[from];
    this.vx[to] = this.vx[from];
    this.vy[to] = this.vy[from];
    this.vz[to] = this.vz[from];
    this.life[to] = this.life[from];
    this.maxLife[to] = this.maxLife[from];
    this.size[to] = this.size[from];
    this.rot[to] = this.rot[from];
    this.spin[to] = this.spin[from];
    this.cr[to] = this.cr[from];
    this.cg[to] = this.cg[from];
    this.cb[to] = this.cb[from];
  }

  private emitAmbient(dt: number): void {
    const kind = this.ambientKind;
    if (kind === 'none') {
      this.ambientAcc = 0;
      return;
    }
    const rate = kind === 'dust' ? 40 : kind === 'gold' ? 14 : 10; // per second
    this.ambientAcc += rate * dt;
    const v = this.view;
    const r = this.rnd;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      const x = v.cx + (r.next() * 2 - 1) * v.halfW;
      if (kind === 'dust') {
        if (!this.spawn(P_DUST, x, v.cy + v.halfH * (0.2 + r.next() * 0.9), 0.62, (r.next() - 0.5) * 0.3, -0.5 - r.next(), 0, 2.2, 0.035 + r.next() * 0.04, 0xcbb89a)) break;
      } else if (kind === 'gold') {
        const y = v.cy + (r.next() * 2 - 1) * v.halfH;
        if (!this.spawn(P_GOLD, x, y, 0.65 + r.next() * 0.5, (r.next() - 0.5) * 0.6, 0.3 + r.next() * 0.5, 0, 2.4, 0.06 + r.next() * 0.05, r.next() < 0.3 ? 0xfff3b0 : 0xffc83a)) break;
      } else {
        const c = r.next();
        const hex = c < 0.25 ? 0x4ff0ff : c < 0.5 ? 0xff5fd2 : c < 0.75 ? 0xffe14f : 0x7dff5a;
        if (!this.spawn(P_SHARD, x, v.cy + v.halfH * (0.6 + r.next() * 0.5), 0.6 + r.next() * 0.4, (r.next() - 0.5) * 0.4, -2 - r.next() * 2, 0, 2.6, 0.06 + r.next() * 0.05, hex)) break;
      }
    }
  }
}
