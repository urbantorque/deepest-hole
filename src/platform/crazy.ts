/**
 * Lane E. CrazyPlatform: the ONLY code that touches window.CrazyGames (SPEC §16). Created by
 * createPlatform() after `SDK.init()` resolved and `environment !== 'disabled'`.
 * Every SDK call is wrapped: nothing here ever throws to a caller. Ad callbacks are forwarded
 * exactly once each; error payloads are normalised to `{ code, message }`.
 */
import type { AdCallbacks, Platform, PlatformUser } from '../core/contracts';
import { SafeStore, detectDevice, type BrowserEnv } from './env';
import { normalizeAdError, type CrazySdk, type CrazySdkSettings } from './sdk';

function warn(what: string, err: unknown): void {
  try {
    console.warn(`[platform] ${what} failed`, err);
  } catch {
    /* console may be missing */
  }
}

export class CrazyPlatform implements Platform {
  readonly kind = 'crazy' as const;
  readonly environment: string;
  readonly data: { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void };
  private readonly fallbackStore: SafeStore;
  private muteListeners: ((muted: boolean) => void)[] = [];
  private lastMuted = false;
  private settingsHooked = false;
  /** detectDevice() result (matchMedia + screen size), computed on first use. */
  private detected: 'desktop' | 'tablet' | 'mobile' | null = null;

  constructor(
    private readonly sdk: CrazySdk,
    private readonly env: BrowserEnv,
    environment: string,
  ) {
    this.environment = environment || 'crazygames';
    this.fallbackStore = new SafeStore(env.storage);
    this.lastMuted = this.readMuted();
    const self = this;
    this.data = {
      getItem(k: string): string | null {
        try {
          const d = self.sdk.data;
          if (d && typeof d.getItem === 'function') {
            const v = d.getItem(k);
            return v === undefined || v === null ? null : String(v);
          }
        } catch (err) {
          warn('data.getItem', err);
        }
        return self.fallbackStore.getItem(k);
      },
      setItem(k: string, v: string): void {
        try {
          const d = self.sdk.data;
          if (d && typeof d.setItem === 'function') {
            d.setItem(k, v);
            return;
          }
        } catch (err) {
          warn('data.setItem', err);
        }
        self.fallbackStore.setItem(k, v);
      },
      removeItem(k: string): void {
        try {
          const d = self.sdk.data;
          if (d && typeof d.removeItem === 'function') {
            d.removeItem(k);
            return;
          }
        } catch (err) {
          warn('data.removeItem', err);
        }
        self.fallbackStore.removeItem(k);
      },
    };
  }

  /** Already initialised by createPlatform (kept for the interface; never re-inits). */
  async init(): Promise<void> {}

  private call(what: 'loadingStart' | 'loadingStop' | 'gameplayStart' | 'gameplayStop' | 'happytime'): void {
    try {
      const g = this.sdk.game;
      const fn = g ? g[what] : undefined;
      if (typeof fn === 'function') fn.call(g);
    } catch (err) {
      warn('game.' + what, err);
    }
  }

  loadingStart(): void {
    this.call('loadingStart');
  }
  loadingStop(): void {
    this.call('loadingStop');
  }
  gameplayStart(): void {
    this.call('gameplayStart');
  }
  gameplayStop(): void {
    this.call('gameplayStop');
  }
  happytime(): void {
    this.call('happytime');
  }

  requestAd(type: 'midgame' | 'rewarded', cb: AdCallbacks): void {
    let started = false;
    let done = false;
    const safe = (fn: (() => void) | undefined): void => {
      if (!fn) return;
      try {
        fn();
      } catch (err) {
        warn('ad callback', err);
      }
    };
    const fail = (e: unknown): void => {
      if (done) return;
      done = true;
      const n = normalizeAdError(e);
      if (cb.adError) {
        try {
          cb.adError(n);
        } catch (err) {
          warn('ad callback', err);
        }
      }
    };
    try {
      const ad = this.sdk.ad;
      if (!ad || typeof ad.requestAd !== 'function') {
        fail({ code: 'other', message: 'SDK ad module missing' });
        return;
      }
      ad.requestAd(type, {
        adStarted: () => {
          if (done || started) return;
          started = true;
          safe(cb.adStarted);
        },
        adFinished: () => {
          if (done) return;
          done = true;
          safe(cb.adFinished);
        },
        adError: (e) => fail(e),
      });
    } catch (err) {
      fail({ code: 'other', message: err instanceof Error ? err.message : String(err) });
    }
  }

