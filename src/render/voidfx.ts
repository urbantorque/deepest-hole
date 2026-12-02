/**
 * Lane V render (Roadmap Phase 3): the moving parts of the Void art pass and the effects for lane
 * P's new cells. Nothing here adds a draw call or allocates per frame: debris and the beacon are
 * written into the particle meshes' reserved extras capacity (particles.ts), and the one-shot
 * effects spawn into the existing particle pool.
 *  - VoidDebris: rock bits (lit chunks) and pale motes (additive dots) drifting slowly in front of
 *    the cut plane below Gerald's cavern, in a box that follows the camera; items wrap around the
 *    box, so the field never ends and the count never changes. Fades in and out; off with
 *    prefers-reduced-motion; voidArt.debris.lowDprShare of it once the renderer dropped to DPR 1.
 *  - LodeBeacon: a pulsing Mythic halo and a slowly turning star glint on the Mother Lode geode,
 *    pulsing faster as the nemesis closes in. While the geode is off screen (it spawns 8 to 20 m
 *    below the miner) the glint waits at the edge of the HUD-safe band, in the geode's direction.
 *  - CellFx: temple:chime (a ring and flash in the note colour; a dull grey fizzle for a wrong
 *    note), temple:solved (rings in all four note colours), lode:spawned (a pink ring and flash,
 *    then the beacon), lode:ended (a burst and coins if the player won; a crumble if not).
 */
import type { CameraRig } from './camera';
import { CHIME_COLORS, LODE_GLOW, VOID_DEBRIS_ROCK, VOID_SPECKS, hexToLinear } from './palette';
import { SHAPE_DOT, SHAPE_STAR, type ParticleExtras, type Particles, type ViewRect } from './particles';
import { pulse01, wrapInto } from './voidlook';

const TAU = Math.PI * 2;
/** Debris box margin beyond the visible rect (cells), so items wrap off screen. */
export const DEBRIS_MARGIN = 1.5;
/** Debris depth range in front of the cut plane (z 0.5): rocks and motes. */
const ROCK_Z0 = 0.75;
const ROCK_Z1 = 2.2;
const MOTE_Z0 = 0.6;
const MOTE_Z1 = 3;
/** Quads the beacon draws per frame (halo + star): the capacity the renderer reserves for it. */
export const BEACON_QUADS = 2;
/** The beacon waits inside this share of the half-height/width (HUD-safe band) when the geode is off screen. */
export const BEACON_EDGE_Y = 0.62;
export const BEACON_EDGE_X = 0.85;
const FIZZLE = 0x7d7890;
const CRUMBLE = 0x5a3a60;

/** Deterministic PRNG (no Math.random: tests and replays see the same field). */
class Lcg {
  private s = 0x7a3c19e5;
  next(): number {
    this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0;
    return this.s / 4294967296;
  }
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** Floating Void debris (see the file header). Items 0..rocks-1 are rocks, the rest motes. */
export class VoidDebris implements ParticleExtras {
  readonly rocks: number;
  readonly motes: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly z: Float32Array;
  private readonly vx: Float32Array;
  private readonly vy: Float32Array;
  private readonly size: Float32Array;
  private readonly rot: Float32Array;
  private readonly rot2: Float32Array;
  private readonly spin: Float32Array;
  private readonly spin2: Float32Array;
  private readonly seed: Float32Array;
  private readonly cr: Float32Array;
  private readonly cg: Float32Array;
  private readonly cb: Float32Array;
  private readonly rnd = new Lcg();
  /** 0..1 fade (0 = nothing drawn). */
  level = 0;
  /** false with prefers-reduced-motion: no debris at all. */
  enabled = true;
  /** Share of the items drawn: 1, or voidArt.debris.lowDprShare once the DPR dropped. */
  share = 1;
  private seeded = false;
  private t = 0;
  private lampX = 0;
  private lampY = 0;
  private lampR = 3;
  /** The box the field wraps in (world units, set by update()). */
  readonly box = { x0: 0, y0: 0, w: 1, h: 1 };

