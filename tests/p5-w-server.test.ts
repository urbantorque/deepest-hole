/**
 * Roadmap Phase 5, lane W: the World server (server/), started in-process on a random port.
 * Token verification (good, expired, wrong key, wrong game, guest, alg none, JWKS fetch and key
 * rotation), the weekly board (best of week, ranks, rollover, pruning, plausibility), rate limits,
 * CORS and body limits, and the shared field rooms (join, fill, expire, tick sanity).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createApp, type AppDeps, type WorldApp } from '../server/src/app.mjs';
import { loadConfig, type ServerConfig } from '../server/src/config.mjs';
import { originAllowed } from '../server/src/http.mjs';
import { isoWeek } from '../server/src/week.mjs';
import { makeKeys, request, signToken, startJwksServer, unsignedToken, type RawResponse, type TestKeys } from '../server/test/helpers.mjs';

const GAME = 'game-123';
/** Thursday 2026-12-03 12:00 UTC (ISO week 2026-W49). */
const T0 = Date.UTC(2026, 11, 3, 12, 0, 0);
const KEYS: TestKeys = makeKeys('ingame-auth');
const OTHER: TestKeys = makeKeys('ingame-auth');

interface Rig {
  app: WorldApp;
  base: string;
  clock: { t: number };
  advance(s: number): void;
  post(path: string, body: unknown, headers?: Record<string, string>): Promise<RawResponse>;
  get(path: string, headers?: Record<string, string>): Promise<RawResponse>;
}

const rigs: Rig[] = [];
afterEach(async () => {
  while (rigs.length) await rigs.pop()!.app.close();
});

async function rig(env: Record<string, string> = {}, deps: AppDeps = {}): Promise<Rig> {
  const cfg: ServerConfig = loadConfig({ DB_FILE: ':memory:', CG_GAME_ID: GAME, ALLOWED_ORIGINS: 'https://*.crazygames.com,http://localhost:*', ...env });
  const clock = { t: T0 };
  const app = createApp(cfg, { now: () => clock.t, jwks: deps.fetch || env.JWKS_URL ? undefined : { keys: [KEYS.jwk] }, log: () => {}, ...deps });
  const port = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;
  const r: Rig = {
    app,
    base,
    clock,
    advance(s: number) {
      clock.t += s * 1000;
    },
    post: (path, body, headers) => request(base, 'POST', path, { body, headers }),
    get: (path, headers) => request(base, 'GET', path, { headers }),
  };
  rigs.push(r);
  return r;
}

function token(user: string, name: string, opts: { keys?: TestKeys; game?: string; expS?: number; iatS?: number; now?: number; header?: Record<string, unknown> } = {}): string {
  const now = Math.floor((opts.now ?? T0) / 1000);
  return signToken(
    opts.keys ?? KEYS,
    { userId: user, gameId: opts.game ?? GAME, username: name, profilePictureUrl: '', iat: now + (opts.iatS ?? 0), exp: now + (opts.expS ?? 3600) },
    opts.header,
  );
}

describe('lane W server: ISO weeks', () => {
  it('keys weeks by UTC ISO 8601 (week 1 holds January 4th)', () => {
    expect(isoWeek(T0).key).toBe('2026-W49');
    expect(isoWeek(Date.UTC(2021, 0, 1)).key).toBe('2020-W53');
    expect(isoWeek(Date.UTC(2024, 11, 30)).key).toBe('2025-W01');
    expect(isoWeek(Date.UTC(2026, 0, 4, 23, 59)).key).toBe('2026-W01');
    const w = isoWeek(T0);
    expect(new Date(w.start).toISOString()).toBe('2026-11-30T00:00:00.000Z');
    expect(w.end - w.start).toBe(7 * 86400000);
    // Monday 00:00 UTC is the rollover.
    expect(isoWeek(Date.UTC(2026, 11, 6, 23, 59, 59)).key).toBe('2026-W49');
    expect(isoWeek(Date.UTC(2026, 11, 7, 0, 0, 0)).key).toBe('2026-W50');
  });
});

