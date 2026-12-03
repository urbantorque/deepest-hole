/**
 * Roadmap Phase 5, lane W. Where the World server is, if anywhere. Off by default.
 *
 * Order: BALANCE.online.url, else the build's VITE_DH_ONLINE_URL; shared fields: BALANCE.online
 * .sharedFields, else VITE_DH_SHARED=1. Then the platform's onlineOverride() (MockPlatform only:
 * ?online=<url|off>, ?shared=1|0 for local tests), so no URL on CrazyGames can send a real token
 * anywhere else. Only http(s) URLs count; anything else means off.
 */
import { BALANCE } from '../config/balance';
import type { Platform } from '../core/contracts';

export interface OnlineConfig {
  /** Base URL without a trailing slash ('' = off). */
  url: string;
  /** Shared fields on (only with a URL). */
  shared: boolean;
}

/** The build's env (Vite inlines import.meta.env.*; undefined in Node tools and tests). */
function buildEnv(): Record<string, string | boolean | undefined> {
  const env = import.meta.env;
  return env ? { VITE_DH_ONLINE_URL: env.VITE_DH_ONLINE_URL, VITE_DH_SHARED: env.VITE_DH_SHARED } : {};
}

/** A usable http(s) base URL, or ''. */
export function cleanUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s || s.length > 300) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    return (u.origin + u.pathname).replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function resolveOnlineConfig(
  platform: Platform | null | undefined,
  base: { url: string; sharedFields: boolean } = BALANCE.online,
  env: Record<string, string | boolean | undefined> = buildEnv(),
): OnlineConfig {
  let url = cleanUrl(base.url) || cleanUrl(env.VITE_DH_ONLINE_URL);
  let shared = base.sharedFields === true || env.VITE_DH_SHARED === '1' || env.VITE_DH_SHARED === 'true';
  let o: { url: string | null; shared: boolean | null } | null = null;
  try {
    o = platform && typeof platform.onlineOverride === 'function' ? platform.onlineOverride() : null;
  } catch {
    o = null;
  }
  if (o) {
    if (o.url !== null) url = o.url === 'off' || o.url === '0' ? '' : cleanUrl(o.url);
    if (o.shared !== null) shared = o.shared;
  }
  return { url, shared: !!url && shared };
}
