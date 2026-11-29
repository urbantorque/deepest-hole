/**
 * Lane B. Topsoil: Worms (SPEC §3.1). Breaking a worm block gives "Worm Boost": +50% dig speed
 * for exactly 5 s. Breaking another worm while boosted refreshes the timer (no stacking).
 */
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { EPS } from './common';

export class WormBoost {
  private until = -Infinity;
  private readonly ev: GameEvents['worm:boost'] = { x: 0, y: 0, durationS: 0 };

  constructor(private readonly ctx: Ctx) {}

  trigger(x: number, y: number): void {
    const d = this.ctx.balance.mechanics.worm.durationS;
    this.until = this.ctx.clock.gameS + d;
    this.ev.x = x;
    this.ev.y = y;
    this.ev.durationS = d;
    this.ctx.bus.emit('worm:boost', this.ev);
  }

  /** Seconds of boost left (0 when inactive). */
  left(): number {
    const l = this.until - this.ctx.clock.gameS;
    return l > EPS ? l : 0;
  }

  active(): boolean {
    return this.until - this.ctx.clock.gameS > EPS;
  }

  /** Dig-speed multiplier from the boost (1.5 while active, else 1). */
  mult(): number {
    return this.active() ? 1 + this.ctx.balance.mechanics.worm.digSpeedBonus : 1;
  }

  reset(): void {
    this.until = -Infinity;
  }
}
