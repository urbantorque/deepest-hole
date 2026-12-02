/**
 * Lane E. Wendy's pass (SPEC §9 Worm Migration). She crosses the whole field left to right over
 * `durationS` (game seconds) in a 2-row tunnel. Her head x = WENDY_X0 + t * (WENDY_X1 - WENDY_X0).
 *  - In the player's diggable area (lane + both walls) she clears real cells in order as her head
 *    passes each column: world.breakCell(x, y, 'wendy') (the world clamps and refuses finds,
 *    fossils, eggs and rooms; 'wendy' breaks give no ore).
 *  - She leaves glowing Rare castings (world.addPickup) on the tunnel floor (row y + 1) in the
 *    player's lane, every WENDY_CASTING_STEP columns, wherever that cell is open.
 *  - Through rival lanes the tunnel is visual only (src/rivals/render.ts draws it from wendy()).
 * Allocation-free per step.
 *
 * Roadmap Phase 3 (lane G): WendyTwists, the Field twists that touch Wendy (see the class below).
 */
import { BALANCE } from '../config/balance';
import { twistFx } from '../content/twists';
import type { Ctx } from '../core/context';
import type { WorldApi } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { DIG_COLS, DIG_MIN_X, FIELD_COLS, PLAYER_X0, PLAYER_X1 } from '../core/field';
import { RARITY } from '../core/ids';
import { hash1 } from '../core/rng';

/** Head x at t = 0 and t = 1: she starts and ends just off the field. */
export const WENDY_X0 = -6;
export const WENDY_X1 = FIELD_COLS + 6;
/** Castings every N columns of the player's lane, starting at its first column (x 23, 25, 27). */
export const WENDY_CASTING_STEP = BALANCE.events.wendyCastingStep;

export function wendyHeadX(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return WENDY_X0 + c * (WENDY_X1 - WENDY_X0);
}

export interface WendyView {
  /** Top row of her 2-row tunnel. */
  y: number;
  /** Progress 0..1 across the field. */
  t: number;
  durationS: number;
  /** Head x in world units (same mapping everyone uses). */
  headX: number;
}

export class WendyPass {
  active = false;
  y = 0;
  rows = 2;
  durationS = 8;
  elapsed = 0;
  cleared = 0;
  castings = 0;
  /** Next diggable column index (0..DIG_COLS) to clear. */
  private nextCol = 0;
  readonly view: WendyView = { y: 0, t: 0, durationS: 8, headX: WENDY_X0 };

  start(y: number, durationS: number, rows: number): void {
    this.active = true;
    this.y = y;
    this.rows = Math.max(1, rows | 0);
    this.durationS = durationS > 0 ? durationS : 8;
    this.elapsed = 0;
    this.cleared = 0;
    this.castings = 0;
    this.nextCol = 0;
    this.syncView();
  }

  get t(): number {
    return this.durationS > 0 ? Math.min(1, this.elapsed / this.durationS) : 1;
  }

  private syncView(): void {
    const v = this.view;
    v.y = this.y;
    v.t = this.t;
    v.durationS = this.durationS;
    v.headX = wendyHeadX(v.t);
  }

  /** Advance by dt game seconds. Returns true on the step her pass completes. */
  update(dt: number, world: WorldApi): boolean {
    if (!this.active) return false;
    this.elapsed += dt > 0 ? dt : 0;
    const head = wendyHeadX(this.t);
    while (this.nextCol < DIG_COLS && head >= DIG_MIN_X + this.nextCol + 0.5) {
      this.clearColumn(DIG_MIN_X + this.nextCol, world);
      this.nextCol++;
    }
    this.syncView();
    if (this.t >= 1) {
      // Finish any column a huge dt skipped over (head is past the field by now).
      while (this.nextCol < DIG_COLS) {
        this.clearColumn(DIG_MIN_X + this.nextCol, world);
        this.nextCol++;
      }
      this.active = false;
      return true;
    }
    return false;
  }

