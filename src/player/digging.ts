/**
 * Lane B. Digging (SPEC §2, ARCHITECTURE §5 "Dig").
 *  - Break time = blockHP / (digPower x mechanics.digSpeedMult()), floored at BALANCE.dig.minBreakS.
 *    Damage accumulates per fixed step (progress += dt / breakTime), so a block of HP h at power p
 *    breaks after exactly max(minBreakS, h / p) seconds of holding.
 *  - Releasing (or switching target) keeps the partial damage on that block for
 *    BALANCE.dig.partialKeepS seconds since its last hit; after that it starts from zero.
 *  - Phase blocks are skipped while phased ('phase:blocked' once per blocked spell, no damage).
 *  - 'block:hit' fires on first contact and every PLAYER_TUNING.hitIntervalS while holding;
 *    the break itself goes through world.breakCell(x, y, 'dig').
 * Zero allocation: fixed damage memory, reused payloads and scratch cell.
 */
import type { Ctx } from '../core/context';
import { emptyCell } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { SPECIAL, type LayerId } from '../core/ids';
import { minToolOf } from '../economy/rhythm';
import { PLAYER_TUNING } from './tuning';

const EPS = 1e-6;
const MEMORY = 4;

interface Damage {
  x: number;
  y: number;
  progress: number;
  /** Game time of the last hit (or -Infinity when free). */
  lastS: number;
}

export const DIG_BROKEN = 1;
export const DIG_PROGRESS = 0;
export const DIG_INVALID = -1;

export class Digger {
  /** Exposed as PlayerApi.digTarget while digging. */
  readonly target = { x: 0, y: 0, progress: 0 };
  /** True if a dig landed this step (cleared by release()). */
  digging = false;

  private cur: Damage | null = null;
  private readonly mem: Damage[] = [];
  private hp = 1;
  private layer: LayerId = 0;
  private hitTimer = 0;
  private phasedNow = false;
  private readonly cell = emptyCell();
  private readonly hitEv: GameEvents['block:hit'] = { x: 0, y: 0, layer: 0, progress: 0, hp: 0 };
  private readonly phaseEv: GameEvents['phase:blocked'] = { x: 0, y: 0 };
  private readonly gatedEv: GameEvents['dig:gated'] = { x: 0, y: 0, layer: 0, needTier: 0, mult: 1 };

  constructor(private readonly ctx: Ctx) {
    for (let i = 0; i < MEMORY; i++) this.mem.push({ x: 0, y: 0, progress: 0, lastS: -Infinity });
  }

  /** Seconds a block of `hp` takes at the current power/multiplier. */
  breakTime(hp: number): number {
    const power = this.ctx.economy.digPower();
    const mult = this.ctx.mechanics.digSpeedMult();
    const p = (Number.isFinite(power) && power > 0 ? power : 1) * (Number.isFinite(mult) && mult > 0 ? mult : 1);
    const t = hp / p;
    const min = this.ctx.balance.dig.minBreakS;
    return t > min ? t : min;
  }

  /** Remembered damage 0..1 on (x, y) right now (0 if none or expired). */
  damageAt(x: number, y: number): number {
    const now = this.ctx.clock.gameS;
    const keep = this.ctx.balance.dig.partialKeepS;
    for (let i = 0; i < MEMORY; i++) {
      const m = this.mem[i];
      if (m.x === x && m.y === y && now - m.lastS <= keep + EPS) return m.progress;
    }
    return 0;
  }

  /**
   * PlayerApi.damaged: every remembered, unexpired, still-solid partially-dug cell (the current
   * target included), written into `out` (up to its length). Returns the count. Zero allocation.
   */
  damaged(out: { x: number; y: number; progress: number }[]): number {
    const now = this.ctx.clock.gameS;
    const keep = this.ctx.balance.dig.partialKeepS;
    let n = 0;
    for (let i = 0; i < MEMORY && n < out.length; i++) {
      const m = this.mem[i];
      if (m.lastS === -Infinity || m.progress <= 0 || now - m.lastS > keep + EPS) continue;
      if (!this.ctx.world.isSolid(m.x, m.y)) continue;
      const o = out[n++];
      o.x = m.x;
      o.y = m.y;
      o.progress = m.progress;
    }
    return n;
  }

