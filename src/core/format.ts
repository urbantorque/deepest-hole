/**
 * Number formatting (SPEC §4): 999, 1.2K, 3.4M, 5.6B, 7.8T. Lead-owned; use everywhere.
 * Allocation note: returns a string (call at <= 10 Hz from the HUD, never per frame per item).
 */
const UNITS = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];

/**
 * Roadmap Phase 5: the language's decimal and grouping separators ("1,2K" and "12.345" in German).
 * The K/M/B suffixes stay: they read the same in every shipped language's game UIs.
 */
let decimalSep = '.';
let groupSep = ',';

/** Set by i18n's loadLocale/setLocale. Falls back to "." and "," without Intl. */
export function setNumberLocale(lang: string): void {
  decimalSep = '.';
  groupSep = ',';
  try {
    const parts = new Intl.NumberFormat(lang).formatToParts(12345.6);
    for (const p of parts) {
      if (p.type === 'decimal') decimalSep = p.value;
      else if (p.type === 'group') groupSep = p.value;
    }
  } catch {
    /* keep the defaults */
  }
}

/** The grouping separator for exact integers (ui/logic/core.ts groupInt). */
export function numberGroupSep(): string {
  return groupSep;
}

export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const neg = n < 0;
  let v = Math.abs(n);
  if (v < 1000) return (neg ? '-' : '') + String(Math.floor(v));
  let u = 0;
  while (v >= 1000 && u < UNITS.length - 1) {
    v /= 1000;
    u++;
  }
  // One decimal below 100 (1.2K, 34.5M), none above (123K). Never show "1000K".
  let s = v >= 100 ? String(Math.floor(v)) : (Math.floor(v * 10) / 10).toFixed(1).replace(/\.0$/, '');
  if (s === '1000' && u < UNITS.length - 1) {
    s = '1';
    u++;
  }
  if (decimalSep !== '.') s = s.replace('.', decimalSep);
  return (neg ? '-' : '') + s + UNITS[u];
}

/** m:ss for timers (event chip, cooldowns). */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}
