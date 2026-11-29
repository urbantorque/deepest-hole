/**
 * Lane B. Stone: Fault lines (SPEC §3.1). Breaking any block on a line (any cause except
 * 'chain', 'wendy', 'debug') makes the rest of the line crumble in a rippling chain: the cell k
 * steps along the line from the broken one breaks k x 50 ms later (rippling outward both ways),
 * through world.breakCell(..., 'chain'), so the economy collects its ore as usual.
 * Chains never re-trigger from 'chain' breaks. Pooled: no allocation per chain.
 */
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { EPS } from './common';

interface Ripple {
  x: number;
  y: number;
  atS: number;
  step: number;
  faultId: number;
}

const MAX_RIPPLES = 128;

export class FaultChains {
  private readonly pool: Ripple[] = [];
  private readonly queue: Ripple[] = [];
  private readonly due: Ripple[] = [];
  private readonly cells: number[] = [];
  /** Fault ids with ripples still pending (a line never starts twice at once). */
  private readonly activeIds: number[] = [];
  private readonly chainEv: GameEvents['fault:chain'] = { faultId: 0, cells: 0 };
  private readonly rippleEv: GameEvents['fault:ripple'] = { x: 0, y: 0, index: 0 };

  constructor(private readonly ctx: Ctx) {
    for (let i = 0; i < MAX_RIPPLES; i++) this.pool.push({ x: 0, y: 0, atS: 0, step: 0, faultId: -1 });
  }

  /** Pending ripples (tests/debug). */
  get pending(): number {
    return this.queue.length;
  }

  isActive(faultId: number): boolean {
    return this.activeIds.indexOf(faultId) >= 0;
  }

  /** A fault cell (x, y) on line `faultId` broke: schedule the rest of the line. Returns cells scheduled. */
  start(x: number, y: number, faultId: number): number {
    if (faultId < 0 || this.isActive(faultId)) return 0;
    const world = this.ctx.world;
    const n = world.faultLineCells(faultId, this.cells);
    if (n <= 0) return 0;
    let i0 = -1;
    for (let i = 0; i < n; i++) {
      if (this.cells[2 * i] === x && this.cells[2 * i + 1] === y) {
        i0 = i;
        break;
      }
    }
    if (i0 < 0) {
      // The broken cell is not listed (should not happen): ripple from the nearest end.
      const dx0 = this.cells[0] - x;
      const dy0 = this.cells[1] - y;
      const dx1 = this.cells[2 * (n - 1)] - x;
      const dy1 = this.cells[2 * (n - 1) + 1] - y;
      i0 = dx0 * dx0 + dy0 * dy0 <= dx1 * dx1 + dy1 * dy1 ? -1 : n;
    }
    const stepS = this.ctx.balance.mechanics.fault.rippleMs / 1000;
    const now = this.ctx.clock.gameS;
    let count = 0;
    for (let i = 0; i < n; i++) {
      if (i === i0) continue;
      const cx = this.cells[2 * i];
      const cy = this.cells[2 * i + 1];
      if (!world.isSolid(cx, cy)) continue;
      const r = this.pool.pop();
      if (!r) break; // pool exhausted (never in practice: lines are <= 8 cells)
      const step = Math.abs(i - i0);
      r.x = cx;
      r.y = cy;
      r.step = step;
      r.atS = now + step * stepS;
      r.faultId = faultId;
      this.queue.push(r);
      count++;
    }
    if (count > 0) {
      this.activeIds.push(faultId);
      this.chainEv.faultId = faultId;
      this.chainEv.cells = count;
      this.ctx.bus.emit('fault:chain', this.chainEv);
    }
    return count;
  }

  update(): void {
    if (this.queue.length === 0) return;
    const now = this.ctx.clock.gameS;
    // Pull due ripples out first (stable order), then break them: a break may start new chains.
    let w = 0;
    for (let i = 0; i < this.queue.length; i++) {
      const r = this.queue[i];
      if (r.atS <= now + EPS) this.due.push(r);
      else this.queue[w++] = r;
    }
    this.queue.length = w;
    for (let i = 0; i < this.due.length; i++) {
      const r = this.due[i];
      if (this.ctx.world.breakCell(r.x, r.y, 'chain')) {
        this.rippleEv.x = r.x;
        this.rippleEv.y = r.y;
        this.rippleEv.index = r.step;
        this.ctx.bus.emit('fault:ripple', this.rippleEv);
      }
      this.pool.push(r);
    }
    this.due.length = 0;
    // Retire finished lines.
    for (let i = this.activeIds.length - 1; i >= 0; i--) {
      const id = this.activeIds[i];
      let pending = false;
      for (let k = 0; k < this.queue.length; k++) {
        if (this.queue[k].faultId === id) {
          pending = true;
          break;
        }
      }
      if (!pending) {
        this.activeIds[i] = this.activeIds[this.activeIds.length - 1];
        this.activeIds.pop();
      }
    }
  }

  reset(): void {
    for (let i = 0; i < this.queue.length; i++) this.pool.push(this.queue[i]);
    this.queue.length = 0;
    this.activeIds.length = 0;
  }
}
