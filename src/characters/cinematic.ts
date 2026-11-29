/**
 * Lane F. The rebirth cinematic + orchestration (SPEC §12): <= 6 s, skippable.
 *
 *   0.0  'rebirth:request' accepted (only when state.geraldSeen): gameplay.block('cinematic'),
 *        player frozen, 'rebirth:cinematicStart'; the miner is placed on the cavern floor in front
 *        of Gerald (player.teleport) and the camera frames his sleeping face.
 *   0.2  Gerald opens one eye.   0.65 a colossal yawn.   2.45 "ah... ah..."   2.95 SNEEZE: the
 *        miner is launched up the shaft (screen shake, snot-free white puffs).
 *   3.4  Orchestration, in this order: economy.applyRebirth(), world.reset(state.fieldNumber),
 *        rivals.newField(), player.teleport(SPAWN_X, SURFACE_Y), 'rebirth:done' {rebirths,
 *        fieldNumber}, and the first time 'happytime' {rebirth}. The camera cuts to a fresh lawn,
 *        the hole puffs shut, and the miner drops out of the sky ("Field #N" banner/toast: Lane D).
 *   4.4  Landing squash, dust, the Inspector hops.   5.6  End: gameplay.unblock('cinematic').
 * skip() at any time runs whatever orchestration has not happened yet and ends immediately.
 * Timed on the render dt (the simulation is paused while the cinematic blocks gameplay).
 */
import type { Ctx } from '../core/context';
import { SPAWN_X, SURFACE_Y } from '../core/field';
import type { Gerald } from './gerald';
import type { InspectorModel } from './inspectorModel';
import type { MinerModel } from './miner';
import type { PetFollowers } from './pets';

/** Timeline (s). Matches Lane D's cinematic track (src/audio/sfx.ts rebirthCinematic: yawn from
 *  0.6 s, "ah..." at 2.5 s, "CHOO" at ~2.95 s, launch whoosh from 3.1 s). */
export const CINEMATIC = {
  eyeOpen: 0.2,
  eyeOpenEnd: 0.65,
  yawn: 0.65,
  yawnPeak: 1.15,
  yawnHold: 1.6,
  yawnEnd: 1.95,
  windup: 2.45,
  sneeze: 2.95,
  swap: 3.4,
  dropFrom: 9,
  gravity: 16,
  end: 5.6,
};

export interface CinematicCast {
  miner: MinerModel | null;
  gerald: Gerald;
  pets: PetFollowers | null;
  inspector: InspectorModel | null;
}

