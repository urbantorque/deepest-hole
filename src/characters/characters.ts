/**
 * Lane F (Roadmap Phase 3: lane G). CharactersApi (SPEC §11-14): the miner, the Inspector by your
 * lift, Gerald (knocks, reveal, snores, rebirth hats), Wendy (and her twin), equipped pets, the
 * Gerald finale set piece, and the rebirth cinematic + orchestration.
 *
 * Factory: subscribes to the bus only (Gerald's reveal + knock sync, rebirth and finale requests,
 * stamps, the twist arrival line).
 * init(): builds the models with ctx.render.createLitMaterial() and adds them to ctx.render.scene.
 * update(dt): per render frame (runs while the sim is paused, so the finale, the cinematic and idle
 * animation keep playing); zero allocation per frame.
 * Roadmap Phase 3:
 *  - 'finale:request' (the Rebirth tab's Wake Gerald) runs the finale (finale.ts), which hands over
 *    to the cinematic. 'rebirth:request' still runs the cinematic straight away (tests, debug).
 *  - `cinematic` is true while the finale OR the cinematic runs (both block gameplay as
 *    'cinematic'; session.ts skips either on a tab hide; Wendy waits). `finale` is the finale alone.
 *  - Field twists that touch Wendy (src/events/wendy.ts WendyTwists) run from update() while the
 *    simulation runs; on a new field with a twist, the Inspector says its arrival line.
 * Draw calls: miner 4, Inspector 4 (surface only), pets <= 5 + arrow + ball, Gerald <= 5 (cavern
 * only), Wendy 2 (during her pass only) + her twin's rival-lane tunnel 2, finale props 1 (finale only).
 */
import type { Material } from 'three';
import type { Ctx } from '../core/context';
import type { CharactersApi } from '../core/contracts';
import { SURFACE_LAYOUT } from '../core/field';
import { WendyTwists } from '../events/wendy';
import { IdleJobs, browserIdle } from '../render/idle';
import { RebirthCinematic, type CinematicCast } from './cinematic';
import { GeraldFinale } from './finale';
import { FinaleProps } from './finaleModel';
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
  /** Roadmap Phase 3: the Gerald finale, its props, and the Wendy twists. */
  readonly finale: GeraldFinale;
  props: FinaleProps | null;
  readonly twists: WendyTwists;
}

export type CharactersImpl = CharactersApi & { readonly internals: CharactersInternals };

export function createCharacters(ctx: Ctx, opts: { jobs?: IdleJobs } = {}): CharactersImpl {
  const jobs = opts.jobs ?? new IdleJobs(browserIdle(1000));
  const gerald = new Gerald(ctx, jobs);
  const cast: CinematicCast = { miner: null, gerald, pets: null, inspector: null };
  const cinematic = new RebirthCinematic(ctx, cast);
  /** prefers-reduced-motion (read in init, followed live): the finale shakes the camera less. */
  let reducedMotion = false;
  const finale = new GeraldFinale(ctx, cast, cinematic, () => reducedMotion);
  const twists = new WendyTwists(ctx);
  const internals: CharactersInternals = { gerald, jobs, cinematic, cast, wendy: null, finale, props: null, twists };
  let ready = false;

  ctx.bus.on('rebirth:request', () => {
    // The finale hands over to the cinematic itself; a bare request meanwhile must not start a second.
    if (!finale.running) cinematic.request();
  });
  ctx.bus.on('finale:request', () => {
    finale.request();
  });
  ctx.bus.on('grade:stamped', () => cast.inspector?.stamp());
  // A new field with a twist: the Inspector reads out the small print, queued behind his rebirth
  // line (he is created before characters, so he has unmuted on this same event already).
  ctx.bus.on('rebirth:done', () => {
    const tw = ctx.state.twist;
    if (tw && tw !== 'none') {
      try {
        ctx.inspector.trigger('twist.' + tw, { priority: true });
      } catch {
        /* the Inspector is optional in tests */
      }
    }
  });

  function cameraY(): number {
    try {
      return ctx.render.camera.position.y;
    } catch {
      return 0;
    }
  }

  const api: CharactersImpl = {
    internals,

    /** The finale or the rebirth cinematic is running (both block gameplay; both skippable). */
    get cinematic(): boolean {
      return cinematic.running || finale.running;
    },

    /** Roadmap Phase 3: the Gerald finale set piece is running. */
    get finale(): boolean {
      return finale.running;
    },

    skipCinematic(): void {
      // During the finale (a tab hide): its rewards, the hand-over and the rebirth, all at once.
      if (finale.running) finale.skipAll();
      else cinematic.skip();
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
      const wendy = new Wendy(ctx, mat, () => twists.sisterView());
      internals.wendy = wendy;
      jobs.add(() => wendy.prepare());
      gerald.attach(mat);
      internals.props = new FinaleProps(ctx, glowMat, finale, gerald);
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
        // Skippable (SPEC §12): any tap, click, Esc, Space or Enter after a short beat skips the
        // cinematic (input is disabled while gameplay is blocked, so listen on the window directly).
        // The finale has its own controls (src/ui/panels/finale.ts): this listener ignores it.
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
        const mm = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
        if (mm) {
          reducedMotion = !!mm.matches;
          if (typeof mm.addEventListener === 'function') mm.addEventListener('change', (e) => void (reducedMotion = e.matches));
        }
      }
    },

    update(dt: number, _alpha: number): void {
      const step = Math.min(0.1, Math.max(0, dt));
      jobs.tick();
      finale.update(step);
      cinematic.update(step);
      twists.update(step);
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
      gerald.update(step, cinematic.running || finale.running);
      internals.wendy?.update(step);
      internals.props?.update(step);
    },
  };
  return api;
}
