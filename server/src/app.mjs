/**
 * Deepest Hole World server: one process, node:http, no dependencies.
 *
 * Endpoints (JSON bodies; the game posts them as text/plain so browsers skip the CORS preflight):
 *   GET  /health                 -> { ok, week, board, sharedFields }
 *   GET  /v1/board               -> this week's top rows (public)
 *   POST /v1/board               { token? } -> top rows + your rank when the token is valid
 *   POST /v1/board/submit        { token, depth, rebirths } -> { ok, week, best, rank, total }
 *   POST /v1/field/join          { token?, field, depth, ls, lt, ld, rb } -> { sid, room, me, players, tickMs, size }
 *   POST /v1/field/tick          { sid, depth, ls, lt, ld, rb } -> { players, depth } | 404 { error: 'gone' }
 *   POST /v1/field/leave         { sid } -> { ok }
 * Errors: 400 bad input, 401 auth (board only: guests cannot submit), 403 origin, 404, 413 body,
 * 422 implausible, 429 rate (Retry-After), 503 feature off.
 */
import { createServer } from 'node:http';
import { openBoard } from './board.mjs';
import { createVerifier } from './jwt.mjs';
import { createLimiter } from './ratelimit.mjs';
import { createRooms } from './rooms.mjs';
import { clientIp, originAllowed, readJson, sendJson, tokenOf } from './http.mjs';
import { isoWeek } from './week.mjs';

/**
 * @param {ReturnType<typeof import('./config.mjs').loadConfig>} cfg
 * @param {{ now?: () => number, fetch?: typeof fetch, jwks?: { keys: unknown[] }, log?: (msg: string) => void, verifier?: { verify(token: string): Promise<any> } }} deps
 */
