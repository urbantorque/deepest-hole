/**
 * Lane B. Basalt: Gas pockets (SPEC §3.1). Breaking a gas block lights a 1 s fuse; then a blast
 * clears the 3x3 area (radius BALANCE.mechanics.gas.radius) through world.breakCell(..., 'blast'),
 * clamped here to the diggable area (lane + both walls, y >= 0) so it never touches rival lanes.
 * The economy collects the ore of every cleared block. A player inside or next to the blast is
 * shoved one cell sideways (comic poof), never hurt. Gas blocks caught in a blast light their own
 * fuse (chain reactions). Fuses are pooled.
 */
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { isDiggable } from '../core/field';
import { EPS, LANE_B_TUNING } from './common';

export interface Fuse {
  x: number;
  y: number;
  /** Seconds left on the fuse. */
  t: number;
  /** Game time the blast goes off. */
  atS: number;
}

export class GasPockets {
  /** Active fuses (MechanicsApi.fuses). */
  readonly fuses: Fuse[] = [];
  private readonly pool: Fuse[] = [];
  private readonly fuseEv: GameEvents['gas:fuse'] = { x: 0, y: 0, fuseS: 0 };
  private readonly blastEv: GameEvents['gas:blast'] = { x: 0, y: 0, cleared: 0 };

  constructor(
    private readonly ctx: Ctx,
    private readonly isPhased: (x: number, y: number) => boolean,
  ) {
    for (let i = 0; i < 16; i++) this.pool.push({ x: 0, y: 0, t: 0, atS: 0 });
  }

  light(x: number, y: number): void {
    for (let i = 0; i < this.fuses.length; i++) if (this.fuses[i].x === x && this.fuses[i].y === y) return;
    const fuseS = this.ctx.balance.mechanics.gas.fuseS;
    const f = this.pool.pop() ?? { x: 0, y: 0, t: 0, atS: 0 };
    f.x = x;
    f.y = y;
    f.t = fuseS;
    f.atS = this.ctx.clock.gameS + fuseS;
    this.fuses.push(f);
    this.fuseEv.x = x;
    this.fuseEv.y = y;
    this.fuseEv.fuseS = fuseS;
    this.ctx.bus.emit('gas:fuse', this.fuseEv);
  }

  update(): void {
    if (this.fuses.length === 0) return;
    const now = this.ctx.clock.gameS;
    let i = 0;
    while (i < this.fuses.length) {
      const f = this.fuses[i];
      const left = f.atS - now;
      if (left > EPS) {
        f.t = left;
        i++;
        continue;
      }
      // Remove first (swap with last), then blast: the blast may light new fuses (pushed at the end).
      const last = this.fuses.length - 1;
      if (i !== last) this.fuses[i] = this.fuses[last];
      this.fuses.pop();
      const x = f.x;
      const y = f.y;
      f.t = 0;
      this.pool.push(f);
      this.blast(x, y);
    }
  }

  /** Clear the blast area around (x, y). Returns the number of cells cleared. */
  blast(x: number, y: number): number {
    const r = this.ctx.balance.mechanics.gas.radius;
    const world = this.ctx.world;
    let cleared = 0;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (!isDiggable(cx, cy)) continue; // clamp: never rival lanes, never the sky
        if (!world.isSolid(cx, cy)) continue;
        if (this.isPhased(cx, cy)) continue;
        if (world.breakCell(cx, cy, 'blast')) cleared++;
      }
    }
    this.blastEv.x = x;
    this.blastEv.y = y;
    this.blastEv.cleared = cleared;
    this.ctx.bus.emit('gas:blast', this.blastEv);
    this.shovePlayer(x, y);
    return cleared;
  }

  private shovePlayer(x: number, y: number): void {
    const p = this.ctx.player;
    if (!p || p.mode === 'lift' || p.y < 0) return;
    const range = LANE_B_TUNING.gasShoveRange;
    const dx = p.x - x;
    const dy = p.y - y;
    if (dx > range || dx < -range || dy > range || dy < -range) return;
    // Away from the blast; straight above/below it: backwards from where the miner faces.
    const dir: -1 | 1 = dx > 0 ? 1 : dx < 0 ? -1 : p.facing === 1 ? -1 : 1;
    p.shove(dir);
  }

  reset(): void {
    for (let i = 0; i < this.fuses.length; i++) this.pool.push(this.fuses[i]);
    this.fuses.length = 0;
  }
}
