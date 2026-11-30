/**
 * Lane E: platform selection and wrappers (SPEC §16, §20.2): MockPlatform when the SDK is missing,
 * init throws/rejects/hangs, or environment === 'disabled'; CrazyPlatform otherwise. Every SDK call
 * is wrapped (nothing throws to callers); ad callbacks are normalised and fire once; the mock's ads
 * error like Basic Launch by default.
 */
import { describe, expect, it } from 'vitest';
import indexHtml from '../index.html?raw';
import viteConfig from '../vite.config.ts?raw';
import type { AdCallbacks } from '../src/core/contracts';
import { CrazyPlatform } from '../src/platform/crazy';
import type { BrowserEnv, StorageLike } from '../src/platform/env';
import { MockPlatform } from '../src/platform/mock';
import { PAGE_STYLE_CSS, PAGE_STYLE_ID, applyPageStyle } from '../src/platform/pageStyle';
import { createPlatform } from '../src/platform/platform';
import type { CrazySdk, CrazySdkAdCallbacks, CrazySdkSettings } from '../src/platform/sdk';

function env(over: Partial<BrowserEnv> = {}): BrowserEnv {
  const mem = new Map<string, string>();
  const storage: StorageLike = {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => void mem.set(k, v),
    removeItem: (k) => void mem.delete(k),
  };
  return { search: '', language: 'fr-FR', storage, matchMedia: () => ({ matches: false }), screenMin: 1080, maxTouchPoints: 0, ...over };
}

function fakeSdk(over: Partial<CrazySdk> & { environment?: string } = {}) {
  const calls: string[] = [];
  const store = new Map<string, string>();
  let settingsCb: ((s: CrazySdkSettings) => void) | null = null;
  let lastAd: CrazySdkAdCallbacks | null = null;
  const sdk: CrazySdk = {
    init: async () => void calls.push('init'),
    environment: 'crazygames',
    game: {
      loadingStart: () => void calls.push('loadingStart'),
      loadingStop: () => void calls.push('loadingStop'),
      gameplayStart: () => void calls.push('gameplayStart'),
      gameplayStop: () => void calls.push('gameplayStop'),
      happytime: () => void calls.push('happytime'),
      settings: { muteAudio: false },
      addSettingsChangeListener: (fn) => void (settingsCb = fn),
    },
    ad: {
      requestAd: (type, cb) => {
        calls.push('requestAd:' + type);
        lastAd = cb;
      },
      hasAdblock: async () => false,
    },
    data: {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    },
    user: {
      isUserAccountAvailable: true,
      systemInfo: { locale: 'de-DE', device: { type: 'tablet' } },
      getUser: async () => ({ username: 'Molly', profilePictureUrl: 'https://img.test/m.png' }),
    },
    ...over,
  };
  return { sdk, calls, store, settings: () => settingsCb, ad: () => lastAd };
}

describe('createPlatform fallback', () => {
  it('uses the mock when the SDK script is missing', async () => {
    const p = await createPlatform({ win: {}, env: env() });
    expect(p.kind).toBe('mock');
    expect((p as MockPlatform).reason).toBe('missing');
    const q = await createPlatform({ win: null, env: env() });
    expect(q.kind).toBe('mock');
  });

  it('uses the mock when init throws, rejects or hangs', async () => {
    const throws = fakeSdk({
      init: () => {
        throw new Error('sync boom');
      },
    });
    const a = await createPlatform({ win: { CrazyGames: { SDK: throws.sdk } }, env: env() });
    expect(a.kind).toBe('mock');
    expect((a as MockPlatform).reason).toBe('initError');
    const rejects = fakeSdk({ init: () => Promise.reject(new Error('async boom')) });
    const b = await createPlatform({ win: { CrazyGames: { SDK: rejects.sdk } }, env: env() });
    expect(b.kind).toBe('mock');
    const hangs = fakeSdk({ init: () => new Promise(() => {}) });
    const c = await createPlatform({ win: { CrazyGames: { SDK: hangs.sdk } }, env: env(), initTimeoutMs: 20 });
    expect(c.kind).toBe('mock');
    expect((c as MockPlatform).reason).toBe('timeout');
  });

  it("uses the mock when environment === 'disabled'", async () => {
    const f = fakeSdk({ environment: 'disabled' });
    const p = await createPlatform({ win: { CrazyGames: { SDK: f.sdk } }, env: env() });
    expect(p.kind).toBe('mock');
    expect((p as MockPlatform).reason).toBe('disabled');
  });

  it('uses CrazyPlatform after a good init', async () => {
    const f = fakeSdk();
    const p = await createPlatform({ win: { CrazyGames: { SDK: f.sdk } }, env: env() });
    expect(p.kind).toBe('crazy');
    expect(p.environment).toBe('crazygames');
    expect(f.calls).toEqual(['init']);
    const local = fakeSdk({ environment: 'local' });
    expect((await createPlatform({ win: { CrazyGames: { SDK: local.sdk } }, env: env() })).environment).toBe('local');
  });
});

