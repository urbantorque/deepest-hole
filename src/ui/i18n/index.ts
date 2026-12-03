/**
 * String lookup (SPEC §15). Lane D owns. Every player-facing string is looked up by key.
 * Language comes from Platform.locale() (SDK user.systemInfo.locale) or a `?lang=xx` override.
 * Params: "{name}" placeholders, e.g. t('toast.overtook', { crew: 'Mole Patrol' }).
 *
 * Roadmap Phase 5 (lead): six more languages (NEXT.md #5: Spanish, Portuguese (BR), French, German,
 * Turkish, Polish), each its own lazily loaded chunk (`loadLocale`, awaited once at boot) so the
 * main bundle carries English only. A key missing from a language falls back to English.
 * Plurals: when params carry a numeric `n`, t() first looks for `<key>#<category>` with the
 * language's Intl.PluralRules category (one, few, many, other), so Polish can say 2 jaja / 5 jaj
 * while English keeps its plain keys. Number separators follow the language (core/format.ts).
 */
import { setNumberLocale } from '../../core/format';
import { en } from './en';

type Table = Record<string, string>;

/** The shipped languages besides English, each a lazily loaded table (a separate chunk). */
export const LANGUAGES = ['es', 'pt', 'fr', 'de', 'tr', 'pl'] as const;
export type Language = 'en' | (typeof LANGUAGES)[number];

const LOADERS: Record<(typeof LANGUAGES)[number], () => Promise<Table>> = {
  es: () => import('./es').then((m) => m.es),
  pt: () => import('./pt').then((m) => m.pt),
  fr: () => import('./fr').then((m) => m.fr),
  de: () => import('./de').then((m) => m.de),
  tr: () => import('./tr').then((m) => m.tr),
  pl: () => import('./pl').then((m) => m.pl),
};

const TABLES: Record<string, Table> = { en };
let active: Table = en;
let activeLang: Language = 'en';
let plural: Intl.PluralRules | null = null;

/** The language part of a locale ("pt-BR" -> "pt", "de_AT" -> "de"), or 'en' if not shipped. */
export function languageOf(locale: string | null | undefined): Language {
  const l = (locale ?? 'en').toLowerCase().split(/[-_]/)[0];
  return l === 'en' || (LANGUAGES as readonly string[]).includes(l) ? (l as Language) : 'en';
}

function activate(l: Language): Language {
  active = TABLES[l] ?? en;
  activeLang = TABLES[l] ? l : 'en';
  try {
    plural = new Intl.PluralRules(activeLang);
  } catch {
    plural = null;
  }
  setNumberLocale(activeLang);
  if (typeof document !== 'undefined' && document.documentElement) document.documentElement.lang = activeLang === 'pt' ? 'pt-BR' : activeLang;
  return activeLang;
}

/** Use a language whose table is already loaded (English always is); others fall back to English. */
export function setLocale(locale: string | null | undefined): string {
  return activate(languageOf(locale));
}

/** Load (once) and use the language for a locale. Never throws: a failed load stays in English. */
export async function loadLocale(locale: string | null | undefined): Promise<string> {
  const l = languageOf(locale);
  if (l !== 'en' && !TABLES[l]) {
    try {
      TABLES[l] = await LOADERS[l]();
    } catch (err) {
      console.warn(`[i18n] could not load ${l}`, err);
    }
  }
  return activate(l);
}

/** Tests and tools: register a table directly (no dynamic import). */
export function registerTable(l: Language, table: Table): void {
  TABLES[l] = table;
}

export function lang(): string {
  return activeLang;
}

export function has(key: string): boolean {
  return key in active || key in en;
}

export function t(key: string, params?: Record<string, string | number>): string {
  let s: string | undefined;
  const n = params ? params.n : undefined;
  if (typeof n === 'number' && plural) s = active[key + '#' + plural.select(n)];
  if (s === undefined) s = active[key] ?? en[key];
  if (s === undefined) {
    if (import.meta.env?.DEV) console.warn(`[i18n] missing key: ${key}`);
    return key;
  }
  if (params) s = s.replace(/\{(\w+)\}/g, (m, p: string) => (p in params ? String(params[p]) : m));
  return s;
}
