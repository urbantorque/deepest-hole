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
 */
import { BALANCE } from '../config/balance';
import type { WorldApi } from '../core/contracts';
import { DIG_COLS, DIG_MIN_X, FIELD_COLS, PLAYER_X0, PLAYER_X1 } from '../core/field';
import { RARITY } from '../core/ids';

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