  constructor(rocks: number, motes: number, private readonly fadeS = 1.2) {
    this.rocks = Math.max(0, rocks | 0);
    this.motes = Math.max(0, motes | 0);
    const n = this.rocks + this.motes;
    this.x = new Float32Array(n);
    this.y = new Float32Array(n);
    this.z = new Float32Array(n);
    this.vx = new Float32Array(n);
    this.vy = new Float32Array(n);
    this.size = new Float32Array(n);
    this.rot = new Float32Array(n);
    this.rot2 = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.spin2 = new Float32Array(n);
    this.seed = new Float32Array(n);
    this.cr = new Float32Array(n);
    this.cg = new Float32Array(n);
    this.cb = new Float32Array(n);
    const r = this.rnd;
    const rock = new Float32Array(3);
    hexToLinear(VOID_DEBRIS_ROCK, rock, 0);
    const mote = new Float32Array(VOID_SPECKS.length * 3);
    for (let k = 0; k < VOID_SPECKS.length; k++) hexToLinear(VOID_SPECKS[k], mote, k * 3);
    for (let i = 0; i < n; i++) {
      const isRock = i < this.rocks;
      this.z[i] = isRock ? ROCK_Z0 + (ROCK_Z1 - ROCK_Z0) * r.next() : MOTE_Z0 + (MOTE_Z1 - MOTE_Z0) * r.next();
      // Slow drift, a touch upward on average (low gravity): cells per second.
      this.vx[i] = (r.next() - 0.5) * (isRock ? 0.22 : 0.3);
      this.vy[i] = (r.next() - 0.35) * (isRock ? 0.16 : 0.24);
      this.size[i] = isRock ? 0.06 + r.next() * 0.1 : 0.03 + r.next() * 0.035;
      this.rot[i] = r.next() * TAU;
      this.rot2[i] = r.next() * TAU;
      this.spin[i] = (r.next() - 0.5) * 0.9;
      this.spin2[i] = (r.next() - 0.5) * 0.7;
      this.seed[i] = r.next() * TAU;
      if (isRock) {
        const lum = 0.75 + r.next() * 0.5;
        this.cr[i] = rock[0] * lum;
        this.cg[i] = rock[1] * lum;
        this.cb[i] = rock[2] * (lum + 0.1);
      } else {
        const c = ((r.next() * VOID_SPECKS.length) | 0) * 3;
        this.cr[i] = mote[c];
        this.cg[i] = mote[c + 1];
        this.cb[i] = mote[c + 2];
      }
    }
  }

  /** Items drawn this frame (0 while faded out). */
  get drawn(): number {
    if (this.level <= 0.001) return 0;
    return Math.round(this.rocks * this.share) + Math.round(this.motes * this.share);
  }

  /**
   * Per frame: fade toward `want` (in the Void, not the hero shot), drift, wrap into the box around
   * the view, and remember the lamp (motes and rocks catch it). Zero alloc.
   */
  update(dt: number, view: ViewRect, lampX: number, lampY: number, lampR: number, want: boolean): void {
    const target = want && this.enabled ? 1 : 0;
    const step = dt / Math.max(0.05, this.fadeS);
    this.level = target > this.level ? Math.min(target, this.level + step) : Math.max(target, this.level - step);
    if (this.level <= 0) {
      this.seeded = false;
      return;
    }
    const b = this.box;
    const hw = view.halfW + DEBRIS_MARGIN;
    const hh = view.halfH + DEBRIS_MARGIN;
    b.x0 = view.cx - hw;
    b.y0 = view.cy - hh;
    b.w = hw * 2;
    b.h = hh * 2;
    this.lampX = lampX;
    this.lampY = lampY;
    this.lampR = lampR;
    const n = this.rocks + this.motes;
    if (!this.seeded) {
      // Fresh entry into the Void: scatter over the whole box (not a band that drifts in).
      this.seeded = true;
      const r = this.rnd;
      for (let i = 0; i < n; i++) {
        this.x[i] = b.x0 + r.next() * b.w;
        this.y[i] = b.y0 + r.next() * b.h;
      }
    }
    this.t += dt;
    const t = this.t;
    for (let i = 0; i < n; i++) {
      const s = this.seed[i];
      this.x[i] = wrapInto(this.x[i] + (this.vx[i] + Math.sin(t * 0.7 + s) * 0.05) * dt, b.x0, b.w);
      this.y[i] = wrapInto(this.y[i] + (this.vy[i] + Math.cos(t * 0.5 + s * 1.3) * 0.04) * dt, b.y0, b.h);
      this.rot[i] += this.spin[i] * dt;
      this.rot2[i] += this.spin2[i] * dt;
    }
  }

  /** How much the lamp lights a point (0..1): dim far from the miner, like everything else down here. */
  private lit(x: number, y: number): number {
    const d = Math.hypot(x - this.lampX, y - this.lampY);
    return 1 - smooth(this.lampR - 1, this.lampR + 3, d);
  }