describe('CrazyPlatform', () => {
  it('forwards lifecycle calls and never throws when the SDK does', () => {
    const f = fakeSdk();
    const p = new CrazyPlatform(f.sdk, env(), 'crazygames');
    p.loadingStart();
    p.loadingStop();
    p.gameplayStart();
    p.gameplayStop();
    p.happytime();
    expect(f.calls).toEqual(['loadingStart', 'loadingStop', 'gameplayStart', 'gameplayStop', 'happytime']);
    const boom = () => {
      throw new Error('sdk');
    };
    const broken = fakeSdk({
      game: { loadingStart: boom, loadingStop: boom, gameplayStart: boom, gameplayStop: boom, happytime: boom },
      data: { getItem: boom, setItem: boom, removeItem: boom },
    });
    const q = new CrazyPlatform(broken.sdk, env(), 'crazygames');
    expect(() => {
      q.loadingStart();
      q.loadingStop();
      q.gameplayStart();
      q.gameplayStop();
      q.happytime();
      q.data.setItem('k', 'v');
      q.data.removeItem('k');
    }).not.toThrow();
    // Data falls back to localStorage when the SDK data module throws.
    q.data.setItem('dh', '1');
    expect(q.data.getItem('dh')).toBe('1');
  });

  it('uses SDK data (synchronous) when it works', () => {
    const f = fakeSdk();
    const p = new CrazyPlatform(f.sdk, env(), 'crazygames');
    p.data.setItem('dh_save_v1', '{"v":1}');
    expect(f.store.get('dh_save_v1')).toBe('{"v":1}');
    expect(p.data.getItem('dh_save_v1')).toBe('{"v":1}');
    p.data.removeItem('dh_save_v1');
    expect(p.data.getItem('dh_save_v1')).toBeNull();
  });

  it('normalises ad errors, fires each callback once, and survives a throwing requestAd', () => {
    const f = fakeSdk();
    const p = new CrazyPlatform(f.sdk, env(), 'crazygames');
    const seen: string[] = [];
    const cb: AdCallbacks = {
      adStarted: () => seen.push('started'),
      adFinished: () => seen.push('finished'),
      adError: (e) => seen.push('error:' + e.code),
    };
    p.requestAd('rewarded', cb);
    f.ad()!.adStarted!();
    f.ad()!.adStarted!();
    f.ad()!.adFinished!();
    f.ad()!.adError!({ code: 'unfilled' });
    expect(seen).toEqual(['started', 'finished']);
    seen.length = 0;
    p.requestAd('midgame', cb);
    f.ad()!.adError!('weird string error');
    expect(seen).toEqual(['error:other']);
    seen.length = 0;
    p.requestAd('rewarded', cb);
    f.ad()!.adError!({ code: 'adblock', message: 'blocked' });
    expect(seen).toEqual(['error:adblock']);
    const broken = fakeSdk({
      ad: {
        requestAd: () => {
          throw new Error('nope');
        },
        hasAdblock: () => Promise.reject(new Error('x')),
      },
    });
    const q = new CrazyPlatform(broken.sdk, env(), 'crazygames');
    seen.length = 0;
    q.requestAd('rewarded', cb);
    expect(seen).toEqual(['error:other']);
    // SDK v3 has no up-front 'ads disabled' signal: only an adsDisabled adError tells (Phase 4).
    expect(p.adsUnavailable()).toBe(false);
    return expect(q.hasAdblock()).resolves.toBe(false);
  });

  it('reads the user, locale, device and the platform mute', async () => {
    const f = fakeSdk();
    const p = new CrazyPlatform(f.sdk, env(), 'crazygames');
    expect(await p.getUser()).toEqual({ username: 'Molly', avatarUrl: 'https://img.test/m.png' });
    expect(p.locale()).toBe('de-DE');
    expect(p.deviceType()).toBe('tablet');
    expect(p.platformMuted()).toBe(false);
    const changes: boolean[] = [];
    p.onPlatformMuteChange((m) => changes.push(m));
    f.settings()!({ muteAudio: true });
    f.settings()!({ muteAudio: true });
    f.settings()!({ muteAudio: false });
    expect(changes).toEqual([true, false]);
    // No accounts on this portal / no SDK user info: graceful fallbacks.
    const anon = fakeSdk({ user: { isUserAccountAvailable: false, getUser: async () => ({ username: 'x' }) } });
    const q = new CrazyPlatform(anon.sdk, env(), 'crazygames');
    expect(await q.getUser()).toBeNull();
    expect(q.locale()).toBe('fr-FR');
    expect(q.deviceType()).toBe('desktop');
    const guest = fakeSdk({ user: { isUserAccountAvailable: true, getUser: async () => null } });
    expect(await new CrazyPlatform(guest.sdk, env(), 'crazygames').getUser()).toBeNull();
  });

  it('sdkDeviceType is the SDK systemInfo device type only, never a guess (R2-23)', () => {
    const touch = (q: string) => ({ matches: q === '(pointer: coarse)' });
    expect(new CrazyPlatform(fakeSdk().sdk, env(), 'crazygames').sdkDeviceType()).toBe('tablet');
    const desk = fakeSdk({ user: { systemInfo: { device: { type: 'desktop' } } } });
    // A coarse pointer (touchscreen laptop) does not change what the SDK said.
    expect(new CrazyPlatform(desk.sdk, env({ matchMedia: touch, screenMin: 390 }), 'crazygames').sdkDeviceType()).toBe('desktop');
    const none = fakeSdk({ user: { systemInfo: { locale: 'en-US' } } });
    const p = new CrazyPlatform(none.sdk, env({ matchMedia: touch, screenMin: 390 }), 'crazygames');
    expect(p.sdkDeviceType()).toBeNull();
    expect(p.deviceType()).toBe('mobile'); // the detection fallback stays for deviceType()
    const odd = fakeSdk({ user: { systemInfo: { device: { type: 'console' } } } });
    expect(new CrazyPlatform(odd.sdk, env(), 'crazygames').sdkDeviceType()).toBeNull();
  });

  it('isOfflineMode reads game.isOfflineMode and never throws (R2-04)', () => {
    const base = fakeSdk();
    expect(new CrazyPlatform(base.sdk, env(), 'crazygames').isOfflineMode()).toBe(false);
    const app = fakeSdk();
    (app.sdk.game as { isOfflineMode?: boolean }).isOfflineMode = true;
    expect(new CrazyPlatform(app.sdk, env(), 'crazygames').isOfflineMode()).toBe(true);
    const hostile = fakeSdk();
    Object.defineProperty(hostile.sdk, 'game', {
      get() {
        throw new Error('sdk');
      },
    });
    expect(new CrazyPlatform(hostile.sdk, env(), 'crazygames').isOfflineMode()).toBe(false);
  });
});

