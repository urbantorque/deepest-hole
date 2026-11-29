/**
 * Lane E. happytime() gate (SPEC §14): the platform call fires once ever per reason (first Mythic
 * ore, first fossil set, first rebirth, first Mother Lode win). Emitters raise 'happytime'; this
 * listener checks and sets state.happy, then calls Platform.happytime() and asks for a save.
 */
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';

export function createHappytime(ctx: Ctx): () => void {
  const saveEv: GameEvents['save:request'] = { reason: 'happytime' };
  return ctx.bus.on('happytime', (p) => {
    const happy = ctx.state.happy;
    if (!happy || !(p.reason in happy) || happy[p.reason]) return;
    happy[p.reason] = true;
    try {
      ctx.platform.happytime();
    } catch (err) {
      console.warn('[happytime] platform call failed', err);
    }
    ctx.bus.emit('save:request', saveEv);
  });
}
