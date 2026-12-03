#!/usr/bin/env node
/**
 * Local test tokens (never for production). Creates a throwaway RSA key pair in DATA_DIR (default
 * ./data) the first time, writes its public JWKS to data/dev-jwks.json, and prints a token signed
 * like a CrazyGames user token (RS256, kid `ingame-auth`, payload userId/gameId/username/iat/exp).
 *
 *   node tools/devtoken.mjs                      -> a token for "Tester_One" (userId dev-1)
 *   node tools/devtoken.mjs --user dev-2 --name Tester_Two --game local-dev --hours 12
 *
 * Run the server with JWKS_FILE=./data/dev-jwks.json CG_GAME_ID=local-dev to accept these, and open
 * the game with ?online=http://localhost:8787&mockToken=<token>.
 */
import { createPrivateKey, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}

const dir = resolve(process.env.DATA_DIR || './data');
mkdirSync(dir, { recursive: true });
const keyFile = join(dir, 'dev-key.pem');
const jwksFile = join(dir, 'dev-jwks.json');
const kid = 'ingame-auth';

if (!existsSync(keyFile)) {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  writeFileSync(keyFile, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  const jwk = publicKey.export({ format: 'jwk' });
  writeFileSync(jwksFile, JSON.stringify({ keys: [{ kty: 'RSA', n: jwk.n, e: jwk.e, kid, alg: 'RS256', use: 'sig' }] }, null, 2));
  console.error(`[devtoken] new dev key: ${keyFile} (public JWKS: ${jwksFile})`);
}
const key = createPrivateKey(readFileSync(keyFile, 'utf8'));
const now = Math.floor(Date.now() / 1000);
const payload = {
  userId: arg('user', 'dev-1'),
  gameId: arg('game', 'local-dev'),
  username: arg('name', 'Tester_One'),
  profilePictureUrl: '',
  iat: now,
  exp: now + Math.round(Number(arg('hours', '1')) * 3600),
};
const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const input = enc({ alg: 'RS256', typ: 'JWT', kid }) + '.' + enc(payload);
const sig = sign('RSA-SHA256', Buffer.from(input), key).toString('base64url');
process.stdout.write(input + '.' + sig + '\n');
