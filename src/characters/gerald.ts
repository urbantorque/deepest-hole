/**
 * Lane F. Gerald's behaviour and model (SPEC §12, §18):
 *  - The build-up: from BALANCE.gerald.knockFromM a slow "knock... knock-knock" below
 *    ('gerald:knock' {synced:false}); from syncFromM the knocks fall into time with your digging
 *    (on 'block:hit', at most one per KNOCK_SYNC_MIN_S, {synced:true}). Strength grows with depth.
 *  - The reveal: the first time the miner's row reaches the cavern (cavernTopRow) ->
 *    state.geraldSeen = true + 'gerald:seen' + a camera focus on his sleeping face.
 *  - While the camera is near the cavern he exists (lazily built, <= 5k triangles), breathes
 *    slowly and snores every BALANCE.gerald.snoreEveryS ('gerald:snore' {strength}; Lane A shakes
 *    the screen gently when the camera is near, Lane D plays the snore).
 *  - Rebirth hats (P2): a different hat per rebirth count.
 *  - Cinematic controls: eye (open 0..1), yawn (0..1), sneeze lean.
 *  - Finale controls (Roadmap Phase 3, finale.ts): a breath on the finale's beat, munch, roll
 *    (belly up), twitch (a tickled snout).
 * Zero allocation per frame (payload objects reused).
 */
import { BALANCE } from '../config/balance';
import { Group, Mesh, type Material } from 'three';
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { SPAWN_X } from '../core/field';
import type { IdleJobs } from '../render/idle';
import { GERALD_BODY, GERALD_FACE, bodySurfaceZ, buildGeraldHat, buildGeraldParts, type GeraldParts } from './geraldModel';

/** Lane F tunables (requested for BALANCE in CONTRACT_CHANGES.md; same values). */
export const GERALD_TUNING = {
  /** Slow rhythm: seconds between knock pairs, gap inside a pair. */
  knockEveryS: BALANCE.gerald.knockEveryS,
  knockPairGapS: BALANCE.gerald.knockPairGapS,
  /** Synced knocks at most this often (block:hit fires every 0.15 s while digging). */
  syncMinS: BALANCE.gerald.syncMinS,
  /** While digging (a hit within this many seconds) the slow rhythm pauses for the synced one. */
  syncHoldS: BALANCE.gerald.syncHoldS,
  /** Camera rows around the cavern where Gerald exists. */
  nearAboveRows: 34,
  /** His geometry is built in idle time once the camera is this many rows above the cavern (QA R1-11). */
  prebuildRows: 260,
  nearBelowRows: 40,
  /** Reveal focus on his face. */
  revealHoldS: BALANCE.gerald.revealHoldS,
  revealZoom: BALANCE.gerald.revealZoom,
};

/** World position of Gerald's root (cavern floor under his centre). */
export function geraldRoot(cavernTopRow: number, cavernRows: number): { x: number; y: number; z: number } {
  return { x: SPAWN_X + 0.5, y: -(cavernTopRow + cavernRows), z: -7.5 };
}

export class Gerald {
  private group: Group | null = null;
  private lid: Mesh | null = null;
  private eye: Mesh | null = null;
  private mouth: Mesh | null = null;
  private hat: Mesh | null = null;
  private hatFor = -1;
  private t = 0;
  private snoreT = 0;
  private knockT = 0;
  private pairLeft = -1;
  private lastHitS = -99;
  private lastSyncS = -99;
  /** Cinematic controls. */
  eyeOpen = 0;
  yawn = 0;
  lean = 0;
  forceVisible = false;
  /**
   * Finale controls (Roadmap Phase 3, src/characters/finale.ts). breath: phase 0..1 of a finale
   * breath, deepest inhale at breathPeak (NaN = his own slow rhythm). munch 0..1 chews; roll 0..1
   * rolls him onto his back, belly up; twitch 0..1 jiggles his snout (decayed by the finale).
   */
  breath = Number.NaN;
  breathPeak = 0.75;
  munch = 0;
  roll = 0;
  twitch = 0;
  private readonly snoreEv: GameEvents['gerald:snore'] = { strength: 1 };
  private readonly knockEv: GameEvents['gerald:knock'] = { strength: 0.3, synced: false };
  private readonly root: { x: number; y: number; z: number };

  private mat: Material | null = null;
  private parts: GeraldParts | null = null;
  private prepQueued = false;
  private readonly prepare = (): void => {
    if (!this.parts) this.parts = buildGeraldParts();
  };