  /** Stop without finishing (world reset). */
  cancel(): void {
    this.active = false;
  }

  private clearColumn(x: number, world: WorldApi): void {
    const y0 = this.y;
    for (let r = 0; r < this.rows; r++) {
      if (world.breakCell(x, y0 + r, 'wendy')) this.cleared++;
    }
    if (x >= PLAYER_X0 && x <= PLAYER_X1 && (x - PLAYER_X0) % WENDY_CASTING_STEP === 0) {
      const floor = y0 + this.rows - 1;
      if (!world.isSolid(x, floor)) {
        world.addPickup(x, floor, RARITY.Rare);
        this.castings++;
      }
    }
  }
}

// ---- Roadmap Phase 3 (lane G): Field twists that touch Wendy -------------------------------------

/** Seed of the twin's tunnel depth (5..15 rows below the miner, per live event). */
const SISTER_SEED = (BALANCE.world.seed ^ 0x51573e12) >>> 0;

/** Read-only view of a pass (lane E's EventsApi.wendy() or the twin's). */
interface PassView {
  y: number;
  t: number;
  headX?: number;
}

/**
 * Field twists that touch Wendy (src/content/twists.ts). events.ts (lane P) owns the schedule and
 * Wendy's own Worm Migration pass, so these run beside it, from src/characters (characters.update,
 * per render frame, and only while the simulation runs):
 *  - secondWendy: Wendy's twin (Wanda) makes a pass of her own on the live events the twist lists
 *    (Gold Rush and Crystal Rain): once per live event, under the same rules as Wendy (QA R3-05: the
 *    miner underground and settled, gameplay running, her tunnel 5..15 rows below him, within the
 *    camera's pan reach, off Buried Rooms, never above wendyMinRow). She is a WendyPass of her own:
 *    real cells in your lane and walls, castings, 'twist:sister' then 'wendy:start' / 'wendy:end'
 *    (so the banner, her sound, the light, the camera pan and the Inspector follow her as they do
 *    Wendy). Her model and rival-lane tunnel are drawn from sisterView() by src/characters/wendy.ts.
 *  - doubleWorms: during any pass, a casting also lands in the lane columns Wendy skips (every
 *    column of your lane, not every second one), as her head passes each one.
 * Allocation-free per frame.
 */
export class WendyTwists {
  readonly sister = new WendyPass();
  /** endsAt of the live event whose twin pass already ran (or was started). */
  private sisterKey = -1;
  /** The pass doubleWorms is casting for: its row and last progress, and the columns done. */
  private castY = -1;
  private castT = 0;
  private castMask = 0;
  private readonly startEv: GameEvents['wendy:start'] = { y: 0, durationS: 8 };
  private readonly endEv: GameEvents['wendy:end'] = { y: 0, cleared: 0 };
  private readonly sisterEv: GameEvents['twist:sister'] = { y: 0 };

  constructor(private readonly ctx: Ctx) {
    ctx.bus.on('world:reset', () => {
      this.castY = -1;
      this.castMask = 0;
      if (!this.sister.active) return;
      this.sister.cancel();
      this.emitEnd();
    });
  }

  /** The twin's pass for rendering, or null. */
  sisterView(): WendyView | null {
    return this.sister.active ? this.sister.view : null;
  }

  update(dt: number): void {
    const ctx = this.ctx;
    if (ctx.flags.paused) return;
    const fx = twistFx(ctx.state);
    if (this.sister.active) {
      if (this.sister.update(dt, ctx.world)) this.emitEnd();
    } else if (fx.sisterOn.length > 0) this.maybeStartSister(fx.sisterOn);
    if (fx.wendyCastsAll) this.castExtra();
  }

  private emitEnd(): void {
    this.endEv.y = this.sister.y;
    this.endEv.cleared = this.sister.cleared;
    this.ctx.bus.emit('wendy:end', this.endEv);
  }

