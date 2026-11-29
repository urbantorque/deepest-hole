/**
 * Lane E. Chooses CrazyPlatform or MockPlatform (SPEC §16 lifecycle). Mock when:
 *  - the SDK script failed to load (window.CrazyGames.SDK missing),
 *  - SDK.init() throws, rejects or does not settle within PLATFORM_INIT_TIMEOUT_MS,
 *  - SDK.environment === 'disabled' (SDK calls throw there).
 * Never throws: the game always gets a working Platform. Nothing else touches window.CrazyGames.
 */
import { BALANCE } from '../config/balance';
import type { Platform } from '../core/contracts';
import { CrazyPlatform } from './crazy';
import { browserEnv, type BrowserEnv } from './env';
import { MockPlatform } from './mock';
import type { CrazySdk, CrazyWindow } from './sdk';

/** Guard for a hanging SDK init (BALANCE.platform.initTimeoutMs). */
export const PLATFORM_INIT_TIMEOUT_MS = BALANCE.platform.initTimeoutMs;

export interface CreatePlatformOptions {
  /** Window to read CrazyGames from (tests); default the real window. null = no window. */
  win?: CrazyWindow | null;
  env?: BrowserEnv;
  initTimeoutMs?: number;
  /** ?mockPlatform=1 style override: always use the mock. */
  forceMock?: boolean;
}

function realWindow(): CrazyWindow | null {
  return typeof window !== 'undefined' ? (window as unknown as CrazyWindow) : null;
}

function withTimeout(p: Promise<unknown>, ms: number): Promise<'ok' | 'timeout'> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve('timeout');
    }, ms);
    p.then(
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve('ok');
      },
      (err: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        reject(err);
      },
    );
  });
}

export async function createPlatform(opts: CreatePlatformOptions = {}): Promise<Platform> {
  const env = opts.env ?? browserEnv();
  const fallback = (reason: string, err?: unknown): Platform => {
    try {
      if (err !== undefined) console.info(`[platform] using MockPlatform (${reason})`, err);
      else console.info(`[platform] using MockPlatform (${reason})`);
    } catch {
      /* ignore */
    }
    return new MockPlatform({ reason, env });
  };
  if (opts.forceMock) return fallback('forced');

  let sdk: CrazySdk | undefined;
  try {
    const win = opts.win !== undefined ? opts.win : realWindow();
    sdk = win?.CrazyGames?.SDK;
  } catch {
    sdk = undefined;
  }
  if (!sdk || typeof sdk.init !== 'function') return fallback('missing');

  try {
    const res = await withTimeout(Promise.resolve(sdk.init()), opts.initTimeoutMs ?? PLATFORM_INIT_TIMEOUT_MS);
    if (res === 'timeout') return fallback('timeout');
  } catch (err) {
    return fallback('initError', err);
  }

  let environment = '';
  try {
    environment = String(sdk.environment ?? '');
  } catch {
    environment = 'disabled';
  }
  if (environment === 'disabled') return fallback('disabled');
  return new CrazyPlatform(sdk, env, environment || 'crazygames');
}
