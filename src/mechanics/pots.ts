/**
 * Lane B (Roadmap Phase 3: lane G twist hook). Clay: Buried pots (SPEC §3.1). Breaking a pot
 * bursts into coins worth ~10 ore of the layer (BALANCE.mechanics.pot.oreEquivalent x the expected
 * value of one ore there). Coins go straight to the counter (economy.addCoins 'pot'), never into the
 * backpack.
 * potLuck field twist (src/content/twists.ts): pots pay potMult times as much, and below Clay a
 * plain dig break (no ore, no special) bursts like a stray pot with strayPotChance (runtime only:
 * nothing is placed in the world).
 */
import { twistFx } from '../content/twists';
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { depthOfRow } from '../core/field';
import { LAYER, RARITY, SPECIAL, type LayerId, type RarityId } from '../core/ids';

/**
 * Expected value of one ore generated in `layer` at row y, valued by the economy (layer mult,
 * permanent multipliers and the 2x Ore boost included; no mutation, no Gold Rush).
 */
export function expectedOreValue(ctx: Ctx, layer: LayerId, y: number): number {
  const b = ctx.balance;
  const w = b.rarity.weightsByLayer[layer];
  let total = 0;
  let acc = 0;
  for (let r = 0; r < w.length; r++) {
    let wr = w[r];
    if (r === RARITY.Secret && depthOfRow(y) < b.rarity.secretMinDepth) wr = 0;
    if (!(wr > 0)) continue;
    total += wr;
    acc += wr * ctx.economy.oreValue(r as RarityId, layer, 0, false);
  }
  return total > 0 ? acc / total : 0;
}

/** Coins one pot pays at (layer, y). Always at least 1. */
export function potCoins(ctx: Ctx, layer: LayerId, y: number): number {
  const v = ctx.balance.mechanics.pot.oreEquivalent * expectedOreValue(ctx, layer, y) * twistFx(ctx.state).potMult;
  return Math.max(1, Math.round(v));
}

export class Pots {
  private readonly ev: GameEvents['pot:burst'] = { x: 0, y: 0, coins: 0 };

  constructor(private readonly ctx: Ctx) {
    // potLuck: stray pots in the deeper layers. Dig breaks only; the payload is pooled, read it now.
    ctx.bus.on('block:broken', (c) => {
      if (c.cause !== 'dig' || c.special !== SPECIAL.None || c.ore >= 0 || c.layer <= LAYER.Clay) return;
      const chance = twistFx(ctx.state).strayPotChance;
      if (chance > 0 && ctx.rng.next() < chance) this.burst(c.x, c.y, c.layer);
    });
  }

  burst(x: number, y: number, layer: LayerId): number {
    const coins = potCoins(this.ctx, layer, y);
    this.ctx.economy.addCoins(coins, 'pot', x, y);
    this.ev.x = x;
    this.ev.y = y;
    this.ev.coins = coins;
    this.ctx.bus.emit('pot:burst', this.ev);
    return coins;
  }
}
