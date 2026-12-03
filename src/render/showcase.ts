/**
 * Roadmap Phase 4 (lane H): the renderer's side of the collection moments, wired from renderer.ts
 * ([P4-H setup], [P4-H frame], RenderApi.petPortrait / findPortrait):
 *  - the 3D hatch stage (hatchStage.ts) following the overlay's 'hatch:stage' / 'hatch:reveal';
 *    while it frames the pedestal it owns the camera: a renewed rig.focus at BALANCE.showcase.hatch
 *    zoom, with the miner allowed out of frame (the game is paused under the full panel); the view
 *    inset (a hub sheet on the right) still applies, so the pedestal centres in the uncovered part.
 *    Afterwards the focus runs out and the camera eases back.
 *  - the model portraits (portraits.ts), baked in idle time once WebGL is up and the game has drawn
 *    BALANCE.showcase.portraits.startFrame frames; 'portraits:ready' after the pets and after the finds.
 */
import type { MeshLambertMaterial, Material, WebGLRenderer } from 'three';
import type { Ctx } from '../core/context';
import { FINDS } from '../content/finds';
import { SPECIES } from '../pets/species';
import type { CameraRig } from './camera';
import { HatchStage } from './hatchStage';
import { browserIdle, type IdleScheduler } from './idle';
import { createLitMaterial, type LampUniforms } from './materials';
import type { Particles } from './particles';
import { ModelCache, PortraitCache, createGpuBaker, timerIdle } from './portraits';
import type { Surface } from './surface';

/** Seconds of focus renewed every frame while the stage holds the camera (it runs out after). */
const HOLD_S = 0.3;
const READY = Object.freeze({}) as Record<string, never>;

export class Showcase {
  readonly stage: HatchStage;
  readonly models = new ModelCache();
  readonly portraits: PortraitCache;
  private hooked = false;
  private holding = false;
  private keepBefore = true;
  /** Frames rendered while waiting to start the portraits (-1: scheduled or given up). */
  private frames = 0;
  private readonly idle: IdleScheduler | null;

  constructor(
    private readonly ctx: Ctx,
    private readonly rig: CameraRig,
    petMat: Material,
    uniforms: LampUniforms,
  ) {
    const B = ctx.balance.showcase;
    // The egg's own lit material (same program as the props): its emissive carries the build-up glow.
    const eggMat = createLitMaterial(uniforms) as MeshLambertMaterial;
    this.stage = new HatchStage(B.hatch, eggMat, petMat, this.models);
    this.stage.shake = (a, s) => rig.shake(a, s);
    this.idle = browserIdle(B.portraits.idleTimeoutMs) ?? timerIdle();
    this.portraits = new PortraitCache(
      SPECIES.length,
      FINDS.length,
      this.idle,
      () => ctx.bus.emit('portraits:ready', READY),
      B.portraits.minSliceMs,
    );
    const st = this.stage;
    ctx.bus.on('hatch:stage', (p) => {
      if (p.phase === 'egg') {
        if (p.stage) st.begin(p.kind, p.species, p.rarity);
        else st.leave();
      } else if (p.phase === 'step') st.stepTo(p.step);
      else if (p.phase === 'crack') st.crack();
      else st.leave();
    });
    ctx.bus.on('hatch:reveal', (p) => st.reveal(p.species, p.rarity));
  }

  get group() {
    return this.stage.group;
  }

  petPortrait(species: number): string | null {
    return this.portraits.pet(species);
  }

  findPortrait(findId: number): string | null {
    return this.portraits.find(findId);
  }

  /**
   * Per render frame, after the camera update (renderer.ts [P4-H frame]): the stage's animation, the
   * pedestal's own egg, the camera hold, and the portraits' start. `calm` = prefers-reduced-motion.
   */
  frame(dt: number, gl: WebGLRenderer | null, warmed: boolean, particles: Particles, surface: Surface, calm: boolean): void {
    const st = this.stage;
    if (!this.hooked) {
      // The stage's light draws in the particle glow mesh's extras capacity (no draw call of its own).
      this.hooked = true;
      st.particles = particles;
      particles.extras = particles.extras.concat(st);
    }
    st.calm = calm;
    st.update(dt);
    surface.setPedestalEgg(!st.busy);
    const rig = this.rig;
    if (st.wantsCamera) {
      if (!this.holding) {
        this.holding = true;
        this.keepBefore = rig.keepMinerInFocus;
      }
      rig.keepMinerInFocus = false;
      rig.focus(st.focusX, st.focusY(rig.aspect), HOLD_S, this.ctx.balance.showcase.hatch.zoom);
    } else if (this.holding && !rig.focusing) {
      this.holding = false;
      rig.keepMinerInFocus = this.keepBefore;
    }
    if (gl && warmed && this.frames >= 0 && ++this.frames >= this.ctx.balance.showcase.portraits.startFrame) {
      // Even the setup (render target, the program compile request) waits for an idle callback.
      this.frames = -1;
      const go = (): void => this.startPortraits(gl);
      if (this.idle) this.idle(go);
      else go();
    }
  }

  private startPortraits(gl: WebGLRenderer): void {
    const P = this.ctx.balance.showcase.portraits;
    const doc = gl.domElement && gl.domElement.ownerDocument;
    if (!doc) return;
    let baker = null;
    try {
      baker = createGpuBaker(gl, doc, this.models, { size: P.size, supersample: P.supersample, outlinePx: P.outlinePx });
    } catch (err) {
      console.warn('[render] portraits unavailable', err);
      baker = null;
    }
    if (baker) this.portraits.start(baker);
  }
}
