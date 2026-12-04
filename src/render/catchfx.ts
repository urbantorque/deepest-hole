/**
 * Roadmap Phase 8: Ride Catch items (src/catch/catch.ts) drawn in the particle meshes' reserved
 * extras capacity (no extra draw calls, zero allocation per frame).
 *
 * Each live item floats level with the cage and drifts sideways through the shaft toward it,
 * crossing the cage's centre at its crossAt (CatchApi.offsetX), so the press is read from where it
 * is: a gem is one faceted chunk in its ore colour with a turning glint star; a coin bag is a
 * brown sack with a gold coin on top and a warm glow. Items fade in over their first quarter
 * second, a missed one fades out as it drifts on, and a caught one vanishes into the renderer's
 * catch burst ('catch:caught': a ring and sparkles, bigger for a perfect catch).
 * prefers-reduced-motion (calm): no spin or bob; the glint holds steady.
 */
import type { CatchApi } from '../core/contracts';
import { RARITY_COLORS } from '../core/ids';
import { hexToLinear } from './palette';
import { SHAPE_DOT, SHAPE_STAR, type ParticleExtras, type Particles } from './particles';

/** Slots drawn (CatchApi.items length); per slot two chunks and two quads at most. */
export const CATCH_SLOTS = 3;
export const CATCH_CHUNKS = CATCH_SLOTS * 2;
export const CATCH_QUADS = CATCH_SLOTS * 2;

/** Fade-in after an item shows, fade-out after a miss (s). */
const FADE_IN_S = 0.25;
const FADE_OUT_S = 0.4;
/** Height of the items above the cage floor (cells): about the miner's chest. */
const ITEM_Y = 0.55;
/** In front of the cage (world z), so items pass in front of its bars. */
const ITEM_DZ = 0.35;

const BAG = 0x8a5a33;
const BAG_COIN = 0xffc83a;
const GLINT = 0xfff6d0;

export class CatchFx implements ParticleExtras {
  /** prefers-reduced-motion: no spin, no bob, a steady glint. */
  calm = false;
  /** Hero shot (capture mode): nothing drawn. */
  hidden = false;
  private cx = 0;
  private cy = 0;
  private cz = 0;
  private nowS = 0;
  private spin = 0;
  private on = false;
  private readonly rarityLin = new Float32Array(7 * 3);
  private readonly bag = new Float32Array(3);
  private readonly coin = new Float32Array(3);
  private readonly glint = new Float32Array(3);
  /** The catch (ctx.rideCatch is built after the renderer: handed in per frame). */
  private api: CatchApi | null = null;

  constructor() {
    for (let r = 0; r < 7; r++) hexToLinear(RARITY_COLORS[r], this.rarityLin, r * 3);
    hexToLinear(BAG, this.bag, 0);
    hexToLinear(BAG_COIN, this.coin, 0);
    hexToLinear(GLINT, this.glint, 0);
  }

  /** Per frame: where the cage is (world, its floor centre) and the game second items are timed in. */
  update(dt: number, nowS: number, api: CatchApi | null, cageX: number, cageY: number, cageZ: number): void {
    this.api = api;
    this.on = !this.hidden && !!api && api.items.length > 0 && (api.active() || this.anyFading(api, nowS));
    if (!this.on) return;
    this.nowS = nowS;
    this.cx = cageX;
    this.cy = cageY;
    this.cz = cageZ;
    if (!this.calm) this.spin += dt * 2.4;
  }

  /** Visibility 0..1 of slot i now (0 = not drawn). */
  alpha(i: number): number {
    const it = this.api ? this.api.items[i] : undefined;
    if (!it || !it.on) return 0;
    const now = this.nowS;
    if (it.state === 1) return 0;
    if (it.state === 2) {
      const a = 1 - (now - it.doneAt) / FADE_OUT_S;
      return a > 0 ? (a < 1 ? a : 1) : 0;
    }
    if (now < it.shownAt) return 0;
    const a = (now - it.shownAt) / FADE_IN_S;
    return a < 1 ? a : 1;
  }

  private anyFading(api: CatchApi, nowS: number): boolean {
    const items = api.items;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.on && it.state === 2 && nowS - it.doneAt < FADE_OUT_S) return true;
    }
    return false;
  }

  writeExtras(p: Particles): void {
    const api = this.api;
    if (!this.on || !api) return;
    const items = api.items;
    const n = items.length < CATCH_SLOTS ? items.length : CATCH_SLOTS;
    for (let i = 0; i < n; i++) {
      const a = this.alpha(i);
      if (a <= 0.001) continue;
      const it = items[i];
      const ph = this.spin + i * 2.1;
      const bob = this.calm ? 0 : Math.sin(ph * 1.3) * 0.06;
      const x = this.cx + api.offsetX(i, this.nowS);
      const y = this.cy + ITEM_Y + bob;
      const z = this.cz + ITEM_DZ;
      if (it.kind === 1) {
        // A coin bag: the sack, a coin peeking out of its neck, a warm glow behind.
        const b = this.bag;
        const c = this.coin;
        if (!p.addQuad(x, y + 0.05, z - 0.05, 1, 0, 1.6, 1.6, c[0], c[1], c[2], 0.42 * a, 1, SHAPE_DOT)) return;
        if (!p.addChunk(x, y, z, this.calm ? 0.2 : Math.sin(ph) * 0.25, 0.4, 1.05, 1.15, 0.46, b[0], b[1], b[2], a, 0.15)) return;
        if (!p.addChunk(x + 0.04, y + 0.3, z + 0.08, ph * 0.5, 1.2, 1, 0.45, 0.27, c[0], c[1], c[2], a, 0.8)) return;
      } else {
        // A gem in its ore colour, with a glint star that turns and twinkles.
        const r = it.rarity > 0 && it.rarity < 7 ? it.rarity : 1;
        const col = this.rarityLin;
        const k = r * 3;
        if (!p.addQuad(x, y, z - 0.05, 1, 0, 1.5, 1.5, col[k], col[k + 1], col[k + 2], 0.42 * a, 1, SHAPE_DOT)) return;
        if (!p.addChunk(x, y, z, ph, ph * 0.7, 1, 1.2, 0.4, col[k], col[k + 1], col[k + 2], a, 0.6)) return;
        const tw = this.calm ? 0.8 : 0.55 + 0.45 * Math.sin(ph * 2.7);
        const g = this.glint;
        const s = 0.8 * tw;
        if (!p.addQuad(x + 0.16, y + 0.2, z + 0.12, Math.cos(ph * 0.6), Math.sin(ph * 0.6), s, s, g[0], g[1], g[2], 0.95 * a, 1, SHAPE_STAR)) return;
      }
    }
  }
}
