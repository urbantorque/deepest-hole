/**
 * Lane B. First appearance of each signature mechanic (SPEC §3, §13): 'mechanic:first' fires once
 * ever (state.mechanicsSeen, saved) when
 *  - worm / pot / fault / gas / crystal: such a block first comes within the lamp radius
 *    (economy.lampRadius() + crystal lamp bonus, Euclidean) of the miner, or is broken;
 *  - heat: the miner first heats up in Magma;
 *  - void: the miner first enters the Void.
 * UI shows the one-line hint, the Inspector comments.
 */
import type { Ctx } from '../core/context';
import { emptyCell } from '../core/contracts';
import type { GameEvents } from '../core/events';
import { DIG_MAX_X, DIG_MIN_X, layerOfRow } from '../core/field';
import { MECHANIC_OF_LAYER, SPECIAL, type MechanicId, type SpecialId } from '../core/ids';
import { LANE_B_TUNING } from './common';

/** Block-borne mechanics, by the layer that has them (Topsoil..Crystal). */
const BLOCK_MECHANIC_LAYERS = 5;

function mechanicOfSpecial(s: SpecialId): MechanicId | null {
  switch (s) {
    case SPECIAL.Worm:
      return 'worm';
    case SPECIAL.Pot:
      return 'pot';
    case SPECIAL.Fault:
      return 'fault';
    case SPECIAL.Gas:
      return 'gas';
    case SPECIAL.Crystal:
      return 'crystal';
    default:
      return null;
  }
}

export class MechanicFirsts {
  private cursor = -1;
  private readonly cell = emptyCell();
  private readonly ev: GameEvents['mechanic:first'] = { mechanic: 'worm' };

  constructor(private readonly ctx: Ctx) {}

  seen(id: MechanicId): boolean {
    return this.ctx.state.mechanicsSeen[id] === true;
  }

  /** Mark a mechanic as seen; emits 'mechanic:first' the first time ever. */
  mark(id: MechanicId): void {
    const seen = this.ctx.state.mechanicsSeen;
    if (seen[id]) return;
    seen[id] = true;
    this.ev.mechanic = id;
    this.ctx.bus.emit('mechanic:first', this.ev);
  }

  /**
   * Incremental lamp-radius scan around the miner: a few rows per fixed step (bounded cost, no
   * spikes), cycling through the window. Idle once every mechanic in range has been seen.
   */
  update(px: number, py: number, radius: number): void {
    if (!(radius > 0)) return;
    const r = Math.ceil(radius);
    const y0 = Math.max(0, py - r);
    const y1 = py + r;
    if (y1 < 0 || !this.anyUnseen(y0, y1)) return;
    if (this.cursor < y0 || this.cursor > y1) this.cursor = y0;
    const r2 = radius * radius;
    for (let k = 0; k < LANE_B_TUNING.firstScanRowsPerStep; k++) {
      this.scanRow(this.cursor, px, py, r2);
      this.cursor = this.cursor >= y1 ? y0 : this.cursor + 1;
    }
  }

  /** Full scan now (tests / debug). */
  scan(px: number, py: number, radius: number): void {
    if (!(radius > 0)) return;
    const r = Math.ceil(radius);
    const y0 = Math.max(0, py - r);
    const y1 = py + r;
    if (y1 < 0 || !this.anyUnseen(y0, y1)) return;
    const r2 = radius * radius;
    for (let y = y0; y <= y1; y++) this.scanRow(y, px, py, r2);
  }

  /** Any unseen block mechanic in the layers rows y0..y1 touch? */
  private anyUnseen(y0: number, y1: number): boolean {
    const l0 = layerOfRow(y0);
    const l1 = layerOfRow(y1);
    for (let l = l0; l <= l1 && l < BLOCK_MECHANIC_LAYERS; l++) if (!this.seen(MECHANIC_OF_LAYER[l])) return true;
    return false;
  }

  private scanRow(y: number, px: number, py: number, r2: number): void {
    const world = this.ctx.world;
    const dy = y - py;
    for (let x = DIG_MIN_X; x <= DIG_MAX_X; x++) {
      const dx = x - px;
      if (dx * dx + dy * dy > r2) continue;
      if (!world.isSolid(x, y)) continue;
      const m = mechanicOfSpecial(world.getCell(x, y, this.cell).special);
      if (m && !this.seen(m)) this.mark(m);
    }
  }

  reset(): void {
    this.cursor = -1;
  }
}