  constructor(
    private readonly ctx: Ctx,
    private readonly jobs: IdleJobs | null = null,
  ) {
    const G = ctx.balance.gerald;
    this.root = geraldRoot(G.cavernTopRow, G.cavernRows);
    const bus = ctx.bus;
    bus.on('depth:changed', (p) => {
      if (p.row >= G.cavernTopRow && !ctx.state.geraldSeen) this.markSeen();
    });
    bus.on('block:hit', () => {
      const d = ctx.player ? ctx.player.depth() : 0;
      const now = ctx.clock.gameS;
      this.lastHitS = now;
      if (d < G.syncFromM || d >= G.cavernTopRow || ctx.state.geraldSeen) return;
      if (now - this.lastSyncS < GERALD_TUNING.syncMinS) return;
      this.lastSyncS = now;
      this.knock(d, true);
    });
  }

  /** Give Gerald his material (characters.init(), once render exists). */
  attach(mat: Material): void {
    this.mat = mat;
  }

  /** World position of his face (camera focus target). */
  faceX(): number {
    return this.root.x;
  }
  faceY(): number {
    return this.root.y + GERALD_FACE.eyeY - 1.6;
  }

  private markSeen(): void {
    const ctx = this.ctx;
    ctx.state.geraldSeen = true;
    ctx.bus.emit('gerald:seen', {});
    ctx.bus.emit('save:request', { reason: 'gerald', immediate: true });
    try {
      ctx.render.focus(this.faceX(), this.faceY(), GERALD_TUNING.revealHoldS, GERALD_TUNING.revealZoom);
    } catch {
      /* render not ready */
    }
  }

  private knock(depth: number, synced: boolean): void {
    const G = this.ctx.balance.gerald;
    const k = Math.max(0, Math.min(1, (depth - G.knockFromM) / Math.max(1, G.cavernTopRow - G.knockFromM)));
    this.knockEv.strength = 0.3 + 0.7 * k;
    this.knockEv.synced = synced;
    this.ctx.bus.emit('gerald:knock', this.knockEv);
  }

  /** Strength 0.2..1 of the snore felt by the camera (1 in the cavern, fading away from it). */
  private proximity(camY: number): number {
    const G = this.ctx.balance.gerald;
    const mid = -(G.cavernTopRow + G.cavernRows * 0.5);
    const d = Math.abs(camY - mid);
    return Math.max(0.2, Math.min(1, 1.3 - d / 40));
  }

  /** Geometry is ready (built ahead of the reveal). */
  get prepared(): boolean {
    return this.parts !== null;
  }

  private build(): void {
    if (this.group || !this.mat) return;
    this.prepare(); // a teleport can beat the idle build
    const parts = this.parts as GeraldParts;
    const g = new Group();
    g.name = 'gerald';
    g.position.set(this.root.x, this.root.y, this.root.z);
    const body = new Mesh(parts.body, this.mat);
    body.name = 'gerald-body';
    g.add(body);
    const F = GERALD_FACE;
    const ez = bodySurfaceZ(-F.eyeX, F.eyeY);
    this.lid = new Mesh(parts.leftLid, this.mat);
    this.lid.position.set(-F.eyeX, F.eyeY, ez + 0.12);
    this.eye = new Mesh(parts.eyeOpen, this.mat);
    this.eye.position.set(-F.eyeX, F.eyeY, ez - 0.05);
    this.eye.visible = false;
    this.mouth = new Mesh(parts.mouth, this.mat);
    this.mouth.position.set(0, F.mouthY + 0.3, bodySurfaceZ(0, F.mouthY) + 0.12);
    this.mouth.visible = false;
    g.add(this.lid, this.eye, this.mouth);
    this.ctx.render.scene.add(g);
    this.group = g;
  }

  private syncHat(): void {
    const n = this.ctx.state.rebirths;
    if (n === this.hatFor || !this.group || !this.mat) return;
    this.hatFor = n;
    if (this.hat) {
      this.group.remove(this.hat);
      this.hat.geometry.dispose();
      this.hat = null;
    }
    const geo = buildGeraldHat(n);
    if (!geo) return;
    this.hat = new Mesh(geo, this.mat);
    this.hat.name = 'gerald-hat';
    this.hat.position.set(-2.2, GERALD_FACE.hatY - 0.25, 1.6);
    this.hat.rotation.z = 0.18;
    this.group.add(this.hat);
  }

  get exists(): boolean {
    return this.group !== null && this.group.visible;
  }

