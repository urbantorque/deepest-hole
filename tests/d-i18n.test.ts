import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { ABILITIES, EGG_KINDS, EVENT_KINDS, LAYER_KEYS, MECHANIC_OF_LAYER, RARITY_KEYS, UPGRADE_KINDS } from '../src/core/ids';
import { CREWS } from '../src/rivals/crews';
import { SPECIES } from '../src/pets/species';
import { en } from '../src/ui/i18n/en';
import { TAB_IDS } from '../src/ui/hub';

/** Every source file under src/ui (raw text), via Vite's glob import (no Node fs types needed). */
const SOURCES = import.meta.glob('../src/ui/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Literal keys passed to t('...'), tf('...', '...'), kit.toast('...'), this.kit.toast('...'). */
function literalKeys(src: string): string[] {
  const out: string[] = [];
  const patterns = [
    /\bt\(\s*'([a-zA-Z0-9_.]+)'\s*[,)]/g,
    /\btf\(\s*'([a-zA-Z0-9_.]+)'\s*,\s*'([a-zA-Z0-9_.]+)'\s*[,)]/g,
    /\btoast\(\s*'([a-zA-Z0-9_.]+)'\s*[,)]/g,
    // any quoted string that looks like a Lane D key (fallback keys, ternaries, key tables)
    /'((?:card|museum|hud|hub|ride|cavein|return|hatch|toast|banner|pop|hint|board|offer|tools|shop|eggs|pets|rebirth|ads|ui|unit|touch|reward)\.[a-zA-Z0-9_.]*[a-zA-Z0-9_])'/g,
  ];
  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(src))) {
      // tf's first argument is a content key with a UI fallback: only the fallback must exist.
      if (re === patterns[1]) out.push(m[2]);
      else out.push(m[1]);
    }
  }
  return out;
}

/**
 * New UI keys requested from the writing lane (Phase 4 report) that may not be in en.ts yet. Code
 * uses them only behind has() with an existing fallback, so no raw key can reach the screen.
 * Remove an entry once en.ts has it.
 */
const PENDING_KEYS = new Set<string>(['toast.overtookMany']);

/** Content keys (Lane F, en.content.ts) that may be built dynamically and are not ours to check here. */
const CONTENT_PREFIX = /^(insp\.|find\.|fossil\.|room\.|cert\.|grade\.[A-Z]\.)/;

describe('Lane D: i18n (SPEC §15: every string via t(), all keys in en.ts)', () => {
  it('finds the UI sources', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(15);
  });

  it('every literal t() key used under src/ui exists in en.ts', () => {
    const missing: string[] = [];
    for (const [file, src] of Object.entries(SOURCES)) {
      if (file.includes('/dev/')) continue;
      for (const k of literalKeys(src)) if (!(k in en) && !CONTENT_PREFIX.test(k) && !PENDING_KEYS.has(k)) missing.push(file + ': ' + k);
    }
    expect(missing).toEqual([]);
  });

  it('keys still waiting for en.ts are only ever used behind has() with a fallback', () => {
    for (const k of PENDING_KEYS) {
      if (k in en) continue; // landed: drop it from PENDING_KEYS
      const uses = Object.values(SOURCES).filter((src) => src.includes("'" + k + "'"));
      expect(uses.length, k).toBeGreaterThan(0);
      for (const src of uses) expect(src.includes("has('" + k + "')"), k + ' must be guarded by has()').toBe(true);
    }
  });

  it('dynamic key families resolve for every id', () => {
    const need: string[] = [];
    for (const k of LAYER_KEYS) need.push('layer.' + k);
    for (const k of RARITY_KEYS) need.push('rarity.' + k);
    for (const tier of BALANCE.tools.tiers) need.push('tool.' + tier.id);
    for (const k of UPGRADE_KINDS) need.push('upgrade.' + k, 'upgrade.' + k + '.desc', 'shop.unit.' + k);
    for (const k of EGG_KINDS) need.push('egg.' + k);
    for (const s of SPECIES) need.push('pet.' + s.key);
    for (const a of ABILITIES) need.push('ability.' + a, 'ability.' + a + '.desc');
    for (const c of CREWS) need.push('crew.' + c.key);
    for (const e of EVENT_KINDS) need.push('event.' + e, 'banner.event.' + e, 'banner.event.' + e + '.sub');
    for (const m of MECHANIC_OF_LAYER) need.push('hint.mech.' + m);
    for (const p of ['oreBoost', 'skipRide', 'keepBackpack', 'offlineDouble']) need.push('reward.' + p);
    for (const tab of TAB_IDS) need.push('hub.tab.' + tab);
    const missing = need.filter((k) => !(k in en));
    expect(missing).toEqual([]);
  });

  it('Lane D strings carry no em/en dashes and no unfilled placeholders typos', () => {
    const bad: string[] = [];
    for (const [k, s] of Object.entries(en)) {
      if (CONTENT_PREFIX.test(k)) continue;
      if (/[–—]/.test(s)) bad.push(k);
      const opens = (s.match(/\{/g) ?? []).length;
      const closes = (s.match(/\}/g) ?? []).length;
      if (opens !== closes) bad.push(k);
    }
    expect(bad).toEqual([]);
  });

  it('no player-facing string literals are written straight into the DOM', () => {
    // textContent / h(..., 'literal') with letters must go through t(); icons and separators are fine.
    const offenders: string[] = [];
    for (const [file, src] of Object.entries(SOURCES)) {
      if (file.includes('/dev/') || file.endsWith('/i18n/en.ts') || file.endsWith('/i18n/en.content.ts')) continue;
      const re = /textContent\s*=\s*'([^']*[A-Za-z]{2,}[^']*)'/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(src))) offenders.push(file + ': ' + m[1]);
    }
    expect(offenders).toEqual([]);
  });
});