describe('MockPlatform', () => {
  function manualTimers() {
    const q: { fn: () => void; ms: number }[] = [];
    return {
      q,
      setTimer: (fn: () => void, ms: number) => void q.push({ fn, ms }),
      flush() {
        q.sort((a, b) => a.ms - b.ms);
        while (q.length) q.shift()!.fn();
      },
    };
  }

  it("errors every ad with 'adsDisabled' by default (Basic Launch)", () => {
    const t = manualTimers();
    const m = new MockPlatform({ env: env(), setTimer: t.setTimer });
    const seen: string[] = [];
    m.requestAd('rewarded', { adStarted: () => seen.push('s'), adFinished: () => seen.push('f'), adError: (e) => seen.push(e.code) });
    expect(seen).toEqual([]); // asynchronous, like the SDK
    t.flush();
    expect(seen).toEqual(['adsDisabled']);
    expect(m.adsUnavailable()).toBe(true); // known up front: no rewarded button this session
  });

  it('?mockAds=ok plays a 1.5 s ad that finishes; ?mockAds=error forces errors', () => {
    const t = manualTimers();
    const ok = new MockPlatform({ env: env({ search: '?mockAds=ok' }), setTimer: t.setTimer });
    const seen: string[] = [];
    ok.requestAd('rewarded', { adStarted: () => seen.push('s'), adFinished: () => seen.push('f'), adError: (e) => seen.push(e.code) });
    expect(Math.max(...t.q.map((x) => x.ms)) - Math.min(...t.q.map((x) => x.ms))).toBe(1500);
    t.flush();
    expect(seen).toEqual(['s', 'f']);
    seen.length = 0;
    const bad = new MockPlatform({ env: env({ search: '?mockAds=error' }), setTimer: t.setTimer });
    bad.requestAd('midgame', { adError: (e) => seen.push(e.code) });
    t.flush();
    expect(seen).toEqual(['unfilled']);
  });

  it('?mockAds=basic: no up-front signal, every request errors adsDisabled (real Basic Launch, R2-04)', () => {
    const t = manualTimers();
    const m = new MockPlatform({ env: env({ search: '?mockAds=basic' }), setTimer: t.setTimer });
    expect(m.adMode).toBe('basic');
    expect(m.adsUnavailable()).toBe(false);
    expect(m.isOfflineMode()).toBe(false);
    const seen: string[] = [];
    m.requestAd('rewarded', { adStarted: () => seen.push('s'), adFinished: () => seen.push('f'), adError: (e) => seen.push(e.code) });
    m.requestAd('midgame', { adError: (e) => seen.push('mid:' + e.code) });
    t.flush();
    expect(seen).toEqual(['adsDisabled', 'mid:adsDisabled']);
  });

  it('?mockDevice stands in for the SDK device type; without it none is reported (R2-23)', () => {
    expect(new MockPlatform({ env: env() }).sdkDeviceType()).toBeNull();
    expect(new MockPlatform({ env: env({ search: '?mockDevice=mobile' }) }).sdkDeviceType()).toBe('mobile');
    expect(new MockPlatform({ env: env({ search: '?mockDevice=desktop' }) }).sdkDeviceType()).toBe('desktop');
    expect(new MockPlatform({ env: env({ search: '?mockDevice=fridge' }) }).sdkDeviceType()).toBeNull();
  });

  it('stores data in localStorage, and survives a storage that throws', () => {
    const e = env();
    const m = new MockPlatform({ env: e });
    m.data.setItem('dh_save_v1', 'abc');
    expect(e.storage!.getItem('dh_save_v1')).toBe('abc');
    expect(new MockPlatform({ env: e }).data.getItem('dh_save_v1')).toBe('abc');
    const boom = () => {
      throw new Error('SecurityError');
    };
    const hostile = new MockPlatform({ env: env({ storage: { getItem: boom, setItem: boom, removeItem: boom } }) });
    expect(() => hostile.data.setItem('k', 'v')).not.toThrow();
    expect(hostile.data.getItem('k')).toBe('v'); // memory fallback for this session
    hostile.data.removeItem('k');
    expect(hostile.data.getItem('k')).toBeNull();
  });

  it('locale from navigator.language, device from a coarse-pointer media query', async () => {
    expect(new MockPlatform({ env: env() }).locale()).toBe('fr-FR');
    expect(new MockPlatform({ env: env({ language: null }) }).locale()).toBe('en');
    expect(new MockPlatform({ env: env() }).deviceType()).toBe('desktop');
    const touch = (q: string) => ({ matches: q === '(pointer: coarse)' });
    expect(new MockPlatform({ env: env({ matchMedia: touch, screenMin: 390 }) }).deviceType()).toBe('mobile');
    expect(new MockPlatform({ env: env({ matchMedia: touch, screenMin: 800 }) }).deviceType()).toBe('tablet');
    expect(await new MockPlatform({ env: env() }).getUser()).toBeNull();
    expect(await new MockPlatform({ env: env({ search: '?mockUser=Pat' }) }).getUser()).toEqual({ username: 'Pat', avatarUrl: null });
    expect(await new MockPlatform({ env: env({ search: '?mockAdblock=1' }) }).hasAdblock()).toBe(true);
  });

  it('device detection runs once per platform (the UI asks at the HUD rate, QA R1-11)', () => {
    let queries = 0;
    const counted = (q: string) => {
      queries++;
      return { matches: q === '(pointer: coarse)' };
    };
    const m = new MockPlatform({ env: env({ matchMedia: counted, screenMin: 390 }) });
    for (let i = 0; i < 20; i++) expect(m.deviceType()).toBe('mobile');
    expect(queries).toBe(1);
    // CrazyPlatform: the SDK's device type is read each time (it may arrive after init); only the
    // media-query fallback is remembered.
    queries = 0;
    const noDevice = fakeSdk({ user: { isUserAccountAvailable: false, systemInfo: { locale: 'en-US' } } });
    const c = new CrazyPlatform(noDevice.sdk, env({ matchMedia: counted, screenMin: 390 }), 'crazygames');
    for (let i = 0; i < 20; i++) expect(c.deviceType()).toBe('mobile');
    expect(queries).toBe(1);
  });
});