  writeExtras(p: Particles): void {
    if (this.level <= 0.001) return;
    const lv = this.level;
    const nr = Math.round(this.rocks * this.share);
    const nm = Math.round(this.motes * this.share);
    for (let i = 0; i < nr; i++) {
      const a = lv * (0.5 + 0.4 * this.lit(this.x[i], this.y[i]));
      if (!p.addChunk(this.x[i], this.y[i], this.z[i], this.rot[i], this.rot2[i], 1, 0.75, this.size[i], this.cr[i], this.cg[i], this.cb[i], a, 0)) break;
    }
    const t = this.t;
    for (let j = 0; j < nm; j++) {
      const i = this.rocks + j;
      const tw = 0.5 + 0.5 * Math.sin(t * (0.9 + (this.seed[i] % 1.3)) + this.seed[i] * 3);
      const a = lv * (0.18 + 0.22 * tw) * (0.45 + 0.55 * this.lit(this.x[i], this.y[i]));
      const s = this.size[i];
      if (!p.addQuad(this.x[i], this.y[i], this.z[i], 1, 0, s, s, this.cr[i], this.cg[i], this.cb[i], a, 1, SHAPE_DOT)) break;
    }
  }
}

/** The Mother Lode beacon (see the file header). */
export class LodeBeacon implements ParticleExtras {
  active = false;
  /** Geode cell. */
  x = 0;
  y = 0;
  /** Fade 0..1. */
  vis = 0;
  /** prefers-reduced-motion: a steady glow, no pulse or spin. */
  calm = false;
  /** Hero shot (capture mode): drawn nowhere, whatever the race does. */
  hidden = false;
  /** Where the glint is drawn this frame (world) and whether it waits at the screen edge. */
  readonly at = { x: 0, y: 0, edge: false };
  private endsAt = 0;
  private startedAt = 0;
  private phase = 0;
  private spin = 0;
  private sparkAcc = 0;
  private readonly col = new Float32Array(3);

  constructor(
    private readonly pulseS = 1.1,
    private readonly urgentPulseS = 0.45,
    private readonly sparkleS = 0.7,
  ) {
    hexToLinear(LODE_GLOW, this.col, 0);
  }

  /** endsAt / nowMs: wall ms (lode:spawned.endsAt, clock.now()); endsAt <= nowMs = unknown. */
  start(x: number, y: number, endsAt: number, nowMs: number): void {
    this.active = true;
    this.x = x;
    this.y = y;
    this.endsAt = endsAt;
    this.startedAt = nowMs;
    this.sparkAcc = 0;
  }

  stop(): void {
    this.active = false;
  }

  /** 0 at spawn, 1 when the nemesis arrives (0 when the end time is unknown). */
  urgency(nowMs: number): number {
    const total = this.endsAt - this.startedAt;
    if (!(total > 0)) return 0;
    const u = 1 - (this.endsAt - nowMs) / total;
    return u < 0 ? 0 : u > 1 ? 1 : u;
  }

  /** Current pulse period (s): faster as the race runs out. */
  period(nowMs: number): number {
    return this.pulseS + (this.urgentPulseS - this.pulseS) * this.urgency(nowMs);
  }

  /** Per frame: fade, pulse, edge clamp, an occasional sparkle on the geode. Zero alloc. */
  update(dt: number, nowMs: number, view: ViewRect, particles: Particles | null): void {
    if (this.hidden) {
      this.vis = 0;
      return;
    }
    this.vis = this.active ? Math.min(1, this.vis + dt * 3) : Math.max(0, this.vis - dt * 4);
    if (this.vis <= 0) return;
    this.phase += dt / Math.max(0.1, this.period(nowMs));
    if (!this.calm) this.spin += dt * 0.6;
    const wx = this.x + 0.5;
    const wy = -(this.y + 0.5);
    const top = view.cy + view.halfH * BEACON_EDGE_Y;
    const bottom = view.cy - view.halfH * BEACON_EDGE_Y;
    const left = view.cx - view.halfW * BEACON_EDGE_X;
    const right = view.cx + view.halfW * BEACON_EDGE_X;
    const at = this.at;
    at.edge = wy < bottom || wy > top || wx < left || wx > right;
    at.x = wx < left ? left : wx > right ? right : wx;
    at.y = wy < bottom ? bottom : wy > top ? top : wy;
    if (this.active && !at.edge && particles) {
      this.sparkAcc += dt;
      if (this.sparkAcc >= this.sparkleS) {
        this.sparkAcc = 0;
        particles.sparkle(wx, wy, LODE_GLOW, 2);
      }
    }
  }

