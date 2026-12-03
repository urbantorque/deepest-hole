/**
 * CrazyGames user token verification (RS256 JWT) with node:crypto only.
 *
 * Source: docs.crazygames.com/sdk/user ("getUserToken", checked for Roadmap Phase 5):
 *  - The game asks `user.getUserToken({ signingKeyType: 'IN_GAME_AUTH' })`; the token lives 1 hour
 *    and the SDK refreshes it, so clients fetch a fresh one each time and never store it.
 *  - Payload: userId, gameId, username, profilePictureUrl, iat, exp.
 *  - Verify with RS256 against the JWKS at https://userportal.crazygames.com/.well-known/jwks.json
 *    (kid `ingame-auth`; `ingame-auth-legacy` for tokens asked without a signing key).
 *  - The server MUST check that the payload's gameId is this game's id, else a token made in
 *    another game would sign in here.
 *  - The docs name no issuer or audience claim, so none is checked.
 * Keys are cached (default 6 h) and re-fetched (at most once a minute) when a token names an
 * unknown kid or a signature fails, so a key rotation heals itself.
 */
import { createPublicKey, verify as rsaVerify } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const B64URL = /^[A-Za-z0-9_-]+$/;
/** CrazyGames usernames: 6-20 letters, digits, '.' and '_' (docs). We accept 1-24 of those. */
const USERNAME = /^[A-Za-z0-9._]{1,24}$/;

/** Split and decode a compact JWS. Null when it is not one. */
export function decodeJwt(token) {
  if (typeof token !== 'string' || token.length < 10 || token.length > 8192) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts.every((p) => p.length > 0 && B64URL.test(p))) return null;
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (!header || typeof header !== 'object' || Array.isArray(header)) return null;
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    return { header, payload, signingInput: parts[0] + '.' + parts[1], signature: Buffer.from(parts[2], 'base64url') };
  } catch {
    return null;
  }
}

/** The public RSA signing keys of a JWKS document, by kid ('' when a key has none). */
export function keysFromJwks(doc) {
  const out = new Map();
  const list = doc && Array.isArray(doc.keys) ? doc.keys : [];
  for (const jwk of list) {
    if (!jwk || jwk.kty !== 'RSA' || typeof jwk.n !== 'string' || typeof jwk.e !== 'string') continue;
    if (jwk.use !== undefined && jwk.use !== 'sig') continue;
    if (jwk.alg !== undefined && jwk.alg !== 'RS256') continue;
    try {
      const key = createPublicKey({ key: { kty: 'RSA', n: jwk.n, e: jwk.e }, format: 'jwk' });
      if (key.asymmetricKeyType !== 'rsa') continue;
      out.set(typeof jwk.kid === 'string' ? jwk.kid : '', key);
    } catch {
      /* skip a broken key */
    }
  }
  return out;
}

/** A display-safe CrazyGames username, or null. */
export function cleanUsername(v) {
  if (typeof v !== 'string') return null;
  const s = v.trim();
  return USERNAME.test(s) ? s : null;
}

/**
 * @param {{
 *   gameId: string,
 *   jwksUrl?: string,
 *   jwksFile?: string,
 *   jwks?: { keys: unknown[] },
 *   fetch?: typeof fetch,
 *   now?: () => number,
 *   cacheMs?: number,
 *   refetchMs?: number,
 *   leewayS?: number,
 *   timeoutMs?: number,
 *   log?: (msg: string) => void,
 * }} opts
 */