describe('page style: user-select none with every prefix (CrazyGames technical requirements, QA R3-04)', () => {
  const SPELLINGS = ['-webkit-user-select:none', '-moz-user-select:none', '-ms-user-select:none', 'user-select:none'];

  it('the runtime rule covers html and body with all four spellings (the CSS minifier never sees it)', () => {
    expect(PAGE_STYLE_CSS.startsWith('html,body{')).toBe(true);
    const decls = PAGE_STYLE_CSS.slice(PAGE_STYLE_CSS.indexOf('{') + 1, PAGE_STYLE_CSS.lastIndexOf('}')).split(';');
    for (const s of SPELLINGS) expect(decls, s).toContain(s);
    // index.html keeps the same four for the first paint, and the build's CSS target keeps them.
    const html = indexHtml.replace(/\s+/g, '');
    for (const s of SPELLINGS) expect(html, s).toContain(s + ';');
    expect(viteConfig).toMatch(/cssTarget:\s*\[[^\]]*'firefox68'[^\]]*'edge18'|cssTarget:\s*\[[^\]]*'edge18'[^\]]*'firefox68'/);
  });

  it('applyPageStyle adds one <style> to the head, once, and never throws', () => {
    const added: { id: string; textContent: string | null }[] = [];
    const doc = {
      getElementById: (id: string) => added.find((e) => e.id === id) ?? null,
      createElement: () => ({ id: '', textContent: null as string | null }),
      head: { appendChild: (n: never) => void added.push(n) },
    };
    expect(applyPageStyle(doc)).toBe(true);
    expect(applyPageStyle(doc)).toBe(true);
    expect(added.length).toBe(1);
    expect(added[0].id).toBe(PAGE_STYLE_ID);
    expect(added[0].textContent).toBe(PAGE_STYLE_CSS);
    expect(applyPageStyle(null)).toBe(false);
    expect(applyPageStyle({ ...doc, getElementById: () => null, head: null })).toBe(false);
    const throwing = { ...doc, getElementById: () => null, createElement: () => { throw new Error('no DOM'); } };
    expect(applyPageStyle(throwing)).toBe(false);
  });
});
