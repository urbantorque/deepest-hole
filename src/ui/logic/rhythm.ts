/**
 * Lane U2, Roadmap Phase 2 "Rhythm": pure logic for the backpack overflow and the tool gate (the
 * DOM side is hud.ts, hints.ts and ui.ts). No DOM, no allocation on the hot paths.
 *
 *  - Backpack state: 'room' (under capacity), 'full' (full with no overflow yet: the first trip,
 *    ore is lost), 'overflow' (full, extra ore goes in the overflow at half value) and
 *    'overflowFull' (the overflow is full too: ore is lost).
 *  - Trip hints: once the overflow is open, a full backpack shows a calm note once per trip; a
 *    full overflow shows the urgent "ride up" hint under the lift button for OVERFLOW_HINT_S, until
 *    the lift is called, the miner reaches the surface or ore stops being lost.
 *  - Gate notes: a 'dig:gated' block shows its note the first time per layer per session, then at
 *    most once every GATE_NOTE_GAP_S.
 */

/** Seconds the urgent "Overflow full" hint stays under the lift button. */
export const OVERFLOW_HINT_S = 10;
/** A repeated tool-gate note waits at least this long after the last one shown (seconds). */
export const GATE_NOTE_GAP_S = 60;

export type PackState = 'room' | 'full' | 'overflow' | 'overflowFull';

/** What the backpack bar shows for `count`/`cap` main ore and `extra`/`ocap` overflow ore. */
export function packState(count: number, cap: number, extra: number, ocap: number): PackState {
  if (!(cap > 0) || count < cap) return 'room';
  if (!(ocap > 0)) return 'full';
  return extra >= ocap ? 'overflowFull' : 'overflow';
}

/** New ore would be lost right now (the lift button pulses only then). */
export function oreLosing(count: number, cap: number, extra: number, ocap: number): boolean {
  const s = packState(count, cap, extra, ocap);
  return s === 'full' || s === 'overflowFull';
}

export interface TripHintInput {
  atSurface: boolean;
  /** A full panel (cave-in, hatch) is open: the timer waits. */
  panelOpen: boolean;
  /** New ore would be lost now (oreLosing). */
  losing: boolean;
}

/** The calm overflow note (once per trip) and the urgent "Overflow full" hint. */
export class TripHints {
  private calmShown = false;
  private urgentLeft = 0;

  /** The main backpack filled up. True when the calm note should show now (once per trip). */
  onBackpackFull(overflowOpen: boolean): boolean {
    if (!overflowOpen || this.calmShown) return false;
    this.calmShown = true;
    return true;
  }

  /** 'overflow:full': the urgent hint starts. */
  onOverflowFull(): void {
    this.urgentLeft = OVERFLOW_HINT_S;
  }

  onLiftCalled(): void {
    this.urgentLeft = 0;
  }

  /** A new trip (the miner left the surface) or a fresh field: both hints may show again. */
  newTrip(): void {
    this.calmShown = false;
    this.urgentLeft = 0;
  }

  /** The urgent hint is up (the view still hides it during a ride or behind a panel). */
  get urgent(): boolean {
    return this.urgentLeft > 0;
  }

  update(dt: number, inp: TripHintInput): void {
    if (this.urgentLeft <= 0) return;
    if (inp.atSurface || !inp.losing) {
      this.urgentLeft = 0;
      return;
    }
    if (!inp.panelOpen && dt > 0) this.urgentLeft -= dt;
  }
}

/** The tool-gate note: first time per layer this session, then at most once per GATE_NOTE_GAP_S. */
export class GateNotes {
  private readonly seen: boolean[] = [];
  private last = Number.NEGATIVE_INFINITY;

  /** A 'dig:gated' block of `layer` at `nowS` (UI seconds): true when the note should show. */
  onGated(layer: number, nowS: number): boolean {
    const first = this.seen[layer] !== true;
    if (!first && nowS - this.last < GATE_NOTE_GAP_S) return false;
    this.seen[layer] = true;
    this.last = nowS;
    return true;
  }
}

/** A multiplier as text: 4 -> "4", 2.5 -> "2.5". */
export function fmtMult(m: number): string {
  if (!Number.isFinite(m)) return '1';
  const r = Math.round(m * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}
