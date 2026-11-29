/**
 * Lane B. Grid movement with smooth interpolation (SPEC §2): the miner occupies one cell and
 * slides between cells at a fixed speed (cells/s). No physics engine. A move that finishes mid-step
 * hands its leftover time to the next move, so falls and walks stay smooth across cells.
 */
const DONE_EPS = 1e-9;

export class Mover {
  fromX = 0;
  fromY = 0;
  toX = 0;
  toY = 0;
  /** 0..1 progress of the current move. */
  p = 1;
  speed = 0;
  moving = false;

  /** Continuous position (cell units) right now. */
  get posX(): number {
    return this.moving ? this.fromX + (this.toX - this.fromX) * this.p : this.toX;
  }
  get posY(): number {
    return this.moving ? this.fromY + (this.toY - this.fromY) * this.p : this.toY;
  }

  snap(x: number, y: number): void {
    this.fromX = this.toX = x;
    this.fromY = this.toY = y;
    this.p = 1;
    this.moving = false;
  }

  /**
   * Start moving from the current cell to (tx, ty) at `speed` cells/s and immediately spend
   * `budgetS` seconds on it. Returns leftover seconds if the move already finished, else -1.
   */
  start(tx: number, ty: number, speed: number, budgetS: number): number {
    this.fromX = this.toX;
    this.fromY = this.toY;
    this.toX = tx;
    this.toY = ty;
    this.speed = speed > 0 ? speed : 1;
    this.p = 0;
    this.moving = true;
    return budgetS > 0 ? this.step(budgetS) : -1;
  }

  /** Advance by dt seconds. Returns leftover seconds when the move completes, -1 while still moving. */
  step(dt: number): number {
    if (!this.moving) return dt;
    this.p += this.speed * dt;
    if (this.p >= 1 - DONE_EPS) {
      const rest = (this.p - 1) / this.speed;
      this.p = 1;
      this.moving = false;
      this.fromX = this.toX;
      this.fromY = this.toY;
      return rest > 0 ? rest : 0;
    }
    return -1;
  }
}
