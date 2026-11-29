/**
 * Lane B. The Void: Low gravity (SPEC §3.1).
 *  - Fall speed x0.3 and "hold ↑ to float up one block every 0.5 s": movement, in
 *    src/player/controller.ts (reads BALANCE.mechanics.void).
 *  - Ore drift (DECISIONS.md): every driftIntervalS, the nearest exposed solid block holding ore
 *    within driftRadius (Euclidean, cells) of the miner loosens its ore, which floats into the
 *    backpack (world.pullOre(x, y, 'void') -> 'ore:pulled' -> economy). The block stays.
 *  - Phasing: Phase specials are translucent and unbreakable while isPhasedAt(seed, x, y, gameS)
 *    (src/core/phase.ts, shared with the render shader).
 */
import type { Ctx } from '../core/context';
import { emptyCell } from '../core/contracts';
import { DIG_MAX_X, DIG_MIN_X } from '../core/field';
import { LAYER, SPECIAL } from '../core/ids';
import { isPhasedAt } from '../core/phase';
import { EPS } from './common';

/** True while the Phase block at (x, y) is unbreakable. Non-Phase cells are never phased. */
export function phasedAt(ctx: Ctx, x: number, y: number, scratch: ReturnType<typeof emptyCell>): boolean {
  if (y < ctx.balance.layers[LAYER.Void].startDepth) return false;
  const world = ctx.world;
  if (!world.isSolid(x, y)) return false;
  if (world.getCell(x, y, scratch).special !== SPECIAL.Phase) return false;
  return isPhasedAt(world.seed, x, y, ctx.clock.gameS);
}

export class OreDrift {
  private timer = 0;
  private readonly cell = emptyCell();
  /** Last pulled cell (tests/fx). */
  readonly last = { x: 0, y: 0, rarity: -1 };

  constructor(private readonly ctx: Ctx) {}

  update(dt: number, px: number, py: number, inVoid: boolean): void {
    if (!inVoid) {
      this.timer = 0;
      return;
    }
    this.timer += dt;
    const iv = this.ctx.balance.mechanics.void.driftIntervalS;
    if (this.timer + EPS < iv) return;
    this.timer -= iv;
    if (this.timer < 0) this.timer = 0;
    // Full backpack: the ore stays in the wall (it would only be thrown away).
    if (this.ctx.state.backpack.count >= this.ctx.economy.backpackCapacity()) return;
    this.pullNearest(px, py);
  }

  /** Pull the nearest exposed ore within the drift radius. Returns its rarity or -1. */
  pullNearest(px: number, py: number): number {
    const world = this.ctx.world;
    const radius = this.ctx.balance.mechanics.void.driftRadius;
    const r = Math.ceil(radius);
    const r2 = radius * radius + EPS;
    let best = Infinity;
    let bx = 0;
    let by = 0;
    for (let y = py - r; y <= py + r; y++) {
      if (y < 0) continue;
      const dy = y - py;
      for (let x = px - r; x <= px + r; x++) {
        if (x < DIG_MIN_X || x > DIG_MAX_X) continue;
        const dx = x - px;
        const d2 = dx * dx + dy * dy;
        if (d2 > r2 || d2 >= best) continue;
        if (!world.isSolid(x, y)) continue;
        const c = world.getCell(x, y, this.cell);
        if (c.ore < 0 || c.special === SPECIAL.Crystal || !c.diggable) continue;
        if (!this.exposed(x, y)) continue;
        best = d2;
        bx = x;
        by = y;
      }
    }
    if (best === Infinity) return -1;
    const rarity = world.pullOre(bx, by, 'void');
    this.last.x = bx;
    this.last.y = by;
    this.last.rarity = rarity;
    return rarity;
  }

  private exposed(x: number, y: number): boolean {
    const w = this.ctx.world;
    return !w.isSolid(x - 1, y) || !w.isSolid(x + 1, y) || !w.isSolid(x, y - 1) || !w.isSolid(x, y + 1);
  }

  reset(): void {
    this.timer = 0;
  }
}