export function createApp(cfg, deps = {}) {
  const now = deps.now ?? Date.now;
  const log = deps.log ?? ((msg) => console.log(msg));
  const verifier =
    deps.verifier ??
    createVerifier({ gameId: cfg.gameId, jwksUrl: cfg.jwksUrl, jwksFile: cfg.jwksFile || undefined, jwks: deps.jwks, fetch: deps.fetch, now, log });
  const board = cfg.board
    ? openBoard({
        file: cfg.dbFile,
        rows: cfg.boardRows,
        maxDepth: cfg.maxDepth,
        maxRebirths: cfg.maxRebirths,
        recordRateMps: cfg.recordRateMps,
        recordSlackM: cfg.recordSlackM,
        rebirthEveryS: cfg.rebirthEveryS,
      })
    : null;
  const rooms = createRooms({
    size: cfg.roomSize,
    memberTimeoutMs: cfg.memberTimeoutS * 1000,
    rateMps: cfg.fieldRateMps,
    slackM: cfg.fieldSlackM,
    maxDepth: cfg.maxDepth,
    maxRebirths: cfg.maxRebirths,
    now,
  });
  // Rate limits (token buckets). Per IP generous enough for a school behind one NAT; per user and
  // per session tight around what the game actually sends.
  const lim = {
    ip: createLimiter({ ratePerS: 40, burst: 80, now }),
    boardIp: createLimiter({ ratePerS: 1, burst: 6, now }),
    submitUser: createLimiter({ ratePerS: 1 / 15, burst: 3, now }),
    joinIp: createLimiter({ ratePerS: 1, burst: 10, now }),
    joinUser: createLimiter({ ratePerS: 1 / 5, burst: 3, now }),
    tickSid: createLimiter({ ratePerS: 4, burst: 8, now }),
  };

  function limited(res, waitS, cors) {
    sendJson(res, 429, { error: 'rate', retryAfter: waitS }, { ...cors, 'retry-after': String(waitS) });
  }

  async function identify(token) {
    if (!token) return null;
    const v = await verifier.verify(token);
    return v.ok ? v.user : null;
  }

  async function handle(req, res) {
    const url = new URL(req.url || '/', 'http://local');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
    /** @type {Record<string, string>} */
    const cors = { vary: 'Origin' };
    if (origin) {
      if (!originAllowed(origin, cfg.origins)) {
        sendJson(res, 403, { error: 'origin' }, cors);
        return;
      }
      cors['access-control-allow-origin'] = origin;
    }
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        ...cors,
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': 'content-type, authorization',
        'access-control-max-age': '7200',
        'content-length': '0',
      });
      res.end();
      return;
    }
    const ip = clientIp(req, cfg.trustProxy);
    const w = lim.ip.take(ip);
    if (w) return limited(res, w, cors);

    if (req.method === 'GET' && (path === '/health' || path === '/')) {
      sendJson(res, 200, { ok: true, week: isoWeek(now()).key, board: !!board, sharedFields: cfg.sharedFields }, cors);
      return;
    }
    const isBoard = path === '/v1/board' || path === '/v1/board/submit';
    const isField = path === '/v1/field/join' || path === '/v1/field/tick' || path === '/v1/field/leave';
    if (!isBoard && !isField) {
      sendJson(res, 404, { error: 'not_found' }, cors);
      return;
    }
    if ((isBoard && !board) || (isField && !cfg.sharedFields)) {
      sendJson(res, 503, { error: 'off' }, cors);
      return;
    }
    if (path === '/v1/board' && req.method === 'GET') {
      const bw = lim.boardIp.take(ip);
      if (bw) return limited(res, bw, cors);
      sendJson(res, 200, { ...board.top(now(), null), guest: true }, cors);
      return;
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { error: 'method' }, { ...cors, allow: 'POST, OPTIONS' });
      return;
    }
    const body = await readJson(req, cfg.bodyLimit);
    if (!body.ok) {
      sendJson(res, body.status, { error: body.error }, body.status === 413 ? { ...cors, connection: 'close' } : cors);
      return;
    }
    const b = body.value;

    if (path === '/v1/board') {
      const bw = lim.boardIp.take(ip);
      if (bw) return limited(res, bw, cors);
      const user = await identify(tokenOf(req, b));
      sendJson(res, 200, { ...board.top(now(), user ? user.userId : null), guest: !user }, cors);
      return;
    }

    if (path === '/v1/board/submit') {
      const token = tokenOf(req, b);
      if (!token) {
        sendJson(res, 401, { error: 'auth', reason: 'guest' }, cors);
        return;
      }
      const v = await verifier.verify(token);
      if (!v.ok) {
        sendJson(res, 401, { error: 'auth', reason: v.reason }, cors);
        return;
      }
      const uw = lim.submitUser.take(v.user.userId);
      if (uw) return limited(res, uw, cors);
      const r = board.submit({
        userId: v.user.userId,
        name: v.user.username ?? 'Player',
        depth: b.depth,
        rebirths: b.rebirths,
        now: now(),
      });
      if (!r.ok) {
        sendJson(res, r.error === 'invalid' ? 400 : 422, { error: r.error, reason: r.reason }, cors);
        return;
      }
      sendJson(res, 200, r, cors);
      return;
    }

    if (path === '/v1/field/join') {
      const jw = lim.joinIp.take(ip);
      if (jw) return limited(res, jw, cors);
      const field = b.field;
      if (typeof field !== 'number' || !Number.isInteger(field) || field < 1 || field > cfg.maxField) {
        sendJson(res, 400, { error: 'invalid', reason: 'field' }, cors);
        return;
      }
      // A token that fails to verify plays as a guest (shared fields are open to guests).
      const user = await identify(tokenOf(req, b));
      if (user) {
        const uw = lim.joinUser.take(user.userId);
        if (uw) return limited(res, uw, cors);
      }
      const j = rooms.join({
        field,
        user: user ? { userId: user.userId, username: user.username ?? 'Player' } : null,
        depth: b.depth,
        ls: b.ls,
        lt: b.lt,
        ld: b.ld,
        rb: b.rb,
      });
      sendJson(res, 200, { ...j, tickMs: cfg.tickMs, size: cfg.roomSize }, cors);
      return;
    }

    const sid = typeof b.sid === 'string' && b.sid.length <= 64 ? b.sid : '';
    if (!sid) {
      sendJson(res, 400, { error: 'invalid', reason: 'sid' }, cors);
      return;
    }
    if (path === '/v1/field/tick') {
      const tw = lim.tickSid.take(sid);
      if (tw) return limited(res, tw, cors);
      const r = rooms.tick(sid, b);
      if (!r) {
        sendJson(res, 404, { error: 'gone' }, cors);
        return;
      }
      sendJson(res, 200, r, cors);
      return;
    }
    // leave
    sendJson(res, 200, { ok: rooms.leave(sid) }, cors);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      log('[server] ' + (err && err.stack ? err.stack : String(err)));
      sendJson(res, 500, { error: 'server' });
    });
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.keepAliveTimeout = 5000;

  let lastPrune = 0;
  function housekeeping() {
    rooms.sweep();
    for (const l of Object.values(lim)) l.sweep();
    const t = now();
    if (board && t - lastPrune > 3600000) {
      lastPrune = t;
      const n = board.prune(t, cfg.retainWeeks);
      if (n > 0) log(`[board] pruned ${n} rows older than ${cfg.retainWeeks} weeks`);
    }
  }
  const timer = setInterval(housekeeping, 5000);
  if (typeof timer.unref === 'function') timer.unref();

  return {
    server,
    rooms,
    board,
    verifier,
    housekeeping,
    /** Start listening; resolves with the bound port (0 picks a free one). */
    listen(port = cfg.port, host = cfg.host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          const a = server.address();
          resolve(typeof a === 'object' && a ? a.port : port);
        });
      });
    },
    close() {
      clearInterval(timer);
      return new Promise((resolve) => {
        server.close(() => {
          if (board) board.close();
          resolve();
        });
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    },
  };
}
