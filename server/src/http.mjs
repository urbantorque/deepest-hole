/**
 * Small HTTP helpers: CORS origin patterns, size-limited JSON bodies, JSON replies, client IPs.
 */

/**
 * Does `origin` match one of the patterns? Patterns: an exact origin (`https://x.github.io`),
 * a subdomain wildcard (`https://*.crazygames.com`: any subdomain, never the bare domain or a
 * look-alike such as `https://evilcrazygames.com`), or any port (`http://localhost:*`).
 * @param {string} origin
 * @param {readonly string[]} patterns
 */
export function originAllowed(origin, patterns) {
  if (typeof origin !== 'string' || !origin || origin === 'null' || origin.length > 300) return false;
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/:?#]+)(?::(\d{1,5}))?$/i.exec(origin);
  if (!m) return false;
  const scheme = m[1].toLowerCase();
  const host = m[2].toLowerCase();
  const port = m[3] ?? '';
  for (const raw of patterns) {
    const p = /^([a-z][a-z0-9+.-]*):\/\/([^/:?#]+)(?::(\d{1,5}|\*))?$/i.exec(String(raw).trim());
    if (!p || p[1].toLowerCase() !== scheme) continue;
    const ph = p[2].toLowerCase();
    const pp = p[3] ?? '';
    if (pp !== '*' && pp !== port) continue;
    if (ph.startsWith('*.')) {
      const base = ph.slice(1); // ".crazygames.com"
      if (host.endsWith(base) && host.length > base.length) return true;
    } else if (ph === host) return true;
  }
  return false;
}

/**
 * Read a JSON object body of at most `limit` bytes. Any content type is accepted (the game posts
 * text/plain so browsers send no CORS preflight).
 * @returns {Promise<{ ok: true, value: Record<string, unknown> } | { ok: false, status: number, error: string }>}
 */
export function readJson(req, limit) {
  return new Promise((resolve) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      req.resume();
      resolve({ ok: false, status: 413, error: 'too_large' });
      return;
    }
    const chunks = [];
    let size = 0;
    let done = false;
    const finish = (v) => {
      if (done) return;
      done = true;
      resolve(v);
    };
    req.on('data', (c) => {
      if (done) return;
      size += c.length;
      if (size > limit) {
        chunks.length = 0;
        finish({ ok: false, status: 413, error: 'too_large' });
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (done) return;
      if (size === 0) return finish({ ok: true, value: {} });
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (!v || typeof v !== 'object' || Array.isArray(v)) return finish({ ok: false, status: 400, error: 'bad_json' });
        finish({ ok: true, value: v });
      } catch {
        finish({ ok: false, status: 400, error: 'bad_json' });
      }
    });
    req.on('error', () => finish({ ok: false, status: 400, error: 'bad_body' }));
    req.on('aborted', () => finish({ ok: false, status: 400, error: 'aborted' }));
  });
}

/** Send a JSON reply (no caching, no sniffing). */
export function sendJson(res, status, body, headers = {}) {
  if (res.headersSent) return;
  const data = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(data),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  });
  res.end(data);
}

/**
 * The client's address: the socket's, or behind `trustProxy` proxies the Nth entry from the right
 * of X-Forwarded-For (the left part of that header is whatever the client wrote).
 */
export function clientIp(req, trustProxy) {
  const sock = (req.socket && req.socket.remoteAddress) || 'unknown';
  if (!trustProxy) return sock;
  const xff = req.headers['x-forwarded-for'];
  const raw = Array.isArray(xff) ? xff.join(',') : typeof xff === 'string' ? xff : '';
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length < trustProxy) return sock;
  return parts[parts.length - trustProxy] || sock;
}

/** A bearer token from Authorization, else body.token. */
export function tokenOf(req, body) {
  const h = req.headers.authorization;
  if (typeof h === 'string') {
    const m = /^Bearer\s+(\S+)$/i.exec(h.trim());
    if (m) return m[1];
  }
  return body && typeof body.token === 'string' && body.token ? body.token : null;
}
