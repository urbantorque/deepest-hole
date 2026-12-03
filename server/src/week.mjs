/**
 * UTC ISO weeks: Monday 00:00 UTC to the next Monday. Week 1 is the week holding January 4th
 * (ISO 8601), so the key's year can differ from the calendar year around New Year.
 */
const DAY = 86400000;

/** @param {number} ms */
export function isoWeek(ms) {
  const day = Math.floor(ms / DAY);
  // 1970-01-01 was a Thursday: weekday 0 = Monday.
  const weekday = (((day + 3) % 7) + 7) % 7;
  const monday = day - weekday;
  const thursday = monday + 3;
  const year = new Date(thursday * DAY).getUTCFullYear();
  const jan4 = Math.floor(Date.UTC(year, 0, 4) / DAY);
  const jan4Weekday = (((jan4 + 3) % 7) + 7) % 7;
  const week1Monday = jan4 - jan4Weekday;
  const week = 1 + Math.floor((monday - week1Monday) / 7);
  return { key: `${year}-W${String(week).padStart(2, '0')}`, start: monday * DAY, end: (monday + 7) * DAY };
}

/** Keys of the last `n` weeks, this one first. */
export function recentWeekKeys(ms, n) {
  const out = [];
  for (let i = 0; i < n; i++) out.push(isoWeek(ms - i * 7 * DAY).key);
  return out;
}