  writeExtras(p: Particles): void {
    if (this.vis <= 0.001) return;
    const k = this.calm ? 0.6 : pulse01(this.phase);
    const v = this.vis;
    const c = this.col;
    const cs = Math.cos(this.spin);
    const sn = Math.sin(this.spin);
    const at = this.at;
    if (at.edge) {
      // Off screen: a smaller glint at the HUD-safe edge, in the geode's direction.
      p.addQuad(at.x, at.y, 0.66, 1, 0, 1.1, 1.1, c[0], c[1], c[2], (0.18 + 0.2 * k) * v, 1, SHAPE_DOT);
      p.addQuad(at.x, at.y, 0.68, cs, sn, 0.8 + 0.35 * k, 0.8 + 0.35 * k, c[0] * 0.6 + 0.4, c[1] * 0.6 + 0.4, c[2] * 0.6 + 0.4, (0.35 + 0.5 * k) * v, 1, SHAPE_STAR);
      return;
    }
    const halo = 2 + 0.6 * k;
    p.addQuad(at.x, at.y, 0.66, 1, 0, halo, halo, c[0], c[1], c[2], (0.2 + 0.25 * k) * v, 1, SHAPE_DOT);
    const star = 1.4 + 0.45 * k;
    p.addQuad(at.x, at.y, 0.68, cs, sn, star, star, c[0] * 0.5 + 0.5, c[1] * 0.5 + 0.5, c[2] * 0.5 + 0.5, (0.4 + 0.5 * k) * v, 1, SHAPE_STAR);
  }
}

/** One-shot effects for lane P's events (pooled particles; see the file header). */
export class CellFx {
  /** prefers-reduced-motion: no camera shake. */
  calm = false;
  private readonly chimeHex: readonly number[] = CHIME_COLORS;

  constructor(
    private readonly p: Particles,
    private readonly rig: CameraRig,
    private readonly beacon: LodeBeacon,
  ) {}

  private shake(amount: number, s: number): void {
    if (!this.calm) this.rig.shake(amount, s);
  }

  /** A chime rang: a ring and flash in its note colour, or a dull fizzle for a wrong note. */
  chime(x: number, y: number, note: number, ok: boolean): void {
    const wx = x + 0.5;
    const wy = -(y + 0.5);
    if (!ok) {
      this.p.ring(wx, wy, FIZZLE, 0.75, 0.3);
      this.p.dustPuff(wx, wy - 0.1, 0, 1, 0x6e6a80, 2, 0.42);
      this.p.sparks(wx, wy, 0, 1, 0x9a94b0, 3);
      return;
    }
    const n = note >= 0 && note < 4 ? note | 0 : 0;
    const col = this.chimeHex[n];
    this.p.ring(wx, wy, col, 1.3 + 0.15 * n, 0.55);
    this.p.flash(wx, wy, col);
    this.p.sparkle(wx, wy + 0.1, col, 5 + n);
  }

  /** The temple opened: rings in all four note colours, low to high, and a white flash. */
  solved(x: number, y: number): void {
    const wx = x + 0.5;
    const wy = -(y + 0.5);
    for (let k = 0; k < 4; k++) {
      this.p.ring(wx, wy, this.chimeHex[k], 1.6 + k * 1.1, 0.55 + k * 0.18);
      this.p.sparkle(wx, wy, this.chimeHex[k], 6);
    }
    this.p.flash(wx, wy, 0xffffff);
    this.p.sparkle(wx, wy, 0xffffff, 8);
    this.shake(0.08, 0.35);
  }

  /** A geode appeared: a pink ring and flash on it, then the beacon keeps pointing at it. */
  lodeSpawned(x: number, y: number, endsAt: number, nowMs: number): void {
    const wx = x + 0.5;
    const wy = -(y + 0.5);
    this.beacon.start(x, y, endsAt, nowMs);
    this.p.ring(wx, wy, LODE_GLOW, 2.4, 0.7);
    this.p.flash(wx, wy, LODE_GLOW);
    this.p.sparkle(wx, wy, LODE_GLOW, 10);
  }

  /** The race ended: a burst and coins if the player broke the geode, a dull crumble if not. */
  lodeEnded(byPlayer: boolean, x: number, y: number): void {
    const wx = x + 0.5;
    const wy = -(y + 0.5);
    this.beacon.stop();
    if (byPlayer) {
      this.p.ring(wx, wy, LODE_GLOW, 3.2, 0.8);
      this.p.ring(wx, wy, 0xffffff, 1.8, 0.5);
      this.p.flash(wx, wy, LODE_GLOW);
      this.p.sparkle(wx, wy, LODE_GLOW, 16);
      this.p.sparkle(wx, wy, 0xffffff, 6);
      this.p.coins(wx, wy, 14);
      this.shake(0.12, 0.35);
      return;
    }
    this.p.burst(wx, wy, CRUMBLE, 10, 0.6);
    this.p.dustPuff(wx, wy - 0.1, 0, 1, 0x8a7a90, 3, 0.5);
    this.p.ring(wx, wy, 0x6a5a70, 0.9, 0.35);
  }
}
