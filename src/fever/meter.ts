/**
 * Roadmap Phase 7: the Dig Fever meter, pure (no bus, no DOM), shared by the game (src/fever/fever.ts)
 * and the pacing sim (tools/sim.ts), so both fill and fire it by the same rules (BALANCE.fever).
 *
 * Points: `pts` counts up to BALANCE.fever.full. It fills while a dig lands (digPerS per second)
 * and jumps on what the player breaks (breakPts, sidePts, orePts + orePerRarity x rarity, mechPts,
 * comboPts x step), every gain times the fill rate (1 + the Digger pets' bonus). It does not fill
 * while full, while the Fever burns, or before it is unlocked.
 *
 * Firing: fire() when full starts the Fever: `left` seconds of BALANCE.fever.durationS, during which
 * the meter reads the time left. When it runs out the meter is empty again.
 */
import type { Balance } from '../config/balance';

export type FeverGain = 'dig' | 'side' | 'mech';

export class FeverMeter {
  /** Points, 0..full. */
  pts = 0;
  /** Seconds of Fever left (0 = not burning). */
  left = 0;
  /** Fill-rate multiplier (1 + the Digger pets' bonus), set by the owner each step. */
  rate = 1;
  /** Fevers fired since this meter was made (the sim counts them; the game keeps stats.fevers). */
  fired = 0;

  constructor(private readonly b: Balance) {}

  get full(): boolean {
    return this.pts >= this.b.fever.full;
  }

  get active(): boolean {
    return this.left > 0;
  }

  /** 0..1: the fill, or while burning, the share of the Fever left. */
  get level01(): number {
    const f = this.b.fever;
    if (this.left > 0) return f.durationS > 0 ? Math.min(1, this.left / f.durationS) : 0;
    return f.full > 0 ? Math.min(1, Math.max(0, this.pts / f.full)) : 0;
  }

  /** Add `pts` (times the fill rate). Returns true when this gain filled the meter. */
  add(pts: number): boolean {
    if (this.left > 0 || !(pts > 0)) return false;
    const full = this.b.fever.full;
    if (this.pts >= full) return false;
    this.pts = Math.min(full, this.pts + pts * (this.rate > 0 ? this.rate : 1));
    return this.pts >= full;
  }

  /** `dt` seconds of digging (a dig landed this step). */
  digging(dt: number): boolean {
    return this.add(dt * this.b.fever.digPerS);
  }

  /**
   * A cell broke: `gain` 'dig' = a block the player dug, 'side' = a cell a chain, blast or the
   * Fever's crack cleared, 'mech' = a worm, pot, fault chain or gas pocket set off (on top of the
   * break itself). ore = the cell's ore rarity collected, or -1.
   */
  broke(gain: FeverGain, ore: number): boolean {
    const f = this.b.fever;
    let p = gain === 'dig' ? f.breakPts : gain === 'side' ? f.sidePts : f.mechPts;
    if (ore >= 0) p += f.orePts + f.orePerRarity * ore;
    return this.add(p);
  }

  /** A Crystal combo reached `step` (2 = x2...). */
  combo(step: number): boolean {
    return this.add(this.b.fever.comboPts * Math.max(1, step));
  }

  /** Start the Fever if the meter is full. Returns true if it started. */
  fire(): boolean {
    if (this.left > 0 || this.pts < this.b.fever.full) return false;
    this.pts = 0;
    this.left = this.b.fever.durationS;
    this.fired++;
    return true;
  }

  /** Burn `dt` seconds of Fever. Returns true when the Fever ended in this tick. */
  tick(dt: number): boolean {
    if (this.left <= 0) return false;
    this.left -= dt;
    if (this.left > 0) return false;
    this.left = 0;
    return true;
  }

  /** Forget a burning Fever and set the points (load, rebirth, debug). */
  reset(pts = 0): void {
    this.left = 0;
    this.pts = Math.max(0, Math.min(this.b.fever.full, pts));
  }
}

/** The Digger pets' fill-rate multiplier for a total Digger strength. */
export function feverRate(b: Balance, diggerStrength: number): number {
  const f = b.fever;
  const bonus = Math.min(f.maxPetBonus, f.petPerStrength * Math.max(0, diggerStrength));
  return 1 + bonus;
}
