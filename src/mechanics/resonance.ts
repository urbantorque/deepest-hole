/**
 * Lane B. Crystal Caverns: Resonance combos (SPEC §3.1). The economy calls onCrystalBroken(color)
 * exactly once per crystal break. Same colour within 4 s of the previous crystal builds the combo:
 * 1st crystal x1, 2nd x2, 3rd x3, 4th x4, 5th and later x5 (cap). A different colour starts a new
 * combo; 4 s without a crystal ends it. 'combo' fires on every crystal (step 1 = x1, so audio can
 * start its rising phrase; UI shows the counter from step 2); 'combo:end' fires when a combo of
 * x2+ ends. Standing next to a crystal cluster adds +2 lamp radius.
 */
import type { ComboView } from '../core/contracts';
import type { Ctx } from '../core/context';
import type { GameEvents } from '../core/events';
import { DIG_MAX_X, DIG_MIN_X } from '../core/field';
import { LAYER, SPECIAL } from '../core/ids';
import { emptyCell } from '../core/contracts';
import { EPS } from './common';

export class Resonance {
  private count = 0;
  private color = -1;
  private lastAt = -Infinity;
  private readonly view: ComboView = { mult: 1, count: 0, color: -1, timeLeft: 0 };
  private readonly comboEv: GameEvents['combo'] = { color: 0, mult: 1, step: 0 };
  private readonly endEv: GameEvents['combo:end'] = { mult: 1 };

  constructor(private readonly ctx: Ctx) {}

  private multOf(count: number): number {
    const max = this.ctx.balance.mechanics.crystal.maxMult;
    return count < 1 ? 1 : count > max ? max : count;
  }

  onCrystal(color: number): number {
    const now = this.ctx.clock.gameS;
    const windowS = this.ctx.balance.mechanics.crystal.comboWindowS;
    if (this.count > 0 && color === this.color && now - this.lastAt <= windowS + EPS) {
      this.count++;
    } else {
      this.end();
      this.count = 1;
      this.color = color;
    }
    this.lastAt = now;
    const mult = this.multOf(this.count);
    this.comboEv.color = color;
    this.comboEv.mult = mult;
    this.comboEv.step = this.count;
    this.ctx.bus.emit('combo', this.comboEv);
    return mult;
  }

  /** End the current combo (emits combo:end if it reached x2). */
  private end(): void {
    if (this.count >= 2) {
      this.endEv.mult = this.multOf(this.count);
      this.ctx.bus.emit('combo:end', this.endEv);
    }
    this.count = 0;
    this.color = -1;
    this.lastAt = -Infinity;
  }

  update(): void {
    if (this.count === 0) return;
    const windowS = this.ctx.balance.mechanics.crystal.comboWindowS;
    if (this.ctx.clock.gameS - this.lastAt > windowS + EPS) this.end();
  }

  combo(): ComboView {
    const v = this.view;
    v.count = this.count;
    v.mult = this.multOf(this.count);
    v.color = this.color;
    const left = this.count > 0 ? this.ctx.balance.mechanics.crystal.comboWindowS - (this.ctx.clock.gameS - this.lastAt) : 0;
    v.timeLeft = left > 0 ? left : 0;
    return v;
  }

  reset(): void {
    this.count = 0;
    this.color = -1;
    this.lastAt = -Infinity;
  }
}

/** +lampBonus while the player stands next to (8-neighbourhood, nearRadius) a crystal cluster. */
export class CrystalGlow {
  private bonus = 0;
  private readonly cell = emptyCell();

  constructor(private readonly ctx: Ctx) {}

  value(): number {
    return this.bonus;
  }

  /** Recompute from the player's cell. */
  refresh(px: number, py: number, layer: number): void {
    const c = this.ctx.balance.mechanics.crystal;
    this.bonus = 0;
    if (layer !== LAYER.Crystal || py < 0) return;
    const r = c.nearRadius;
    const world = this.ctx.world;
    for (let dy = -r; dy <= r; dy++) {
      const y = py + dy;
      if (y < 0) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (dx === 0 && dy === 0) continue;
        const x = px + dx;
        if (x < DIG_MIN_X || x > DIG_MAX_X) continue;
        if (!world.isSolid(x, y)) continue;
        if (world.getCell(x, y, this.cell).special === SPECIAL.Crystal) {
          this.bonus = c.lampBonus;
          return;
        }
      }
    }
  }

  reset(): void {
    this.bonus = 0;
  }
}
