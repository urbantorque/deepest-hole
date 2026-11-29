/**
 * String lookup (SPEC §15). Lane D owns. Every player-facing string is looked up by key.
 * Language comes from Platform.locale() (SDK user.systemInfo.locale); only English ships.
 * Params: "{name}" placeholders, e.g. t('toast.overtook', { crew: 'Mole Patrol' }).
 */
import { en } from './en';

type Table = Record<string, string>;
const TABLES: Record<string, Table> = { en };
let active: Table = en;
let activeLang = 'en';

export function setLocale(locale: string | null | undefined): string {
  const lang = (locale ?? 'en').toLowerCase().split(/[-_]/)[0];
  active = TABLES[lang] ?? en;
  activeLang = TABLES[lang] ? lang : 'en';
  return activeLang;
}

export function lang(): string {
  return activeLang;
}

export function has(key: string): boolean {
  return key in active || key in en;
}

export function t(key: string, params?: Record<string, string | number>): string {
  let s = active[key] ?? en[key];
  if (s === undefined) {
    if (import.meta.env?.DEV) console.warn(`[i18n] missing key: ${key}`);
    return key;
  }
  if (params) s = s.replace(/\{(\w+)\}/g, (m, p: string) => (p in params ? String(params[p]) : m));
  return s;
}