describe('lane W server: CrazyGames token verification', () => {
  it('accepts a good token and records the verified username', async () => {
    const r = await rig();
    const res = await r.post('/v1/board/submit', { token: token('u1', 'Digger_One'), depth: 120, rebirths: 0 });
    expect(res.status).toBe(200);
    expect(res.json).toMatchObject({ ok: true, week: '2026-W49', best: { depth: 120, rebirths: 0 }, rank: 1, total: 1 });
    const top = await r.get('/v1/board');
    expect(top.json.top).toEqual([{ rank: 1, name: 'Digger_One', depth: 120, rebirths: 0 }]);
    // The board never exposes CrazyGames user ids.
    expect(JSON.stringify(top.json)).not.toContain('u1');
  });

  it('also reads a bearer token from the Authorization header', async () => {
    const r = await rig();
    const res = await r.post('/v1/board/submit', { depth: 10, rebirths: 0 }, { authorization: 'Bearer ' + token('u1', 'Digger_One') });
    expect(res.status).toBe(200);
  });

  it('refuses expired, not-yet-valid, wrong-key, other-game, unsigned and malformed tokens', async () => {
    const r = await rig();
    const cases: [string, string][] = [
      [token('u1', 'A_person', { expS: -120 }), 'expired'],
      [token('u1', 'A_person', { iatS: 600 }), 'notyet'],
      [token('u1', 'A_person', { keys: OTHER }), 'signature'],
      [token('u1', 'A_person', { game: 'another-game' }), 'game'],
      [token('u1', 'A_person', { header: { kid: 'unknown-kid' } }), 'kid'],
      [unsignedToken({ userId: 'u1', gameId: GAME, exp: T0 / 1000 + 3600 }), 'alg'],
      ['not.a.token!', 'malformed'],
    ];
    for (const [tok, reason] of cases) {
      const res = await r.post('/v1/board/submit', { token: tok, depth: 5, rebirths: 0 });
      expect(res.status, reason).toBe(401);
      expect(res.json, reason).toEqual({ error: 'auth', reason });
    }
    // A signature check uses the token's exact bytes: one flipped payload character fails.
    const good = token('u1', 'A_person');
    const [h, p, s] = good.split('.');
    const forged = h + '.' + p.slice(0, -2) + (p.endsWith('A') ? 'B' : 'A') + p.slice(-1) + '.' + s;
    expect((await r.post('/v1/board/submit', { token: forged, depth: 5, rebirths: 0 })).status).toBe(401);
  });

  it('excludes guests from the World Board (no token: 401 guest) but lets them read it', async () => {
    const r = await rig();
    const res = await r.post('/v1/board/submit', { depth: 50, rebirths: 0 });
    expect(res.status).toBe(401);
    expect(res.json.reason).toBe('guest');
    const read = await r.post('/v1/board', {});
    expect(read.status).toBe(200);
    expect(read.json.guest).toBe(true);
    expect(read.json.you).toBeNull();
  });

  it('refuses every token while CG_GAME_ID is not configured', async () => {
    const r = await rig({ CG_GAME_ID: '' });
    const res = await r.post('/v1/board/submit', { token: token('u1', 'A_person'), depth: 5, rebirths: 0 });
    expect(res.json).toEqual({ error: 'auth', reason: 'nogame' });
  });

  it('fetches the JWKS once, caches it, and re-fetches when the keys rotate', async () => {
    const jwks = await startJwksServer({ keys: [KEYS.jwk] });
    try {
      const r = await rig({ JWKS_URL: jwks.url }, { fetch: globalThis.fetch });
      expect((await r.post('/v1/board/submit', { token: token('u1', 'A_person'), depth: 5, rebirths: 0 })).status).toBe(200);
      expect((await r.post('/v1/board/submit', { token: token('u2', 'B_person'), depth: 5, rebirths: 0 })).status).toBe(200);
      expect(jwks.hits()).toBe(1);
      // CrazyGames rotates to a new key under a new kid: the unknown kid triggers one re-fetch
      // (at most one a minute).
      const rotated = makeKeys('ingame-auth-2');
      jwks.set({ keys: [rotated.jwk] });
      r.advance(61);
      expect((await r.post('/v1/board/submit', { token: token('u3', 'C_person', { keys: rotated, now: r.clock.t }), depth: 5, rebirths: 0 })).status).toBe(200);
      expect(jwks.hits()).toBe(2);
      // Within a minute an unknown kid does not hammer the JWKS URL again.
      expect((await r.post('/v1/board/submit', { token: token('u4', 'D_person', { header: { kid: 'nope' }, now: r.clock.t }), depth: 5, rebirths: 0 })).status).toBe(401);
      expect(jwks.hits()).toBe(2);
    } finally {
      await jwks.close();
    }
  });

  it('treats a JWKS that cannot be reached as "no keys" (tokens refused, server keeps running)', async () => {
    const failing = (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch;
    const r = await rig({ JWKS_URL: 'https://jwks.invalid/keys' }, { fetch: failing });
    const res = await r.post('/v1/board/submit', { token: token('u1', 'A_person'), depth: 5, rebirths: 0 });
    expect(res.json).toEqual({ error: 'auth', reason: 'nokeys' });
    expect((await r.get('/health')).status).toBe(200);
  });
});

describe('lane W server: the weekly World Depth Board', () => {
  it('keeps each player best of the week and ranks deeper first, then rebirths, then who got there first', async () => {
    const r = await rig();
    const sub = (u: string, n: string, depth: number, rebirths = 0) => r.post('/v1/board/submit', { token: token(u, n, { now: r.clock.t }), depth, rebirths });
    expect((await sub('a', 'Alpha_one', 100)).json.rank).toBe(1);
    r.advance(60);
    expect((await sub('b', 'Bravo_two', 140)).json.rank).toBe(1);
    r.advance(60);
    // A lower record (another device) never lowers the best.
    expect((await sub('b', 'Bravo_two', 90)).json.best).toEqual({ depth: 140, rebirths: 0 });
    r.advance(60);
    await sub('c', 'Charlie_3', 100);
    r.advance(60);
    const res = await r.post('/v1/board', { token: token('c', 'Charlie_3', { now: r.clock.t }) });
    expect(res.json.top.map((x: { name: string }) => x.name)).toEqual(['Bravo_two', 'Alpha_one', 'Charlie_3']);
    expect(res.json.you).toEqual({ rank: 3, depth: 100, rebirths: 0 });
    expect(res.json.top[2].you).toBe(true);
    expect(res.json.total).toBe(3);
    expect(res.json.endsAt).toBe(isoWeek(T0).end);
    // Same depth, more rebirths ranks first; a rename shows on the board.
    r.advance(600);
    await sub('a', 'Alpha_renamed', 140, 1);
    const top = (await r.get('/v1/board')).json.top;
    expect(top[0]).toEqual({ rank: 1, name: 'Alpha_renamed', depth: 140, rebirths: 1 });
  });

  it('shows the top rows only, with your own rank below them', async () => {
    const r = await rig({ BOARD_ROWS: '3' });
    for (let i = 0; i < 5; i++) {
      r.advance(30);
      await r.post('/v1/board/submit', { token: token('p' + i, 'Player_' + i, { now: r.clock.t }), depth: 100 + i * 10, rebirths: 0 });
    }
    const res = await r.post('/v1/board', { token: token('p0', 'Player_0', { now: r.clock.t }) });
    expect(res.json.top).toHaveLength(3);
    expect(res.json.you).toEqual({ rank: 5, depth: 100, rebirths: 0 });
    expect(res.json.total).toBe(5);
  });

  it('rolls over at Monday 00:00 UTC and prunes weeks past the retention', async () => {
    const r = await rig();
    await r.post('/v1/board/submit', { token: token('a', 'Alpha_one'), depth: 300, rebirths: 0 });
    // Next Monday: a fresh board.
    r.clock.t = Date.UTC(2026, 11, 7, 0, 0, 1);
    let res = await r.get('/v1/board');
    expect(res.json.week).toBe('2026-W50');
    expect(res.json.top).toEqual([]);
    const sub = await r.post('/v1/board/submit', { token: token('a', 'Alpha_one', { now: r.clock.t }), depth: 310, rebirths: 0 });
    expect(sub.json).toMatchObject({ week: '2026-W50', rank: 1, best: { depth: 310 } });
    // Two weeks kept: W49 still stored, W48 and older pruned.
    expect(r.app.board!.prune(r.clock.t, 2)).toBe(0);
    r.clock.t = Date.UTC(2026, 11, 14, 1, 0, 0);
    expect(r.app.board!.prune(r.clock.t, 2)).toBe(1);
    res = await r.get('/v1/board');
    expect(res.json.week).toBe('2026-W51');
  });

  it('refuses implausible records: out of range, not integers, huge jumps within seconds', async () => {
    const r = await rig({ MAX_DEPTH: '5000' });
    // 16 s between submissions (refused ones count against the per-user rate limit too).
    const sub = (body: Record<string, unknown>) => {
      r.advance(16);
      return r.post('/v1/board/submit', { token: token('a', 'Alpha_one', { now: r.clock.t }), ...body });
    };
    expect((await sub({ depth: -1, rebirths: 0 })).status).toBe(400);
    expect((await sub({ depth: 5001, rebirths: 0 })).status).toBe(400);
    expect((await sub({ depth: '100', rebirths: 0 })).status).toBe(400);
    expect((await sub({ depth: 100, rebirths: 1.5 })).status).toBe(400);
    expect((await sub({ depth: 100, rebirths: -2 })).json).toEqual({ error: 'invalid', reason: 'rebirths' });
    // First submission: anything in range is fine (the player dug before the board existed).
    expect((await sub({ depth: 1200, rebirths: 2 })).status).toBe(200);
    // 16 s later: +2,000 m is a huge jump; 32 s later, +3 rebirths too.
    expect((await sub({ depth: 3200, rebirths: 2 })).json).toEqual({ error: 'implausible', reason: 'depth' });
    expect((await sub({ depth: 1250, rebirths: 5 })).json).toEqual({ error: 'implausible', reason: 'rebirths' });
    // A normal step forward is accepted (one more rebirth is always allowed).
    expect((await sub({ depth: 1300, rebirths: 3 })).status).toBe(200);
    // After a long break a big step is plausible again.
    r.advance(3 * 3600);
    expect((await sub({ depth: 4800, rebirths: 4 })).status).toBe(200);
  });
});

describe('lane W server: rate limits, CORS, bodies', () => {
  it('limits submissions per user (429 with Retry-After)', async () => {
    const r = await rig();
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await r.post('/v1/board/submit', { token: token('a', 'Alpha_one'), depth: 10 + i, rebirths: 0 })).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
    const res = await r.post('/v1/board/submit', { token: token('a', 'Alpha_one'), depth: 20, rebirths: 0 });
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    // Another user is not affected; time refills the bucket.
    expect((await r.post('/v1/board/submit', { token: token('b', 'Bravo_two'), depth: 10, rebirths: 0 })).status).toBe(200);
    r.advance(16);
    expect((await r.post('/v1/board/submit', { token: token('a', 'Alpha_one', { now: r.clock.t }), depth: 30, rebirths: 0 })).status).toBe(200);
  });

  it('limits board reads per IP and ticks per session', async () => {
    const r = await rig();
    const reads: number[] = [];
    for (let i = 0; i < 8; i++) reads.push((await r.get('/v1/board')).status);
    expect(reads.slice(0, 6).every((s) => s === 200)).toBe(true);
    expect(reads.slice(6)).toEqual([429, 429]);
    const j = await r.post('/v1/field/join', { field: 1, depth: 3 });
    const ticks: number[] = [];
    for (let i = 0; i < 10; i++) ticks.push((await r.post('/v1/field/tick', { sid: j.json.sid, depth: 3 })).status);
    expect(ticks.filter((s) => s === 429).length).toBeGreaterThan(0);
    r.advance(1);
    expect((await r.post('/v1/field/tick', { sid: j.json.sid, depth: 3 })).status).toBe(200);
  });

  it('answers only configured origins (exact, *.subdomain, any port); no Origin is fine', async () => {
    expect(originAllowed('https://deepest-hole.game-files.crazygames.com', ['https://*.crazygames.com'])).toBe(true);
    expect(originAllowed('https://crazygames.com', ['https://*.crazygames.com'])).toBe(false);
    expect(originAllowed('https://evilcrazygames.com', ['https://*.crazygames.com'])).toBe(false);
    expect(originAllowed('https://crazygames.com.evil.io', ['https://*.crazygames.com'])).toBe(false);
    expect(originAllowed('http://x.crazygames.com', ['https://*.crazygames.com'])).toBe(false);
    expect(originAllowed('capacitor://app.crazygames.com', ['capacitor://*.crazygames.com'])).toBe(true);
    expect(originAllowed('http://localhost:5173', ['http://localhost:*'])).toBe(true);
    expect(originAllowed('http://localhost:5173', ['http://localhost:4173'])).toBe(false);
    expect(originAllowed('https://someone.github.io', ['https://someone.github.io'])).toBe(true);
    expect(originAllowed('null', ['https://*.crazygames.com'])).toBe(false);

    const r = await rig();
    const ok = await r.get('/v1/board', { origin: 'https://deepest-hole.game-files.crazygames.com' });
    expect(ok.status).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe('https://deepest-hole.game-files.crazygames.com');
    expect(ok.headers.vary).toBe('Origin');
    const bad = await r.get('/v1/board', { origin: 'https://evil.example' });
    expect(bad.status).toBe(403);
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
    const pre = await request(r.base, 'OPTIONS', '/v1/board/submit', { headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
    expect(pre.status).toBe(204);
    expect(pre.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(pre.headers['access-control-max-age']).toBe('7200');
    expect((await r.get('/health')).status).toBe(200);
  });

  it('refuses large and broken bodies, unknown paths and the wrong method', async () => {
    const r = await rig();
    const big = await r.post('/v1/board/submit', { token: 'x'.repeat(5000), depth: 1, rebirths: 0 });
    expect(big.status).toBe(413);
    expect((await r.post('/v1/board/submit', '{not json')).status).toBe(400);
    expect((await r.post('/v1/board/submit', '[1,2]')).status).toBe(400);
    expect((await r.get('/v1/nope')).status).toBe(404);
    expect((await r.get('/v1/field/tick')).status).toBe(405);
  });

  it('switches features off by environment (503, the game falls back quietly)', async () => {
    const r = await rig({ BOARD: '0', SHARED_FIELDS: 'off' });
    expect((await r.get('/v1/board')).status).toBe(503);
    expect((await r.post('/v1/field/join', { field: 1 })).status).toBe(503);
    expect((await r.get('/health')).json).toMatchObject({ board: false, sharedFields: false });
  });
});

describe('lane W server: shared field rooms', () => {
  it('joins the newest room of the field with space, opens a new one when full', async () => {
    const r = await rig({ ROOM_SIZE: '3' });
    const join = (body: Record<string, unknown>) => r.post('/v1/field/join', { field: 2, depth: 10, ...body });
    const a = await join({ token: token('a', 'Alpha_one') });
    expect(a.status).toBe(200);
    expect(a.json).toMatchObject({ room: 'r1', field: 2, tickMs: 500, size: 3, players: [] });
    expect(a.json.me).toMatchObject({ name: 'Alpha_one', guest: false, n: 0 });
    const b = await join({});
    expect(b.json.room).toBe('r1');
    expect(b.json.me.guest).toBe(true);
    expect(b.json.me.n).toBeGreaterThanOrEqual(1000);
    expect(b.json.me.n).toBeLessThan(10000);
    expect(b.json.me.name).toBeNull();
    // The guest sees the signed-in player, by a per-session id (never the CrazyGames id).
    expect(b.json.players).toHaveLength(1);
    expect(b.json.players[0]).toMatchObject({ name: 'Alpha_one', guest: false, depth: 10 });
    expect(b.json.players[0].id).toMatch(/^[0-9a-f]{8}$/);
    expect(JSON.stringify(b.json)).not.toContain('"a"');
    const c = await join({});
    expect(c.json.room).toBe('r1');
    const d = await join({});
    expect(d.json.room).toBe('r2');
    // Another field never shares a room.
    const e = await r.post('/v1/field/join', { field: 3, depth: 1 });
    expect(e.json.room).toBe('r3');
    // A slot frees up: the newest room with space (r2) is preferred, then r1 refills.
    await r.post('/v1/field/leave', { sid: c.json.sid });
    expect((await join({})).json.room).toBe('r2');
    expect((await join({})).json.room).toBe('r2');
    expect((await join({})).json.room).toBe('r1');
  });

  it('keeps one presence per CrazyGames user (joining again replaces the old session)', async () => {
    const r = await rig();
    const first = await r.post('/v1/field/join', { field: 1, token: token('a', 'Alpha_one') });
    const again = await r.post('/v1/field/join', { field: 1, token: token('a', 'Alpha_one') });
    expect(again.status).toBe(200);
    expect((await r.post('/v1/field/tick', { sid: first.json.sid, depth: 1 })).status).toBe(404);
    expect(r.app.rooms.stats().players).toBe(1);
  });

  it('ticks return the other players; silent members expire and empty rooms go', async () => {
    const r = await rig();
    const a = await r.post('/v1/field/join', { field: 1, depth: 5, token: token('a', 'Alpha_one') });
    const b = await r.post('/v1/field/join', { field: 1, depth: 8, ls: 1, lt: 0.25, ld: 4, rb: 2 });
    r.advance(0.5);
    const t = await r.post('/v1/field/tick', { sid: a.json.sid, depth: 6, ls: 0 });
    expect(t.status).toBe(200);
    expect(t.json.players).toHaveLength(1);
    expect(t.json.players[0]).toMatchObject({ guest: true, depth: 8, ls: 1, lt: 0.25, ld: 4, rb: 2, age: 500 });
    // b goes silent; a keeps ticking.
    for (let i = 0; i < 32; i++) {
      r.advance(0.5);
      await r.post('/v1/field/tick', { sid: a.json.sid, depth: 6 });
    }
    r.app.housekeeping();
    const after = await r.post('/v1/field/tick', { sid: a.json.sid, depth: 6 });
    expect(after.json.players).toEqual([]);
    expect((await r.post('/v1/field/tick', { sid: b.json.sid, depth: 9 })).json).toEqual({ error: 'gone' });
    // a goes silent too: the room is deleted.
    r.advance(20);
    r.app.housekeeping();
    expect(r.app.rooms.stats()).toMatchObject({ rooms: 0, players: 0 });
    expect((await r.post('/v1/field/tick', { sid: a.json.sid, depth: 6 })).status).toBe(404);
  });

  it('sanity: a hole never gets shallower and grows only plausibly fast', async () => {
    const r = await rig();
    const a = await r.post('/v1/field/join', { field: 1, depth: 50 });
    const b = await r.post('/v1/field/join', { field: 1, depth: 0 });
    r.advance(0.5);
    // 50 -> 2,000 m in half a second: clamped to 50 + 15 x 0.5 + 5.
    let t = await r.post('/v1/field/tick', { sid: a.json.sid, depth: 2000 });
    expect(t.json.depth).toBe(62.5);
    r.advance(0.5);
    t = await r.post('/v1/field/tick', { sid: a.json.sid, depth: 10 });
    expect(t.json.depth).toBe(62.5);
    r.advance(0.5);
    t = await r.post('/v1/field/tick', { sid: a.json.sid, depth: 64, ls: 9, lt: 7, ld: 'x' });
    expect(t.json.depth).toBe(64);
    const seen = await r.post('/v1/field/tick', { sid: b.json.sid, depth: 0 });
    expect(seen.json.players[0]).toMatchObject({ depth: 64, ls: 0, lt: 1, ld: 1 });
    expect(r.app.rooms.stats().clamps).toBe(1);
    // Bad joins.
    expect((await r.post('/v1/field/join', { field: 0 })).status).toBe(400);
    expect((await r.post('/v1/field/join', { field: 1.5 })).status).toBe(400);
    expect((await r.post('/v1/field/tick', {})).status).toBe(400);
  });

  it('a token that fails verification joins as a guest', async () => {
    const r = await rig();
    const j = await r.post('/v1/field/join', { field: 1, token: token('a', 'Alpha_one', { expS: -600 }) });
    expect(j.status).toBe(200);
    expect(j.json.me.guest).toBe(true);
  });
});