export function createVerifier(opts) {
  const now = opts.now ?? Date.now;
  const fetchFn = opts.fetch ?? globalThis.fetch;
  const cacheMs = opts.cacheMs ?? 6 * 3600 * 1000;
  const refetchMs = opts.refetchMs ?? 60 * 1000;
  const leewayS = opts.leewayS ?? 30;
  const timeoutMs = opts.timeoutMs ?? 5000;
  const log = opts.log ?? (() => {});
  let keys = opts.jwks ? keysFromJwks(opts.jwks) : new Map();
  let loadedAt = opts.jwks ? now() : 0;
  let triedAt = opts.jwks ? now() : -Infinity;
  /** @type {Promise<void> | null} */
  let loading = null;
  const stats = { ok: 0, failed: 0, fetches: 0 };

  async function fetchDoc() {
    if (opts.jwksFile) return JSON.parse(await readFile(opts.jwksFile, 'utf8'));
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchFn(opts.jwksUrl, { signal: ctl.signal, headers: { accept: 'application/json' } });
      if (!res.ok) throw new Error('JWKS HTTP ' + res.status);
      return await res.json();
    } finally {
      clearTimeout(timer);
    }
  }

  /** (Re)load the keys; concurrent callers share one fetch; at most one attempt per refetchMs unless the cache is empty. */
  function load(force) {
    if (opts.jwks) return Promise.resolve();
    if (loading) return loading;
    const t = now();
    const stale = t - loadedAt > cacheMs;
    if (!force && !stale && keys.size > 0) return Promise.resolve();
    // With keys in hand, at most one re-fetch per refetchMs; with none (JWKS down), one per 5 s.
    if (t - triedAt < (keys.size > 0 ? refetchMs : Math.min(refetchMs, 5000))) return Promise.resolve();
    triedAt = t;
    stats.fetches++;
    loading = fetchDoc()
      .then((doc) => {
        const next = keysFromJwks(doc);
        if (next.size > 0) {
          keys = next;
          loadedAt = now();
        } else log('[jwt] JWKS had no usable RS256 keys');
      })
      .catch((err) => log('[jwt] JWKS fetch failed: ' + (err && err.message ? err.message : String(err))))
      .finally(() => {
        loading = null;
      });
    return loading;
  }

  function candidates(kid) {
    if (typeof kid === 'string') {
      const k = keys.get(kid);
      return k ? [k] : [];
    }
    return [...keys.values()];
  }

  function checkSig(dec, list) {
    const data = Buffer.from(dec.signingInput, 'utf8');
    for (const key of list) {
      try {
        if (rsaVerify('RSA-SHA256', data, key, dec.signature)) return true;
      } catch {
        /* try the next key */
      }
    }
    return false;
  }

  /**
   * Verify a CrazyGames user token.
   * @returns {Promise<{ ok: true, user: { userId: string, username: string | null, gameId: string } } | { ok: false, reason: string }>}
   */
  async function verify(token) {
    const fail = (reason) => {
      stats.failed++;
      return { ok: false, reason };
    };
    if (!opts.gameId) return fail('nogame');
    const dec = decodeJwt(token);
    if (!dec) return fail('malformed');
    if (dec.header.alg !== 'RS256') return fail('alg');
    const kid = dec.header.kid;
    if (kid !== undefined && typeof kid !== 'string') return fail('kid');
    // Claims first (cheap): an expired token never costs a JWKS fetch.
    const p = dec.payload;
    const t = now() / 1000;
    if (typeof p.exp !== 'number' || !Number.isFinite(p.exp)) return fail('claims');
    if (t >= p.exp + leewayS) return fail('expired');
    if (typeof p.iat === 'number' && p.iat > t + leewayS) return fail('notyet');
    if (typeof p.nbf === 'number' && p.nbf > t + leewayS) return fail('notyet');
    await load(false);
    let list = candidates(kid);
    let good = list.length > 0 && checkSig(dec, list);
    if (!good) {
      // Unknown kid or a failed signature: the keys may have rotated. Re-fetch (rate-limited) once.
      await load(true);
      list = candidates(kid);
      good = list.length > 0 && checkSig(dec, list);
    }
    if (!good) return fail(list.length === 0 ? (keys.size === 0 ? 'nokeys' : 'kid') : 'signature');
    if (String(p.gameId ?? '') !== opts.gameId) return fail('game');
    const userId = typeof p.userId === 'string' || typeof p.userId === 'number' ? String(p.userId) : '';
    if (!userId || userId.length > 128) return fail('claims');
    stats.ok++;
    return { ok: true, user: { userId, username: cleanUsername(p.username), gameId: String(p.gameId) } };
  }

  return {
    verify,
    /** Warm the key cache at start (never throws). */
    preload: () => load(false),
    stats: () => ({ ...stats, keys: keys.size }),
  };
}