  private maybeStartSister(on: readonly string[]): void {
    const ctx = this.ctx;
    const ev = ctx.events;
    if (!ev) return;
    const live = ev.active();
    if (!live || on.indexOf(live.kind) < 0 || live.endsAt === this.sisterKey) return;
    if (ev.wendy() !== null || !minerSettled(ctx)) return;
    const B = ctx.balance.events;
    const y = this.sisterRow(live.endsAt);
    // Too far below a miner near the top: wait until he is deeper (as Wendy does, QA R3-05).
    if (y - ctx.player.y > B.wendyPanMaxRows) return;
    this.sisterKey = live.endsAt;
    this.sister.start(y, B.wendyDurationS, B.wendyTunnelRows);
    this.sisterEv.y = y;
    ctx.bus.emit('twist:sister', this.sisterEv);
    this.startEv.y = y;
    this.startEv.durationS = this.sister.durationS;
    ctx.bus.emit('wendy:start', this.startEv);
  }

  /** Top row of the twin's tunnel: 5..15 rows below the settled miner, off rooms, never above wendyMinRow. */
  private sisterRow(endsAt: number): number {
    const ctx = this.ctx;
    const B = ctx.balance.events;
    const [lo, hi] = B.wendyDepthOffset;
    const span = hi - lo + 1;
    const base = Math.max(0, ctx.player.y);
    const h = hash1(SISTER_SEED, Math.floor(endsAt / 1000));
    let y = 0;
    for (let k = 0; k < span; k++) {
      y = Math.max(B.wendyMinRow, base + lo + ((h + k) % span));
      if (!overlapsRoom(ctx.world, y, B.wendyTunnelRows)) break;
    }
    return y;
  }

  /** doubleWorms: castings in the lane columns Wendy skips, as her head passes each one. */
  private castExtra(): void {
    const ctx = this.ctx;
    let w: PassView | null = this.sister.active ? this.sister.view : null;
    if (!w) {
      try {
        w = ctx.events ? ctx.events.wendy() : null;
      } catch {
        w = null;
      }
    }
    if (!w) return;
    if (w.y !== this.castY || w.t < this.castT) {
      this.castY = w.y;
      this.castMask = 0;
    }
    this.castT = w.t;
    const head = typeof w.headX === 'number' && Number.isFinite(w.headX) ? w.headX : wendyHeadX(w.t);
    const floor = w.y + ctx.balance.events.wendyTunnelRows - 1;
    for (let x = PLAYER_X0; x <= PLAYER_X1; x++) {
      const col = x - PLAYER_X0;
      if (col % WENDY_CASTING_STEP === 0) continue; // Wendy's own casting columns
      const bit = 1 << col;
      if ((this.castMask & bit) !== 0 || head < x + 0.5) continue;
      this.castMask |= bit;
      if (!ctx.world.isSolid(x, floor)) ctx.world.addPickup(x, floor, RARITY.Rare);
    }
  }
}

function overlapsRoom(world: WorldApi, y: number, rows: number): boolean {
  const rooms = world.rooms();
  for (let i = 0; i < rooms.length; i++) {
    const r = rooms[i];
    if (y <= r.y0 + r.h - 1 && y + rows - 1 >= r.y0) return true;
  }
  return false;
}

/** Can the player watch a pass right now? (Wendy's own rule, events.ts minerSettled, QA R3-05.) */
function minerSettled(ctx: Ctx): boolean {
  const p = ctx.player;
  if (!p || p.atSurface || p.y < 0 || p.lift.state !== 'none' || p.mode === 'lift') return false;
  if (ctx.flags.paused) return false;
  if (ctx.gameplay && ctx.gameplay.active === false) return false;
  if (ctx.ads && ctx.ads.busy) return false;
  if (ctx.ui && ctx.ui.isFullPanelOpen()) return false;
  if (ctx.characters && ctx.characters.cinematic) return false;
  return true;
}
