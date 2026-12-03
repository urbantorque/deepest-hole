/**
 * Lane E. MockPlatform (SPEC §16): used when the SDK script failed to load, init() threw or timed
 * out, or environment === 'disabled'. The game must be fully playable on it.
 *  - data: localStorage (try/catch, memory fallback), as SPEC §17 asks.
 *  - ads: by default every request errors with code 'adsDisabled' (like Basic Launch), and
 *    adsUnavailable() says so up front, so no rewarded button is shown in that session at all.
 *    URL flags: ?mockAds=ok simulates a 1.5 s ad that finishes; ?mockAds=error forces 'unfilled';
 *    ?mockAds=basic is real CrazyGames Basic Launch (QA R2-04): rewarded buttons show (no up-front
 *    signal), and every request errors with 'adsDisabled'.
 *    ?mockAdblock=1 makes hasAdblock() resolve true. ?mockUser=<name> fakes a signed-in user.
 *    ?mockMuted=1 starts with the platform mute on.
 *  - locale from navigator.language; deviceType from a coarse-pointer media query, or
 *    ?mockDevice=desktop|tablet|mobile, which also acts as the SDK-reported type (sdkDeviceType).
 *  - Roadmap Phase 5 (lane W), local World server tests: ?mockToken=<jwt> is the user token
 *    (server/tools/devtoken.mjs makes one), ?online=<http(s) url | off> and ?shared=1|0 point the
 *    game at a World server (onlineOverride; only the mock has it, never CrazyPlatform).
 */
import type { AdCallbacks, Platform, PlatformUser } from '../core/contracts';
import { SafeStore, browserEnv, detectDevice, queryParam, type BrowserEnv } from './env';

export type MockAdMode = 'disabled' | 'ok' | 'error' | 'basic';

export interface MockOptions {
  /** Why the mock is in use ('missing' | 'initError' | 'timeout' | 'disabled' | 'forced'). */
  reason?: string;
  env?: BrowserEnv;
  adMode?: MockAdMode;
  /** Timer used for the simulated ad callbacks (tests inject a manual one). */
  setTimer?: (fn: () => void, ms: number) => unknown;
}

/** Simulated timings (ms). */
export const MOCK_AD = { errorAfterMs: 150, startAfterMs: 50, finishAfterMs: 1550 } as const;

export class MockPlatform implements Platform {
  readonly kind = 'mock' as const;
  readonly environment = 'mock';
  readonly reason: string;
  adMode: MockAdMode;
  adblock: boolean;
  muted: boolean;
  readonly data: SafeStore;
  private readonly env: BrowserEnv;
  private readonly user: PlatformUser | null;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private muteListeners: ((muted: boolean) => void)[] = [];
  /** deviceType() result, computed on first use (URL flag or matchMedia; neither changes in a session). */
  private device: 'desktop' | 'tablet' | 'mobile' | null = null;

  constructor(opts: MockOptions = {}) {
    this.env = opts.env ?? browserEnv();
    this.reason = opts.reason ?? 'forced';
    const q = queryParam(this.env, 'mockAds');
    this.adMode = opts.adMode ?? (q === 'ok' ? 'ok' : q === 'error' ? 'error' : q === 'basic' ? 'basic' : 'disabled');
    this.adblock = queryParam(this.env, 'mockAdblock') === '1';
    this.muted = queryParam(this.env, 'mockMuted') === '1';
    const name = queryParam(this.env, 'mockUser');
    this.user = name ? { username: name.slice(0, 24), avatarUrl: null } : null;
    this.data = new SafeStore(this.env.storage);
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  }

  async init(): Promise<void> {}
  loadingStart(): void {}
  loadingStop(): void {}
  gameplayStart(): void {}
  gameplayStop(): void {}
  happytime(): void {}

  requestAd(type: 'midgame' | 'rewarded', cb: AdCallbacks): void {
    void type;
    const call = (fn: (() => void) | undefined): void => {
      if (!fn) return;
      try {
        fn();
      } catch (err) {
        console.warn('[mock platform] ad callback threw', err);
      }
    };
    if (this.adMode === 'ok') {
      this.setTimer(() => call(cb.adStarted), MOCK_AD.startAfterMs);
      this.setTimer(() => call(cb.adFinished), MOCK_AD.finishAfterMs);
      return;
    }
    const code = this.adMode === 'error' ? 'unfilled' : 'adsDisabled';
    this.setTimer(() => call(cb.adError ? () => cb.adError!({ code, message: 'mock platform: no ads' }) : undefined), MOCK_AD.errorAfterMs);
  }

  /**
   * Known up front that ads cannot work this session (the default 'disabled' mode: the SDK is
   * missing or environment === 'disabled'): the ads manager hides every rewarded button from boot.
   * Optional Platform.adsUnavailable() (contract since Phase 4).
   */
  adsUnavailable(): boolean {
    return this.adMode === 'disabled';
  }

  /** The mock is never the CrazyGames app's offline copy. */
  isOfflineMode(): boolean {
    return false;
  }

  /** ?mockDevice=... stands in for the SDK's device type (QA R2-23); otherwise none is reported. */
  sdkDeviceType(): 'desktop' | 'tablet' | 'mobile' | null {
    const forced = queryParam(this.env, 'mockDevice');
    return forced === 'desktop' || forced === 'tablet' || forced === 'mobile' ? forced : null;
  }

  async hasAdblock(): Promise<boolean> {
    return this.adblock;
  }

  async getUser(): Promise<PlatformUser | null> {
    return this.user;
  }

  /** ?mockToken=<jwt> (local tests against a World server), else null: a guest. */
  async getUserToken(): Promise<string | null> {
    const tok = queryParam(this.env, 'mockToken');
    return tok && tok.length < 8192 ? tok : null;
  }

  /** ?online=<url|off> and ?shared=1|0 (local tests only: CrazyPlatform has no such override). */
  onlineOverride(): { url: string | null; shared: boolean | null } {
    const url = queryParam(this.env, 'online');
    const shared = queryParam(this.env, 'shared');
    return { url: url === null ? null : url, shared: shared === '1' ? true : shared === '0' ? false : null };
  }

  locale(): string {
    return this.env.language || 'en';
  }

  deviceType(): 'desktop' | 'tablet' | 'mobile' {
    if (this.device !== null) return this.device;
    const forced = queryParam(this.env, 'mockDevice');
    this.device = forced === 'desktop' || forced === 'tablet' || forced === 'mobile' ? forced : detectDevice(this.env);
    return this.device;
  }

  platformMuted(): boolean {
    return this.muted;
  }

  onPlatformMuteChange(fn: (muted: boolean) => void): void {
    this.muteListeners.push(fn);
  }

  /** Debug: flip the simulated platform mute (fires the listeners like the SDK would). */
  setPlatformMuted(on: boolean): void {
    if (on === this.muted) return;
    this.muted = on;
    for (const l of this.muteListeners) {
      try {
        l(on);
      } catch (err) {
        console.warn('[mock platform] mute listener threw', err);
      }
    }
  }
}
