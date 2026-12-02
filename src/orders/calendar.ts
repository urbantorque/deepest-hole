/**
 * Roadmap Phase 3, lane O: the player's LOCAL calendar for Work Orders (pure helpers, no state).
 *
 * Days are keyed YYYYMMDD in local time (what the player calls "today"), so new orders arrive at
 * local midnight and the weekly one on the local Monday. `shift` moves the date by whole days
 * (the __dh debug hook); dates are built with the Date constructor, which handles month ends and
 * daylight-saving changes. These allocate one Date: call them on a roll or once per local day,
 * never per step (the orders system caches the current day's [start, end) in wall ms).
 */

const DAY_MS = 86_400_000;

function keyOf(d: Date): number {
  return d.getFullYear() * 10_000 + (d.getMonth() + 1) * 100 + d.getDate();
}

/** Local midnight that starts the day of `ms` (shifted by `shift` days). */
function localMidnight(ms: number, shift: number): Date {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + shift);
}

/** Local date of `ms` as YYYYMMDD. */
export function dayKey(ms: number, shift = 0): number {
  return keyOf(localMidnight(ms, shift));
}

/** 0 = Monday .. 6 = Sunday, local time. */
export function weekday(ms: number, shift = 0): number {
  return (localMidnight(ms, shift).getDay() + 6) % 7;
}

/** YYYYMMDD of the local Monday that starts the week of `ms`. */
export function weekKey(ms: number, shift = 0): number {
  const d = localMidnight(ms, shift);
  const dow = (d.getDay() + 6) % 7;
  return keyOf(new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow));
}

/** Days left in the local week of `ms`, today included (Monday 7 .. Sunday 1). */
export function daysLeftInWeek(ms: number, shift = 0): number {
  return 7 - weekday(ms, shift);
}

/**
 * Wall ms of the local midnights around `ms`: out[0] = start of its local day, out[1] = start of
 * the next one. While `out[0] <= now < out[1]` the local date (and any whole-day shift of it) is
 * unchanged, so a per-step check needs no Date at all.
 */
export function dayBounds(ms: number, out: number[]): number[] {
  const d = new Date(ms);
  out[0] = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  out[1] = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return out;
}

/** Milliseconds until the next local midnight after `ms` (at least 1). */
export function msToNextDay(ms: number): number {
  const d = new Date(ms);
  const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
  return Math.max(1, end - ms);
}

/** Whole days between two YYYYMMDD keys (b - a), via local noon to stay clear of DST edges. */
export function daysBetween(a: number, b: number): number {
  const da = new Date(Math.floor(a / 10_000), (Math.floor(a / 100) % 100) - 1, a % 100, 12);
  const db = new Date(Math.floor(b / 10_000), (Math.floor(b / 100) % 100) - 1, b % 100, 12);
  return Math.round((db.getTime() - da.getTime()) / DAY_MS);
}
