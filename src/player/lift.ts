/**
 * Lane B. Lift ride state (SPEC §5). The cage comes to the miner instantly, then rides to the
 * surface (or back down) over `durationS` (economy.rideSeconds, capped at BALANCE.lift.maxRideS).
 * Progress is linear in time; the cage position is eased (smoothstep) so it starts and stops
 * gently. The controller owns what happens on arrival.
 */
import type { LiftView } from '../core/contracts';
import { SURFACE_Y } from '../core/field';

/** World-space y of the centre of row `row` (cell centre convention, ARCHITECTURE §2). */
export function rowToWorldY(row: number): number {
  return -(row + 0.5);
}

const SURFACE_WORLD_Y = rowToWorldY(SURFACE_Y);

export class LiftRide {
  readonly view: LiftView = { state: 'none', t: 0, durationS: 0, cageY: SURFACE_WORLD_Y, remainingS: 0 };
  fromRow = SURFACE_Y;
  toRow = SURFACE_Y;

  get riding(): boolean {
    return this.view.state !== 'none';
  }

  begin(dir: 'up' | 'down', fromRow: number, toRow: number, durationS: number): void {
    this.fromRow = fromRow;
    this.toRow = toRow;
    const v = this.view;
    v.state = dir;
    v.t = 0;
    v.durationS = durationS > 0 ? durationS : 0;
    v.remainingS = v.durationS;
    v.cageY = rowToWorldY(fromRow);
  }

  /** Advance the ride; returns true when it has arrived. */
  step(dt: number): boolean {
    const v = this.view;
    if (v.state === 'none') return false;
    if (v.durationS <= 0) v.t = 1;
    else v.t += dt / v.durationS;
    if (v.t >= 1 - 1e-9) {
      v.t = 1;
      v.remainingS = 0;
      v.cageY = rowToWorldY(this.toRow);
      return true;
    }
    v.remainingS = v.durationS * (1 - v.t);
    v.cageY = rowToWorldY(this.rowF());
    return false;
  }

  /** Continuous cage row (eased). */
  rowF(): number {
    const t = this.view.t;
    const e = t * t * (3 - 2 * t);
    return this.fromRow + (this.toRow - this.fromRow) * e;
  }

  /** Ride over: the cage waits at the surface again. */
  end(): void {
    const v = this.view;
    v.state = 'none';
    v.t = 0;
    v.durationS = 0;
    v.remainingS = 0;
    v.cageY = SURFACE_WORLD_Y;
  }
}