  private lookup(x: number, y: number, now: number): Damage {
    const keep = this.ctx.balance.dig.partialKeepS;
    let oldest = this.mem[0];
    for (let i = 0; i < MEMORY; i++) {
      const m = this.mem[i];
      if (m.x === x && m.y === y && m.lastS !== -Infinity) {
        if (now - m.lastS > keep + EPS) m.progress = 0;
        return m;
      }
      if (m.lastS < oldest.lastS) oldest = m;
    }
    oldest.x = x;
    oldest.y = y;
    oldest.progress = 0;
    oldest.lastS = now;
    return oldest;
  }

  private forget(m: Damage): void {
    m.progress = 0;
    m.lastS = -Infinity;
  }

  /**
   * Dig (x, y) for dt seconds. Returns DIG_BROKEN when the block broke this step, DIG_PROGRESS
   * while damaging (or blocked by phasing), DIG_INVALID if the cell cannot be dug.
   */
  dig(x: number, y: number, dt: number): number {
    const ctx = this.ctx;
    const world = ctx.world;
    const now = ctx.clock.gameS;
    const sameTarget = this.cur !== null && this.cur.x === x && this.cur.y === y;
    if (!sameTarget || !this.digging) {
      const c = world.getCell(x, y, this.cell);
      if (!c.solid || !c.diggable || c.special === SPECIAL.Bedrock) {
        this.release();
        return DIG_INVALID;
      }
      this.cur = this.lookup(x, y, now);
      this.hp = c.hp > 0 ? c.hp : 1;
      this.layer = c.layer;
      // Roadmap Phase 2 tool gate: rock that needs a better tool takes gateMult x longer; say so once
      // per target block (UI shows the hint, the Inspector may comment).
      const gate = ctx.economy.gateMult(c.layer);
      if (gate > 1) {
        this.hp *= gate;
        const g = this.gatedEv;
        g.x = x;
        g.y = y;
        g.layer = c.layer;
        g.needTier = minToolOf(ctx.balance, c.layer);
        g.mult = gate;
        ctx.bus.emit('dig:gated', g);
      }
      this.hitTimer = 0;
      if (!sameTarget) this.phasedNow = false;
    } else if (!world.isSolid(x, y)) {
      // Broken under us (chain, blast, pet).
      if (this.cur) this.forget(this.cur);
      this.cur = null;
      this.release();
      return DIG_INVALID;
    }
    const cur = this.cur as Damage;
    this.digging = true;
    this.target.x = x;
    this.target.y = y;

    if (ctx.mechanics.isPhased(x, y)) {
      cur.lastS = now;
      this.target.progress = cur.progress;
      if (!this.phasedNow) {
        this.phasedNow = true;
        this.phaseEv.x = x;
        this.phaseEv.y = y;
        ctx.bus.emit('phase:blocked', this.phaseEv);
      }
      return DIG_PROGRESS;
    }
    this.phasedNow = false;

    cur.progress += dt / this.breakTime(this.hp);
    cur.lastS = now;
    if (cur.progress >= 1 - 1e-9) {
      this.forget(cur);
      this.cur = null;
      this.digging = false;
      this.target.progress = 1;
      return world.breakCell(x, y, 'dig') ? DIG_BROKEN : DIG_INVALID;
    }
    this.target.progress = cur.progress;
    this.hitTimer -= dt;
    if (this.hitTimer <= EPS) {
      this.hitTimer += PLAYER_TUNING.hitIntervalS;
      if (this.hitTimer < 0) this.hitTimer = PLAYER_TUNING.hitIntervalS;
      const ev = this.hitEv;
      ev.x = x;
      ev.y = y;
      ev.layer = this.layer;
      ev.progress = cur.progress;
      ev.hp = this.hp;
      ctx.bus.emit('block:hit', ev);
    }
    return DIG_PROGRESS;
  }

  /** Stop digging (damage stays remembered for partialKeepS). */
  release(): void {
    this.digging = false;
  }

  /** Forget everything (teleport, state reload). */
  reset(): void {
    this.digging = false;
    this.cur = null;
    this.phasedNow = false;
    for (let i = 0; i < MEMORY; i++) this.forget(this.mem[i]);
  }
}