function smooth(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

export class RebirthCinematic {
  running = false;
  private t = 0;
  private orchestrated = false;
  private launched = false;
  private landed = false;
  private vy = 0;
  private squash = 0;

  constructor(
    private readonly ctx: Ctx,
    private readonly cast: CinematicCast,
  ) {}

  /** Seconds since the cinematic started. */
  get elapsed(): number {
    return this.t;
  }

  /** Start on 'rebirth:request'. Refused (false) before Gerald has been seen or while running. */
  request(): boolean {
    const ctx = this.ctx;
    if (this.running || !ctx.state.geraldSeen) return false;
    this.running = true;
    this.t = 0;
    this.orchestrated = false;
    this.launched = false;
    this.landed = false;
    this.squash = 0;
    const G = ctx.balance.gerald;
    safe(() => ctx.gameplay.block('cinematic'));
    safe(() => ctx.player.setFrozen(true));
    ctx.bus.emit('rebirth:cinematicStart', {});
    this.cast.gerald.forceVisible = true;
    // Stand the miner in front of Gerald and frame his face.
    safe(() => ctx.player.teleport(SPAWN_X, G.cavernTopRow + G.cavernRows - 1));
    safe(() => ctx.render.focus(this.cast.gerald.faceX(), this.cast.gerald.faceY(), CINEMATIC.swap - 0.1, 1.3));
    return true;
  }

  skip(): void {
    if (!this.running) return;
    if (!this.orchestrated) this.orchestrate();
    this.finish();
  }

  private orchestrate(): void {
    if (this.orchestrated) return;
    this.orchestrated = true;
    const ctx = this.ctx;
    safe(() => ctx.economy.applyRebirth());
    safe(() => ctx.world.reset(ctx.state.fieldNumber));
    safe(() => ctx.rivals.newField());
    safe(() => ctx.player.teleport(SPAWN_X, SURFACE_Y));
    const st = ctx.state;
    ctx.bus.emit('rebirth:done', { rebirths: st.rebirths, fieldNumber: st.fieldNumber });
    if (!st.happy.rebirth) ctx.bus.emit('happytime', { reason: 'rebirth' });
  }

  private finish(): void {
    const ctx = this.ctx;
    this.running = false;
    const c = this.cast;
    if (c.miner) {
      c.miner.override.active = false;
      c.miner.override.visible = true;
      c.miner.override.squash = 0;
      c.miner.override.spin = 0;
    }
    c.gerald.sleep();
    if (c.pets) c.pets.hidden = false;
    safe(() => ctx.player.setFrozen(false));
    safe(() => ctx.gameplay.unblock('cinematic'));
  }

  private particles(kind: 'burst' | 'poof', x: number, y: number, color: number, n: number, speed = 1): void {
    safe(() => {
      const pa = this.ctx.render.particles;
      if (kind === 'poof') pa.poof(x, y);
      else pa.burst(x, y, color, n, speed);
    });
  }

  update(dt: number): void {
    if (!this.running) return;
    const ctx = this.ctx;
    const C = CINEMATIC;
    const prev = this.t;
    this.t += Math.min(0.1, Math.max(0, dt));
    const t = this.t;
    const g = this.cast.gerald;
    const miner = this.cast.miner;
    // Gerald: eye, yawn, sneeze lean.
    if (t < C.sneeze + 0.15) g.eyeOpen = smooth((t - C.eyeOpen) / (C.eyeOpenEnd - C.eyeOpen));
    else g.eyeOpen = 1 - smooth((t - C.sneeze - 0.15) / 0.25);
    if (t < C.yawnPeak) g.yawn = smooth((t - C.yawn) / (C.yawnPeak - C.yawn));
    else if (t < C.yawnHold) g.yawn = 1;
    else g.yawn = 1 - smooth((t - C.yawnHold) / (C.yawnEnd - C.yawnHold));
    if (t < C.sneeze) g.lean = smooth((t - C.windup) / (C.sneeze - C.windup));
    else g.lean = -0.7 * (1 - smooth((t - C.sneeze) / 0.4));
    if (prev < C.yawnPeak && t >= C.yawnPeak) safe(() => ctx.render.shake(0.12, 0.8));
    // The sneeze.
    if (prev < C.sneeze && t >= C.sneeze) {
      safe(() => ctx.render.shake(0.6, 0.8));
      for (let i = 0; i < 3; i++) this.particles('burst', g.noseX() + (i - 1) * 0.8, g.noseY(), 0xf4f8ff, 14, 2.2);
      this.particles('poof', g.noseX(), g.noseY(), 0, 0);
      if (miner) {
        const p = ctx.player;
        miner.override.active = true;
        miner.override.visible = true;
        miner.override.x = p.renderX;
        miner.override.y = p.renderY - 0.5;
        miner.override.spin = 0;
        this.vy = 22;
        this.launched = true;
      }
      if (this.cast.pets) this.cast.pets.hidden = true;
    }
    if (miner && this.launched && !this.orchestrated) {
      const o = miner.override;
      this.vy += 30 * dt;
      o.y += this.vy * dt;
      o.spin += dt * 14;
    }
    // The swap: new field, fresh lawn, hole puffs shut, the miner drops out of the sky.
    if (!this.orchestrated && t >= C.swap) {
      this.orchestrate();
      g.sleep();
      g.forceVisible = false;
      const sx = SPAWN_X + 0.5;
      safe(() => ctx.render.focus(sx, 2.2, 1.8, 1.05));
      this.particles('burst', sx, -0.35, 0x8a5a3c, 24, 1.6);
      this.particles('poof', sx, -0.2, 0, 0);
      safe(() => ctx.render.shake(0.18, 0.4));
      if (miner) {
        const o = miner.override;
        o.active = true;
        o.visible = true;
        o.x = sx;
        o.y = C.dropFrom;
        o.spin = 0.6;
        this.vy = 0;
      }
    }
    if (miner && this.orchestrated && miner.override.active) {
      const o = miner.override;
      if (!this.landed) {
        this.vy -= C.gravity * dt;
        o.y += this.vy * dt;
        o.spin *= Math.exp(-3 * dt);
        if (o.y <= 0) {
          o.y = 0;
          o.spin = 0;
          this.landed = true;
          this.squash = 1;
          this.particles('burst', o.x, 0.05, 0x9ccf6a, 10, 0.9);
          safe(() => ctx.render.shake(0.12, 0.25));
          this.cast.inspector?.hop();
        }
      } else {
        this.squash = Math.max(0, this.squash - dt / 0.35);
        o.squash = this.squash * this.squash;
        const p = ctx.player;
        o.x += (p.renderX - o.x) * (1 - Math.exp(-8 * dt));
      }
    }
    if (t >= C.end) this.finish();
  }
}

function safe(fn: () => void): void {
  try {
    fn();
  } catch (err) {
    console.error('[rebirth] step failed', err);
  }
}
