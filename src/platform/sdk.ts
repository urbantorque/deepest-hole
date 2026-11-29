/**
 * Lane E. Minimal typings for the parts of the CrazyGames HTML5 SDK v3 we use (SPEC §16), checked
 * against docs.crazygames.com (DECISIONS.md, Phase 0): `environment`, `user.systemInfo` and
 * `user.isUserAccountAvailable` are properties; `data.*` is synchronous; `adError` receives
 * `{ code, message }` with codes adsDisabled | unfilled | adblock | adCooldown | other;
 * `game.settings.muteAudio` + `game.addSettingsChangeListener` carry the platform mute;
 * `game.isOfflineMode` marks the CrazyGames app's downloaded copy. Re-checked in Phase 4 round 2
 * (QA R2-04): no property tells in advance that ads are off (Basic Launch, Kids mode); that only
 * arrives as an adError with code 'adsDisabled'.
 * Every member is optional-ish on purpose: the wrapper must survive a partial or changed SDK.
 */

export interface CrazySdkAdError {
  code?: string;
  message?: string;
}

export interface CrazySdkAdCallbacks {
  adStarted?: () => void;
  adFinished?: () => void;
  adError?: (error?: CrazySdkAdError | string | null) => void;
}

export interface CrazySdkSettings {
  muteAudio?: boolean;
  disableChat?: boolean;
}

export interface CrazySdkUser {
  username?: string;
  profilePictureUrl?: string;
}

export interface CrazySdkSystemInfo {
  locale?: string;
  countryCode?: string;
  device?: { type?: string };
}

export interface CrazySdk {
  init(): Promise<unknown> | unknown;
  /** 'local' | 'crazygames' | 'disabled' (property, available after init). */
  readonly environment?: string;
  game?: {
    loadingStart?(): void;
    loadingStop?(): void;
    gameplayStart?(): void;
    gameplayStop?(): void;
    happytime?(): void;
    settings?: CrazySdkSettings;
    addSettingsChangeListener?(fn: (settings: CrazySdkSettings) => void): void;
    /** True for a downloaded copy in the CrazyGames app (only rewarded ads there; docs /sdk/game). */
    isOfflineMode?: boolean;
  };
  ad?: {
    requestAd?(type: 'midgame' | 'rewarded', callbacks: CrazySdkAdCallbacks): void;
    hasAdblock?(): Promise<boolean> | boolean;
  };
  data?: {
    getItem?(key: string): string | null;
    setItem?(key: string, value: string): void;
    removeItem?(key: string): void;
  };
  user?: {
    isUserAccountAvailable?: boolean;
    systemInfo?: CrazySdkSystemInfo;
    getUser?(): Promise<CrazySdkUser | null> | CrazySdkUser | null;
  };
}

/** The slice of `window` the platform layer reads. */
export interface CrazyWindow {
  CrazyGames?: { SDK?: CrazySdk };
}

/** Normalise whatever the SDK hands adError into `{ code, message }`. */
export function normalizeAdError(e: unknown): { code: string; message?: string } {
  if (e && typeof e === 'object') {
    const o = e as CrazySdkAdError;
    return { code: typeof o.code === 'string' && o.code ? o.code : 'other', message: typeof o.message === 'string' ? o.message : undefined };
  }
  if (typeof e === 'string' && e) return { code: 'other', message: e };
  return { code: 'other' };
}
