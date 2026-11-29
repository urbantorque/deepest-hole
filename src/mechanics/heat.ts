/**
 * Lane B. Magma: Heat (SPEC §3.1).
 *  - Fills while the miner digs in Magma: gainPerDigS x economy.heatGainMult() per second
 *    (Cooling Suit + Cooler pets slow it).
 *  - At full ('heat:full') dig speed halves (slowMult) until heat cools below coolBelow.
 *  - Drains at the surface (surfaceDrainPerS), near a blue frost geode (drainPerS, within
 *    LANE_B_TUNING.frostDrainRange cells) and anywhere outside Magma (drainPerS). Breaking a frost
 *    geode resets it to 0. 'heat:cooled' fires when heat reaches 0 (by surface/drain) and on frost.
 *  - heat01()/heatSlowed() read 0/false outside Magma (the bar only shows there).
 */
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { EPS } from './common';

export class Heat {
  private heat = 0;
  private slowed = false;
  private inMagma = false;
  private readonly fullEv: GameEvents['heat:full'] = {};
  private readonly cooledEv: GameEvents['heat:cooled'] = { by: 'drain' };

  constructor(
    private readonly ctx: Ctx,
    private readonly onFirstHeat: () => void,
  ) {}

  /**
   * One fixed step.
   * @param inMagma player stands in a Magma row (underground, not riding)
   * @param atSurface player is at the surface
   * @param digging player is digging this step
   * @param nearFrost a frost geode is within range
   */
  update(dt: number, inMagma: boolean, atSurface: boolean, digging: boolean, nearFrost: boolean): void {
    const h = this.ctx.balance.mechanics.heat;
    this.inMagma = inMagma;
    const before = this.heat;
    let by: 'surface' | 'drain' = 'drain';
    if (atSurface) {
      this.heat -= h.surfaceDrainPerS * dt;
      by = 'surface';
    } else if (inMagma) {
      if (digging) this.heat += h.gainPerDigS * this.gainMult() * dt;
      if (nearFrost) this.heat -= h.drainPerS * dt;
    } else {
      this.heat -= h.drainPerS * dt;
    }
    if (this.heat < 0) this.heat = 0;
    if (this.heat > 1) this.heat = 1;

    if (before <= 0 && this.heat > 0 && inMagma) this.onFirstHeat();
    if (!this.slowed && this.heat >= 1 - EPS) {
      this.heat = 1;
      this.slowed = true;
      this.ctx.bus.emit('heat:full', this.fullEv);
    } else if (this.slowed && this.heat < h.coolBelow) {
      this.slowed = false;
    }
    if (before > 0 && this.heat <= 0) {
      this.slowed = false;
      this.cooledEv.by = by;
      this.ctx.bus.emit('heat:cooled', this.cooledEv);
    }
  }

  private gainMult(): number {
    const m = this.ctx.economy.heatGainMult();
    return Number.isFinite(m) && m >= 0 ? m : 1;
  }

  /** A frost geode was broken: heat resets to 0. */
  frost(): void {
    this.heat = 0;
    this.slowed = false;
    this.cooledEv.by = 'frost';
    this.ctx.bus.emit('heat:cooled', this.cooledEv);
  }

  /** Raw heat regardless of layer (tests/debug). */
  raw(): number {
    return this.heat;
  }

  value01(): number {
    return this.inMagma ? this.heat : 0;
  }

  isSlowed(): boolean {
    return this.inMagma && this.slowed;
  }

  mult(): number {
    return this.isSlowed() ? this.ctx.balance.mechanics.heat.slowMult : 1;
  }

  reset(): void {
    this.heat = 0;
    this.slowed = false;
    this.inMagma = false;
  }
}
