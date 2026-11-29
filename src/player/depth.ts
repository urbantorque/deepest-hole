/**
 * Lane B. Depth tracking (SPEC §3, §8, ARCHITECTURE §4):
 *  - 'depth:changed' on every row change (also during lift rides, so the HUD counts).
 *  - Settled rows (not riding) update state.trip.maxDepth, state.fieldMaxDepth and the all-time
 *    state.recordDepth; 'depth:record' fires for every metre past the old record.
 *  - 'layer:entered' when the settled layer changes; first = never seen before (state.layersSeen).
 */
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { depthOfRow, layerOfRow } from '../core/field';

export class DepthTracker {
  private lastRow = Number.NaN;
  private lastLayer = -2;
  private readonly changedEv: GameEvents['depth:changed'] = { depth: 0, row: 0 };
  private readonly recordEv: GameEvents['depth:record'] = { depth: 0, previous: 0 };
  private readonly layerEv: GameEvents['layer:entered'] = { layer: 0, first: false };

  constructor(private readonly ctx: Ctx) {}

  /** The miner's row is now y. settled = standing in it (not riding the lift). */
  row(y: number, settled: boolean): void {
    const ctx = this.ctx;
    if (y !== this.lastRow) {
      this.lastRow = y;
      this.changedEv.depth = depthOfRow(y);
      this.changedEv.row = y;
      ctx.bus.emit('depth:changed', this.changedEv);
    }
    if (!settled) return;
    const st = ctx.state;
    const d = depthOfRow(y);
    if (d > st.trip.maxDepth) st.trip.maxDepth = d;
    if (d > st.fieldMaxDepth) st.fieldMaxDepth = d;
    if (d > st.recordDepth) {
      this.recordEv.previous = st.recordDepth;
      this.recordEv.depth = d;
      st.recordDepth = d;
      ctx.bus.emit('depth:record', this.recordEv);
    }
    const layer = y < 0 ? -1 : layerOfRow(y);
    if (layer !== this.lastLayer) {
      this.lastLayer = layer;
      if (layer >= 0) {
        const first = !st.layersSeen[layer];
        st.layersSeen[layer] = true;
        this.layerEv.layer = layerOfRow(y);
        this.layerEv.first = first;
        ctx.bus.emit('layer:entered', this.layerEv);
      }
    }
  }

  reset(): void {
    this.lastRow = Number.NaN;
    this.lastLayer = -2;
  }
}
