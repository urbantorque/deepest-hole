/**
 * Lane F. CharactersApi (SPEC §11-14): the miner, the Inspector by your lift, Gerald (knocks,
 * reveal, snores, rebirth hats), Wendy, equipped pets, and the rebirth cinematic + orchestration.
 *
 * Factory: subscribes to the bus only (Gerald's reveal + knock sync, rebirth requests, stamps).
 * init(): builds the models with ctx.render.createLitMaterial() and adds them to ctx.render.scene.
 * update(dt): per render frame (runs while the sim is paused, so the cinematic and idle animation
 * keep playing); zero allocation per frame.
 * Draw calls: miner 4, Inspector 4 (surface only), pets <= 5 + arrow + ball, Gerald <= 5 (cavern
 * only), Wendy 2 (during her pass only).
 */
import type { Material } from 'three';
import type { Ctx } from '../core/context';
import type { CharactersApi } from '../core/contracts';
import { SURFACE_LAYOUT } from '../core/field';
import { IdleJobs, browserIdle } from '../render/idle';
import { RebirthCinematic, type CinematicCast } from './cinematic';
import { Gerald } from './gerald';
import { InspectorModel } from './inspectorModel';
import { MinerModel } from './miner';
import { PetFollowers } from './pets';
import { Wendy } from './wendy';

/** The cinematic can be skipped after this many seconds (a stray tap must not skip it at once). */
const SKIP_AFTER_S = 0.6;
/** Camera y above which the lawn characters (the Inspector) exist. */
const SURFACE_CAM_Y = -26;

export interface CharactersInternals {
  readonly gerald: Gerald;
  /** Idle-time model builds (Gerald, Wendy) so they never build in the frame they appear (QA R1-11). */
  readonly jobs: IdleJobs;
  readonly cinematic: RebirthCinematic;
  readonly cast: CinematicCast;
  wendy: Wendy | null;
}

export type CharactersImpl = CharactersApi & { readonly internals: CharactersInternals };

export function createCharacters(ctx: Ctx, opts: { jobs?: IdleJobs } = {}): CharactersImpl {
  const jobs = opts.jobs ?? new IdleJobs(browserIdle(1000));
  const gerald = new Gerald(ctx, jobs);
  const cast: CinematicCast = { miner: null, gerald, pets: null, inspector: null };
  const cinematic = new RebirthCinematic(ctx, cast);
  const internals: CharactersInternals = { gerald, jobs, cinematic, cast, wendy: null };
  let ready = false;

  ctx.bus.on('rebirth:request', () => {
    cinematic.request();
  });
  ctx.bus.on('grade:stamped', () => cast.inspector?.stamp());

  function cameraY(): number {
    try {
      return ctx.render.camera.position.y;
    } catch {
      return 0;
    }
  }

  const api: CharactersImpl = {
    internals,

    get cinematic(): boolean {
      return cinematic.running;
    },

    skipCinematic(): void {
      cinematic.skip();
    },

    init(): void {
      if (ready) return;
      ready = true;
      const scene = ctx.render.scene;
      const mat: Material = ctx.render.createLitMaterial();
      const glowMat = ctx.render.createLitMaterial({ emissive: 0x9a9a9a });
      const miner = new MinerModel(mat, glowMat);
      scene.add(miner.root);
      cast.miner = miner;
      const insp = new InspectorModel(mat, SURFACE_LAYOUT.inspector.x, SURFACE_LAYOUT.inspector.z);
      scene.add(insp.root);
      cast.inspector = insp;
      cast.pets = new PetFollowers(ctx, mat, glowMat);
      const wendy = new Wendy(ctx, mat);
      internals.wendy = wendy;
      jobs.add(() => wendy.prepare());
      gerald.attach(mat);
      // Skippable (SPEC §12): any tap, click, Esc, Space or Enter after a short beat skips the
      // cinematic (input is disabled while gameplay is blocked, so listen on the window directly).
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        const onSkip = (e: Event): void => {
          if (!cinematic.running || cinematic.elapsed < SKIP_AFTER_S) return;
          if (e.type === 'keydown') {
            const k = (e as KeyboardEvent).key;
            if (k !== 'Escape' && k !== ' ' && k !== 'Enter') return;
          }
          cinematic.skip();
        };
        window.addEventListener('pointerdown', onSkip);
        window.addEventListener('keydown', onSkip);
      }
    },

    update(dt: number, _alpha: number): void {
      const step = Math.min(0.1, Math.max(0, dt));
      jobs.tick();
      cinematic.update(step);
      const p = ctx.player;
      const miner = cast.miner;
      if (miner && p) miner.update(step, p, ctx.state.tool.tier);
      const camY = cameraY();
      if (cast.inspector) cast.inspector.update(step, camY > SURFACE_CAM_Y, p ? p.renderX : SURFACE_LAYOUT.inspector.x);
      if (cast.pets && p) {
        const o = miner?.override;
        const fx = o && o.active ? o.x : p.renderX;
        const fy = o && o.active ? o.y : p.renderY - 0.5;
        cast.pets.update(step, fx, fy);
      }
      gerald.update(step, cinematic.running);
      internals.wendy?.update(step);
    },
  };
  return api;
}
