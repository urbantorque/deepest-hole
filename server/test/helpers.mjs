/**
 * Test helpers for the World server (vitest, tests/p5-w-*.test.ts): throwaway RSA keys, tokens
 * signed like CrazyGames user tokens, a tiny JWKS server, and raw HTTP requests (node:http, so a
 * test can set the Origin header). Never used by the server itself.
 */
import { generateKeyPairSync, sign } from 'node:crypto';
import { createServer, request as httpRequest } from 'node:http';

/** A fresh RSA key pair and its public JWK (kid default `ingame-auth`). */
export function makeKeys(kid = 'ingame-auth') {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pub = publicKey.export({ format: 'jwk' });
  return { privateKey, jwk: { kty: 'RSA', n: pub.n, e: pub.e, kid, alg: 'RS256', use: 'sig' } };
}

const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');

/** Sign `payload` with RS256 (header overrides allowed, e.g. a wrong kid or alg). */
export function signToken(keys, payload, header = {}) {
  const input = enc({ alg: 'RS256', typ: 'JWT', kid: keys.jwk.kid, ...header }) + '.' + enc(payload);
  return input + '.' + sign('RSA-SHA256', Buffer.from(input), keys.privateKey).toString('base64url');
}

/** An unsigned token (alg none). */
export function unsignedToken(payload) {
  return enc({ alg: 'none', typ: 'JWT' }) + '.' + enc(payload) + '.' + Buffer.from('x').toString('base64url');
}

/** Serve a JWKS document on a random local port; counts hits. */
export function startJwksServer(doc) {
  let current = doc;
  let hits = 0;
  const server = createServer((req, res) => {
    hits++;
    const body = JSON.stringify(current);
    res.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
    res.end(body);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const a = server.address();
      resolve({
        url: `http://127.0.0.1:${a.port}/.well-known/jwks.json`,
        hits: () => hits,
        set: (d) => {
          current = d;
        },
        close: () => new Promise((r) => server.close(() => r())),
      });
    });
  });
}

/**
 * A raw request. `body` objects are sent as JSON text with content-type text/plain (like the
 * game), strings as they are.
 */
export function request(base, method, path, opts = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(path, base);
    const data = opts.body === undefined ? null : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body);
    const headers = { ...(opts.headers || {}) };
    if (data !== null) {
      headers['content-type'] = headers['content-type'] || 'text/plain;charset=UTF-8';
      headers['content-length'] = Buffer.byteLength(data);
    }
    const req = httpRequest({ hostname: u.hostname, port: u.port, path: u.pathname + u.search, method, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = null;
        }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (data !== null) req.write(data);
    req.end();
  });
}
