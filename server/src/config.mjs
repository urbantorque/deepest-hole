/**
 * Deepest Hole World server: configuration from environment variables (server/DEPLOY.md lists
 * them). Every value has a safe default; nothing secret lives in the repo (the only "key" the
 * server needs is CrazyGames' PUBLIC signing key, fetched from their JWKS URL).
 */
import { join, resolve } from 'node:path';

/** CrazyGames' JWKS (docs.crazygames.com/sdk/user, "getUserToken"): kid `ingame-auth` (+ the legacy key). */
export const CRAZYGAMES_JWKS_URL = 'https://userportal.crazygames.com/.well-known/jwks.json';

/** The game's own frames on CrazyGames: `*.game-files.crazygames.com` (and the app's capacitor origin). */
export const DEFAULT_ORIGINS = ['https://*.crazygames.com', 'capacitor://*.crazygames.com'];

function int(v, def, min, max) {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function num(v, def, min, max) {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) return def;
  return Math.min(max, Math.max(min, n));
}

function flag(v, def) {
  if (v === undefined || v === null || String(v).trim() === '') return def;
  return !/^(0|false|off|no)$/i.test(String(v).trim());
}

function list(v, def) {
  if (v === undefined || v === null || String(v).trim() === '') return def.slice();
  return String(v)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Build the config. `env` is process.env (or a plain object in tests).
 * @param {Record<string, string | undefined>} env
 */
export function loadConfig(env = {}) {
  const dataDir = resolve(env.DATA_DIR && env.DATA_DIR.trim() ? env.DATA_DIR.trim() : './data');
  const cfg = {
    port: int(env.PORT, 8787, 0, 65535),
    host: env.HOST && env.HOST.trim() ? env.HOST.trim() : '0.0.0.0',
    dataDir,
    /** SQLite file for the weekly board (':memory:' keeps it in RAM, tests). */
    dbFile: env.DB_FILE && env.DB_FILE.trim() ? env.DB_FILE.trim() : join(dataDir, 'board.sqlite'),
    /** Origins allowed by CORS: exact (`https://x.github.io`), `scheme://*.domain`, or `scheme://host:*`. */
    origins: list(env.ALLOWED_ORIGINS, DEFAULT_ORIGINS),
    /** The game's CrazyGames id: tokens of other games are refused (docs: "check that the gameId ... matches"). */
    gameId: env.CG_GAME_ID ? String(env.CG_GAME_ID).trim() : '',
    jwksUrl: env.JWKS_URL && env.JWKS_URL.trim() ? env.JWKS_URL.trim() : CRAZYGAMES_JWKS_URL,
    /** Local JWKS file instead of the URL (local tests with tools/devtoken.mjs). */
    jwksFile: env.JWKS_FILE && env.JWKS_FILE.trim() ? resolve(env.JWKS_FILE.trim()) : '',
    /** 0: the socket address is the client. N: the Nth address from the right of X-Forwarded-For (behind N proxies). */
    trustProxy: int(env.TRUST_PROXY, 0, 0, 5),
    board: flag(env.BOARD, true),
    sharedFields: flag(env.SHARED_FIELDS, true),
    /** Weeks of board rows kept (the current week + the previous one by default). */
    retainWeeks: int(env.RETAIN_WEEKS, 2, 1, 12),
    boardRows: int(env.BOARD_ROWS, 50, 1, 200),
    /** Plausibility: no record deeper than this (m), at most this many rebirths. */
    maxDepth: int(env.MAX_DEPTH, 100000, 100, 10000000),
    maxRebirths: int(env.MAX_REBIRTHS, 1000, 1, 1000000),
    /** A record may grow at most recordRateMps metres per second since the last accepted one, plus recordSlackM. */
    recordRateMps: num(env.RECORD_RATE_MPS, 15, 0.1, 1000),
    recordSlackM: num(env.RECORD_SLACK_M, 60, 0, 100000),
    /** One more rebirth is allowed per this many seconds since the last accepted submit (plus one). */
    rebirthEveryS: num(env.REBIRTH_EVERY_S, 300, 1, 86400),
    /** Players per shared field room (you + 6: the nemesis lane stays an AI crew). At most 8. */
    roomSize: int(env.ROOM_SIZE, 7, 2, 8),
    /** A room member that sent nothing for this long leaves; an empty room is gone. */
    memberTimeoutS: num(env.MEMBER_TIMEOUT_S, 15, 3, 600),
    /** How often clients tick (ms; sent to them on join). */
    tickMs: int(env.TICK_MS, 500, 200, 5000),
    /** Shared fields: a hole grows at most this fast (m/s) plus the slack (m). */
    fieldRateMps: num(env.FIELD_RATE_MPS, 15, 0.1, 1000),
    fieldSlackM: num(env.FIELD_SLACK_M, 5, 0, 1000),
    maxField: int(env.MAX_FIELD, 100000, 1, 10000000),
    /** Request bodies larger than this are refused (bytes). */
    bodyLimit: int(env.BODY_LIMIT, 4096, 512, 65536),
  };
  return cfg;
}