  update(dt: number, cinematic: boolean): void {
    const ctx = this.ctx;
    const G = ctx.balance.gerald;
    const paused = ctx.flags.paused;
    // --- knocking (SPEC §12 build-up) ---
    const depth = ctx.player ? ctx.player.depth() : 0;
    if (!paused && !cinematic && depth >= G.knockFromM && depth < G.cavernTopRow && !ctx.state.geraldSeen) {
      const digging = ctx.clock.gameS - this.lastHitS < GERALD_TUNING.syncHoldS && depth >= G.syncFromM;
      if (this.pairLeft >= 0) {
        this.pairLeft -= dt;
        if (this.pairLeft < 0) this.knock(depth, false);
      }
      this.knockT -= dt;
      if (this.knockT <= 0) {
        this.knockT = GERALD_TUNING.knockEveryS;
        if (!digging) {
          this.knock(depth, false);
          this.pairLeft = GERALD_TUNING.knockPairGapS;
        }
      }
    }
    // --- existence near the camera (SPEC §18) ---
    let camY = 0;
    try {
      camY = ctx.render.camera.position.y;
    } catch {
      camY = 0;
    }
    const top = -G.cavernTopRow;
    // QA R1-11: build him in idle time on the way down, not in the frame of the reveal.
    if (!this.parts && !this.prepQueued && this.jobs && camY < top + GERALD_TUNING.prebuildRows) {
      this.prepQueued = true;
      this.jobs.add(this.prepare);
    }
    const near = this.forceVisible || (camY < top + GERALD_TUNING.nearAboveRows && camY > top - G.cavernRows - GERALD_TUNING.nearBelowRows);
    if (near) this.build();
    if (this.group) this.group.visible = near;
    if (!near || !this.group) {
      this.snoreT = 0;
      return;
    }
    this.syncHat();
    this.t += dt;
    // --- breathing + snore ---
    const period = G.snoreEveryS;
    const ph = (this.t % period) / period;
    // The finale breathes him on its own beat, deepest inhale at breathPeak (the timing ring's beat).
    const fin = Number.isFinite(this.breath);
    const breath = fin ? Math.sin((this.breath - this.breathPeak + 0.25) * Math.PI * 2) * 1.6 : Math.sin(ph * Math.PI * 2);
    const g = this.group;
    const stretch = this.yawn * 0.04;
    const tw = this.twitch > 0 ? this.twitch * Math.sin(this.t * 38) : 0;
    g.scale.set(1 + breath * 0.012 + tw * 0.012, 1 + breath * 0.022 + stretch, 1 + breath * 0.01);
    // Rolled over: tipped back with his belly to the camera, rocking a little, lifted off the floor.
    const roll = this.roll > 0 ? Math.min(1, this.roll) : 0;
    g.rotation.x = -this.lean * 0.08 - roll * 0.42;
    g.rotation.z = roll * 0.16 * Math.sin(this.t * 3.1) + tw * 0.025;
    g.position.y = this.root.y + roll * 0.7;
    if (!paused && !cinematic) {
      this.snoreT += dt;
      if (this.snoreT >= period) {
        this.snoreT -= period;
        this.snoreEv.strength = this.proximity(camY);
        ctx.bus.emit('gerald:snore', this.snoreEv);
        try {
          const B = GERALD_BODY;
          ctx.render.particles.burst(this.root.x, this.root.y + B.cy + B.ry, 0xe8eeff, 5, 0.6);
        } catch {
          /* particles optional */
        }
      }
    }
    // --- eye + yawn (cinematic) ---
    if (this.lid && this.eye && this.mouth) {
      const open = Math.max(0, Math.min(1, this.eyeOpen));
      this.lid.visible = open < 0.08;
      this.eye.visible = open >= 0.08;
      this.eye.scale.set(1, Math.max(0.08, open), 1);
      // A munch chews (the mouth opens and shuts quickly); the yawn and the roar open it wide.
      const chew = this.munch > 0 ? Math.min(1, this.munch) * (0.18 + 0.22 * Math.abs(Math.sin(this.t * 13))) : 0;
      const y = Math.max(0, Math.min(1, Math.max(this.yawn, chew)));
      this.mouth.visible = y > 0.04;
      this.mouth.scale.set(0.6 + 0.4 * y, Math.max(0.05, y), 1);
    }
  }

  /** Reset cinematic and finale controls (asleep again). */
  sleep(): void {
    this.eyeOpen = 0;
    this.yawn = 0;
    this.lean = 0;
    this.forceVisible = false;
    this.breath = Number.NaN;
    this.munch = 0;
    this.roll = 0;
    this.twitch = 0;
  }

  /** Mouth (snack target) in world space: x, y and z in front of his face. */
  mouthX(): number {
    return this.root.x;
  }
  mouthY(): number {
    return this.root.y + GERALD_FACE.mouthY + 0.2;
  }
  mouthZ(): number {
    return this.root.z + bodySurfaceZ(0, GERALD_FACE.mouthY) + 0.4;
  }
  /** Top of the cavern-facing body (snore puffs, roar dust). */
  topY(): number {
    return this.root.y + GERALD_BODY.cy + GERALD_BODY.ry;
  }

  /** Nose tip in world space (sneeze particles). */
  noseX(): number {
    return this.root.x;
  }
  noseY(): number {
    return this.root.y + GERALD_FACE.noseY;
  }
}