  /**
   * Is it known up front that ads cannot work this session? The v3 docs (/sdk/video-ads, /sdk/game,
   * /sdk/intro, re-read for QA R2-04) expose no such property or method: Basic Launch and Kids mode
   * only show up as an adError with code 'adsDisabled' ("ads are not available for this session").
   * So the first rewarded request of a Basic Launch session fails once; the ads manager then hides
   * every rewarded button for the session (DECISIONS.md "Basic Launch first tap").
   */
  adsUnavailable(): boolean {
    return false;
  }

  /** `game.isOfflineMode` (CrazyGames app download: midgames are off there, rewarded ads are not). */
  isOfflineMode(): boolean {
    try {
      return this.sdk.game?.isOfflineMode === true;
    } catch {
      return false;
    }
  }

  /** The SDK's own `user.systemInfo.device.type`, or null when it reports none (QA R2-23). */
  sdkDeviceType(): 'desktop' | 'tablet' | 'mobile' | null {
    try {
      const t = this.sdk.user?.systemInfo?.device?.type;
      if (t === 'desktop' || t === 'tablet' || t === 'mobile') return t;
    } catch {
      /* fall through */
    }
    return null;
  }

  async hasAdblock(): Promise<boolean> {
    try {
      const ad = this.sdk.ad;
      if (!ad || typeof ad.hasAdblock !== 'function') return false;
      return (await ad.hasAdblock()) === true;
    } catch (err) {
      warn('ad.hasAdblock', err);
      return false;
    }
  }

  async getUser(): Promise<PlatformUser | null> {
    try {
      const u = this.sdk.user;
      if (!u || typeof u.getUser !== 'function') return null;
      // Property per the v3 docs; when accounts are unavailable there is never a user.
      if (u.isUserAccountAvailable === false) return null;
      const user = await u.getUser();
      if (!user || typeof user.username !== 'string' || !user.username) return null;
      const avatar = typeof user.profilePictureUrl === 'string' && user.profilePictureUrl ? user.profilePictureUrl : null;
      return { username: user.username, avatarUrl: avatar };
    } catch (err) {
      warn('user.getUser', err);
      return null;
    }
  }

  locale(): string {
    try {
      const l = this.sdk.user?.systemInfo?.locale;
      if (typeof l === 'string' && l) return l;
    } catch {
      /* fall through */
    }
    return this.env.language || 'en';
  }

  deviceType(): 'desktop' | 'tablet' | 'mobile' {
    const t = this.sdkDeviceType();
    if (t !== null) return t;
    // The SDK field is a cheap read and may only fill in after init(); the media-query fallback is
    // the costly part, so only it is remembered.
    if (this.detected === null) this.detected = detectDevice(this.env);
    return this.detected;
  }

  private readMuted(): boolean {
    try {
      return this.sdk.game?.settings?.muteAudio === true;
    } catch {
      return false;
    }
  }

  platformMuted(): boolean {
    this.lastMuted = this.readMuted();
    return this.lastMuted;
  }

  onPlatformMuteChange(fn: (muted: boolean) => void): void {
    this.muteListeners.push(fn);
    if (this.settingsHooked) return;
    this.settingsHooked = true;
    try {
      const g = this.sdk.game;
      if (!g || typeof g.addSettingsChangeListener !== 'function') return;
      g.addSettingsChangeListener((s: CrazySdkSettings) => {
        const muted = !!(s && s.muteAudio === true);
        if (muted === this.lastMuted) return;
        this.lastMuted = muted;
        for (const l of this.muteListeners) {
          try {
            l(muted);
          } catch (err) {
            warn('mute listener', err);
          }
        }
      });
    } catch (err) {
      warn('game.addSettingsChangeListener', err);
    }
  }
}
