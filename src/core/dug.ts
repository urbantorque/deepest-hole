/**
 * Per-row 9-bit masks over the diggable area (SPEC §17). Lead-owned.
 * Used for: dug cells (`state.dug`) and ore pulled out without breaking (`state.oreTaken`).
 * Bit c (0..8) of row y <-> column DIG_MIN_X + c.
 */
import { DIG_COLS, DIG_MIN_X } from './field';

export class RowMask {
  private rows: Uint16Array;
  /** Highest row index that has ever had a bit set (+1). */
  private used = 0;

  constructor(initialRows = 256) {
    this.rows = new Uint16Array(initialRows);
  }

  get length(): number {
    return this.used;
  }

  private ensure(y: number): void {
    if (y < this.rows.length) return;
    let n = this.rows.length;
    while (n <= y) n *= 2;
    const next = new Uint16Array(n);
    next.set(this.rows);
    this.rows = next;
  }

  /** x is a world column (DIG_MIN_X..DIG_MAX_X). Out of range -> false. */
  get(x: number, y: number): boolean {
    const c = x - DIG_MIN_X;
    if (y < 0 || c < 0 || c >= DIG_COLS || y >= this.rows.length) return false;
    return (this.rows[y] & (1 << c)) !== 0;
  }

  set(x: number, y: number, on = true): void {
    const c = x - DIG_MIN_X;
    if (y < 0 || c < 0 || c >= DIG_COLS) return;
    this.ensure(y);
    if (on) {
      this.rows[y] |= 1 << c;
      if (y + 1 > this.used) this.used = y + 1;
    } else this.rows[y] &= ~(1 << c);
  }

  rowMask(y: number): number {
    return y >= 0 && y < this.rows.length ? this.rows[y] : 0;
  }

  setRowMask(y: number, mask: number): void {
    if (y < 0) return;
    this.ensure(y);
    this.rows[y] = mask & ((1 << DIG_COLS) - 1);
    if (mask && y + 1 > this.used) this.used = y + 1;
  }

  clear(): void {
    this.rows.fill(0);
    this.used = 0;
  }

  /** Dense copy of rows [0, length). */
  toArray(): number[] {
    return Array.from(this.rows.subarray(0, this.used));
  }

  static fromArray(arr: ArrayLike<number>): RowMask {
    const m = new RowMask(Math.max(256, arr.length + 1));
    for (let y = 0; y < arr.length; y++) if (arr[y]) m.setRowMask(y, arr[y]);
    return m;
  }

  /** Count of set bits (tests/debug). */
  count(): number {
    let n = 0;
    for (let y = 0; y < this.used; y++) {
      let v = this.rows[y];
      while (v) {
        v &= v - 1;
        n++;
      }
    }
    return n;
  }
}
