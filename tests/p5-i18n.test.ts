/**
 * Roadmap Phase 5: the six shipped languages. Every table carries exactly English's keys (plus plural
 * variants), the same placeholders, no empty strings or dashes, and Inspector lines that stay short;
 * the locale picks the table; numbers use the language's separators; plurals follow Intl.PluralRules.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { formatNumber } from '../src/core/format';
import { FONT_CSS } from '../src/ui/font';
import { de } from '../src/ui/i18n/de';
import { en } from '../src/ui/i18n/en';
import { es } from '../src/ui/i18n/es';
import { fr } from '../src/ui/i18n/fr';
import { LANGUAGES, lang, languageOf, loadLocale, registerTable, setLocale, t } from '../src/ui/i18n/index';
import { pl } from '../src/ui/i18n/pl';
import { pt } from '../src/ui/i18n/pt';
import { tr } from '../src/ui/i18n/tr';
import { KEY_A, KEY_D, KEY_W, keyBit } from '../src/input/keyboard';
import { groupInt } from '../src/ui/logic/core';

const TABLES: Record<string, Record<string, string>> = { es, pt, fr, de, tr, pl };
const PLURAL = /^(.+)#(zero|one|two|few|many|other)$/;
const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;

afterEach(() => {
  setLocale('en');
});

describe('Phase 5: the language tables', () => {
  it('ships the six languages NEXT.md #5 names', () => {
    expect([...LANGUAGES]).toEqual(['es', 'pt', 'fr', 'de', 'tr', 'pl']);
    expect(Object.keys(TABLES)).toEqual([...LANGUAGES]);
  });

  for (const [l, table] of Object.entries(TABLES)) {
    describe(l, () => {
      it('has every English key (nothing falls back to English)', () => {
        const missing = Object.keys(en).filter((k) => !(k in table));
        expect(missing.slice(0, 20), `${missing.length} keys missing`).toEqual([]);
      });

      it('has no keys English does not have (plural variants only where English counts with {n})', () => {
        const extra = Object.keys(table).filter((k) => {
          if (k in en) return false;
          const m = PLURAL.exec(k);
          return !(m && m[1] in en && /\{n\}/.test(en[m[1]]));
        });
        expect(extra).toEqual([]);
      });

      it('keeps the placeholders (a plural variant may drop {n}), no empty strings, no dashes', () => {
        const bad: string[] = [];
        for (const [k, s] of Object.entries(table)) {
          const m = PLURAL.exec(k);
          const base = m ? m[1] : k;
          if (!(base in en)) continue;
          if (typeof s !== 'string' || !s.trim()) bad.push(`${k}: empty`);
          const want = placeholders(en[base]);
          const got = placeholders(s);
          const ok = m ? got.every((p) => want.includes(p)) && want.filter((p) => p !== 'n').every((p) => got.includes(p)) : got.join() === want.join();
          if (!ok) bad.push(`${k}: {${got.join(',')}} vs English {${want.join(',')}}`);
          if (/[—–]/.test(s)) bad.push(`${k}: em or en dash`);
        }
        expect(bad.slice(0, 20), `${bad.length} problems`).toEqual([]);
      });

      it('the Inspector never mentions ads (COMPLIANCE: as in English)', () => {
        const AD = /(ads?|anuncios?|publicidad|anúncios?|propagandas?|publicidade|publicités?|pubs?|werbung|werbew*|reklamw*)/i;
        const bad = Object.entries(table).filter(([k, v]) => k.startsWith('insp.') && AD.test(v)).map(([k]) => k);
        expect(bad).toEqual([]);
      });

      it('keeps Inspector lines short (at most 18 words; English allows 14)', () => {
        const long = Object.entries(table)
          .filter(([k]) => k.startsWith('insp.'))
          .filter(([, s]) => words(s.replace(/\{crew\}/g, 'Two Words')) > 18)
          .map(([k, s]) => `${k} (${words(s)})`);
        expect(long).toEqual([]);
      });
    });
  }
});

describe('Phase 5: picking and using a language', () => {
  it('maps locales to shipped languages, else English', () => {
    expect(languageOf('pt-BR')).toBe('pt');
    expect(languageOf('pt_PT')).toBe('pt');
    expect(languageOf('de-AT')).toBe('de');
    expect(languageOf('TR')).toBe('tr');
    expect(languageOf('ja-JP')).toBe('en');
    expect(languageOf(undefined)).toBe('en');
  });

  it('loads a language lazily and falls back per key to English', async () => {
    expect(await loadLocale('fr-FR')).toBe('fr');
    expect(lang()).toBe('fr');
    expect(t('ui.title')).toBe(fr['ui.title'] ?? en['ui.title']);
    expect(t('no.such.key.anywhere')).toBe('no.such.key.anywhere');
  });

  it('uses the language separators for numbers', () => {
    registerTable('de', de);
    setLocale('de');
    expect(formatNumber(1234)).toBe('1,2K');
    expect(groupInt(1050)).toBe('1.050');
    setLocale('en');
    expect(formatNumber(1234)).toBe('1.2K');
    expect(groupInt(1050)).toBe('1,050');
  });

  it('picks plural variants with Intl.PluralRules when params carry a numeric n', () => {
    registerTable('pl', { ...pl, 'x.eggs': '{n} jaj', 'x.eggs#one': '{n} jajo', 'x.eggs#few': '{n} jaja' });
    setLocale('pl');
    expect(t('x.eggs', { n: 1 })).toBe('1 jajo');
    expect(t('x.eggs', { n: 3 })).toBe('3 jaja');
    expect(t('x.eggs', { n: 5 })).toBe('5 jaj');
    registerTable('pl', pl);
  });

  it('the keys the hints name work on AZERTY keyboards too (labels as well as QWERTY positions)', () => {
    // AZERTY: the key labelled A sends code KeyQ, W sends KeyZ; D is where QWERTY has it.
    expect(keyBit('KeyQ', 'a')).toBe(KEY_A);
    expect(keyBit('KeyZ', 'w')).toBe(KEY_W);
    expect(keyBit('KeyD', 'd')).toBe(KEY_D);
    // The QWERTY positions keep working (labelled Q and Z on AZERTY).
    expect(keyBit('KeyA', 'q')).toBe(KEY_A);
    expect(keyBit('KeyW', 'z')).toBe(KEY_W);
  });

  it('ships the Latin Extended-A face for Turkish and Polish', () => {
    expect(FONT_CSS.match(/@font-face/g)?.length).toBe(2);
    expect(FONT_CSS).toContain('U+0100-02BA');
  });
});
