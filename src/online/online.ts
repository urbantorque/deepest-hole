/**
 * Roadmap Phase 5, lane W: the World server client (OnlineApi on ctx.online).
 *
 * OFF unless a server URL is configured (src/online/config.ts): then nothing subscribes, no timer
 * starts and no request is ever made, so the game behaves exactly as before.
 *
 * World Depth Board (NEXT.md #2): after a sell, a new record or a rebirth, the record (state
 * .recordDepth, state.rebirths) is sent with a fresh CrazyGames user token, at most once per
 * BALANCE.online.submitEveryS (a trailing send, so the last record always goes). Guests (no
 * token) never send. The hub's World section asks for the board when it opens (refreshBoard);
 * nothing polls while it is closed.
 *
 * Shared fields (NEXT.md #1, their own flag): join the server's newest room for your field number,
 * then tick about twice a second with your hole depth, lift state and rebirths; the reply lists
 * the room's other players, kept in 7 reused peer slots that rivals.ts puts into lanes. A token
 * is sent only on join (guests join as "Guest 1234"). Timers run in real time, never per frame,
 * and on their own chain (one request at a time). Any failure is quiet: after failLimit failed
 * ticks the peers are dropped (AI crews take the lanes back) and a rejoin backs off 4 s .. 60 s.
 */
import type { Ctx } from '../core/context';
import type { OnlineApi, OnlinePeer, WorldBoardRow, WorldBoardView } from '../core/contracts';
import { t } from '../ui/i18n';
import { resolveOnlineConfig, type OnlineConfig } from './config';
import { postJson, type FetchLike, type NetResult, type TimerFns } from './net';

/** Peer slots: the 7 rival lanes at most (the nemesis lane always stays an AI crew). */
export const PEER_SLOTS = 7;
/** World Board rows kept (the server sends at most its BOARD_ROWS, 50 by default). */
export const BOARD_ROWS = 50;
/** How long to wait for the SDK's token (ms). */
const TOKEN_WAIT_MS = 4000;

export interface OnlineDeps {
  fetch?: FetchLike;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  /** Wall ms; default ctx.clock.now(). */
  now?: () => number;
  /** Override the resolved config (tests). */
  config?: OnlineConfig;
  /** Register a page-leave hook (default: window 'pagehide'); the leave is sent with sendBeacon. */
  onPageHide?: (fn: () => void) => void;
  sendBeacon?: (url: string, body: string) => boolean;
}

export interface OnlineStats {
  submits: number;
  boardFetches: number;
  joins: number;
  ticks: number;
  failures: number;
}

export interface OnlineImpl extends OnlineApi {
  readonly config: OnlineConfig;
  readonly stats: OnlineStats;
  /** Send the record now (debug hooks, tests). Resolves true when the server took it. */
  submitNow(): Promise<boolean>;
  /** Run one shared-field step now (tests, debug): join, tick or rejoin. */
  pump(): Promise<void>;
  /** Stop every timer and leave the room (best effort). */
  stop(): void;
}

function clampNum(v: unknown, min: number, max: number, def: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def;
}

/** A display-safe username (the server already checked it; never trust twice-removed input). */
function cleanName(v: unknown): string {
  if (typeof v !== 'string') return '';
  const s = v.trim().slice(0, 24);
  return /^[A-Za-z0-9._ -]+$/.test(s) ? s : '';
}

export function createOnline(ctx: Ctx, deps: OnlineDeps = {}): OnlineImpl {
  const B = ctx.balance.online;
  const cfg: OnlineConfig = deps.config ?? resolveOnlineConfig(ctx.platform);
  const on = cfg.url !== '';
  const fetchFn: FetchLike | null =
    deps.fetch ?? (typeof fetch === 'function' ? (fetch.bind(globalThis) as unknown as FetchLike) : null);
  const timers: TimerFns = {
    setTimer: deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms)),
    clearTimer: deps.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>)),
  };
  const now = deps.now ?? (() => ctx.clock.now());
  const stats: OnlineStats = { submits: 0, boardFetches: 0, joins: 0, ticks: 0, failures: 0 };
  let started = false;
  let stopped = false;

  // ---- requests ----
  function post(path: string, body: unknown): Promise<NetResult> {
    if (!fetchFn || !on) return Promise.resolve({ ok: false, status: 0, data: null, retryAfterS: 0 });
    return postJson(fetchFn, cfg.url + path, body, Math.max(1000, B.timeoutS * 1000), timers).then((r) => {
      if (!r.ok) stats.failures++;
      return r;
    });
  }

  /** A fresh token (never stored), or null: a guest, no SDK answer within TOKEN_WAIT_MS, or an error. */
  function getToken(): Promise<string | null> {
    return new Promise<string | null>((resolve) => {
      let done = false;
      const timer = timers.setTimer(() => {
        if (done) return;
        done = true;
        resolve(null);
      }, TOKEN_WAIT_MS);
      const fin = (v: string | null): void => {
        if (done) return;
        done = true;
        timers.clearTimer(timer);
        resolve(v);
      };
      try {
        const p = ctx.platform && typeof ctx.platform.getUserToken === 'function' ? ctx.platform.getUserToken() : Promise.resolve(null);
        Promise.resolve(p).then(
          (v) => fin(typeof v === 'string' && v ? v : null),
          () => fin(null),
        );
      } catch {
        fin(null);
      }
    });
  }

  // ---- the World Depth Board ----
  const rows: WorldBoardRow[] = [];
  for (let i = 0; i < BOARD_ROWS; i++) rows.push({ rank: 0, name: '', depth: 0, rebirths: 0, you: false });
  const view: WorldBoardView = {
    status: on ? 'idle' : 'off',
    busy: false,
    guest: null,
    endsAt: 0,
    total: 0,
    rows,
    count: 0,
    you: null,
    version: 0,
  };
  let boardAt = -Infinity;
  let boardStale = false;

  function bump(): void {
    view.version++;
  }

  function applyYou(v: unknown): void {
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const rank = clampNum(o.rank, 0, 1e9, 0);
      if (rank >= 1) {
        view.you = { rank: Math.floor(rank), depth: Math.floor(clampNum(o.depth, 0, 1e9, 0)), rebirths: Math.floor(clampNum(o.rebirths, 0, 1e6, 0)) };
        return;
      }
    }
    view.you = null;
  }

  function applyBoard(d: Record<string, unknown>, hadToken: boolean): boolean {
    const top = d.top;
    if (!Array.isArray(top)) return false;
    let n = 0;
    for (let i = 0; i < top.length && n < BOARD_ROWS; i++) {
      const src = top[i] as Record<string, unknown> | null;
      if (!src || typeof src !== 'object') continue;
      const row = rows[n];
      row.rank = Math.floor(clampNum(src.rank, 1, 1e9, n + 1));
      row.name = cleanName(src.name) || '?';
      row.depth = Math.floor(clampNum(src.depth, 0, 1e9, 0));
      row.rebirths = Math.floor(clampNum(src.rebirths, 0, 1e6, 0));
      row.you = src.you === true;
      n++;
    }
    view.count = n;
    view.total = Math.floor(clampNum(d.total, 0, 1e9, n));
    view.endsAt = clampNum(d.endsAt, 0, 1e15, 0);
    view.guest = !hadToken;
    applyYou(d.you);
    return true;
  }

  async function fetchBoard(): Promise<void> {
    view.busy = true;
    if (view.status !== 'ok') view.status = 'loading';
    bump();
    stats.boardFetches++;
    const token = await getToken();
    const res = await post('/v1/board', token ? { token } : {});
    view.busy = false;
    if (res.ok && res.data && applyBoard(res.data, token !== null)) {
      view.status = 'ok';
      boardAt = now();
      boardStale = false;
    } else if (view.status !== 'ok') view.status = 'error';
    bump();
  }

  function refreshBoard(): void {
    if (!on || stopped || view.busy) return;
    if (view.status === 'ok' && !boardStale && now() - boardAt < B.boardFreshS * 1000) return;
    void fetchBoard();
  }

  // ---- record submissions ----
  let lastDepth = -1;
  let lastReb = -1;
  let lastSubmitAt = -Infinity;
  let submitTimer: unknown = null;
  let submitBusy = false;

  function requestSubmit(): void {
    if (!on || stopped || submitTimer !== null) return;
    const wait = Math.max(B.submitDelayS * 1000, lastSubmitAt + B.submitEveryS * 1000 - now());
    submitTimer = timers.setTimer(() => {
      submitTimer = null;
      void submitNow();
    }, wait);
  }

  async function submitNow(): Promise<boolean> {
    if (!on || stopped || submitBusy) return false;
    const st = ctx.state;
    const depth = Math.floor(typeof st.recordDepth === 'number' && st.recordDepth > 0 ? st.recordDepth : 0);
    const reb = Math.max(0, Math.floor(st.rebirths || 0));
    if (depth <= 0 || (depth === lastDepth && reb === lastReb)) return false;
    submitBusy = true;
    lastSubmitAt = now();
    try {
      const token = await getToken();
      if (!token) {
        if (view.guest !== true) {
          view.guest = true;
          bump();
        }
        return false;
      }
      stats.submits++;
      const res = await post('/v1/board/submit', { token, depth, rebirths: reb });
      if (res.ok && res.data) {
        lastDepth = depth;
        lastReb = reb;
        const d = res.data;
        const best = d.best as Record<string, unknown> | undefined;
        applyYou(best ? { rank: d.rank, depth: best.depth, rebirths: best.rebirths } : null);
        if (typeof d.total === 'number') view.total = Math.floor(clampNum(d.total, 0, 1e9, view.total));
        view.guest = false;
        boardStale = true;
        bump();
        return true;
      }
      // The server refuses these values for good (out of range, implausible): do not resend them.
      if (res.status === 400 || res.status === 422) {
        lastDepth = depth;
        lastReb = reb;
      }
      if (res.status === 429 && res.retryAfterS > 0) lastSubmitAt = now() + res.retryAfterS * 1000 - B.submitEveryS * 1000;
      return false;
    } finally {
      submitBusy = false;
    }
  }

  // ---- shared fields ----
  const peerSlots: OnlinePeer[] = [];
  const peerIds: string[] = [];
  const peerSrc: string[] = [];
  const seen = new Uint8Array(PEER_SLOTS);
  for (let i = 0; i < PEER_SLOTS; i++) {
    peerSlots.push({ active: false, key: 0, name: '', guest: false, depth: 0, rebirths: 0, liftPhase: 0, liftT: 0, liftRideS: 1, at: 0 });
    peerIds.push('');
    peerSrc.push('');
  }
  let keySeq = 0;
  let room: { sid: string; field: number } | null = null;
  let inRoom = false;
  let tickMs = Math.max(200, B.tickS * 1000);
  let pumpTimer: unknown = null;
  let pumping = false;
  let tickFails = 0;
  let joinFails = 0;
  let nextJoinAt = 0;
  let holdUntil = 0;

  function clearPeers(): void {
    for (let i = 0; i < PEER_SLOTS; i++) {
      peerSlots[i].active = false;
      peerIds[i] = '';
    }
  }

  function applyPlayers(list: unknown): void {
    seen.fill(0);
    if (Array.isArray(list)) {
      const t0 = now();
      for (let k = 0; k < list.length && k < 16; k++) {
        const p = list[k] as Record<string, unknown> | null;
        if (!p || typeof p !== 'object' || typeof p.id !== 'string' || p.id.length > 24) continue;
        let slot = -1;
        for (let i = 0; i < PEER_SLOTS; i++) if (peerSlots[i].active && peerIds[i] === p.id) slot = i;
        if (slot < 0) {
          for (let i = 0; i < PEER_SLOTS && slot < 0; i++) if (!peerSlots[i].active && !seen[i]) slot = i;
          if (slot < 0) continue;
          const s = peerSlots[slot];
          s.active = true;
          s.key = ++keySeq;
          s.depth = 0;
          peerIds[slot] = p.id;
          peerSrc[slot] = '';
        }
        seen[slot] = 1;
        const s = peerSlots[slot];
        const guest = p.guest === true || typeof p.name !== 'string' || !cleanName(p.name);
        const n = Math.floor(clampNum(p.n, 0, 99999, 0));
        const src = guest ? '#' + n : cleanName(p.name);
        if (src !== peerSrc[slot]) {
          peerSrc[slot] = src;
          s.name = guest ? t('online.guest', { num: n }) : src;
        }
        s.guest = guest;
        const d = clampNum(p.depth, 0, 1e7, 0);
        s.depth = d > s.depth ? d : s.depth;
        s.rebirths = Math.floor(clampNum(p.rb, 0, 1e6, 0));
        const ls = clampNum(p.ls, 0, 3, 0);
        s.liftPhase = ls === 1 || ls === 2 || ls === 3 ? ls : 0;
        s.liftT = clampNum(p.lt, 0, 1, 0);
        s.liftRideS = clampNum(p.ld, 0.2, 60, 1);
        s.at = t0 - clampNum(p.age, 0, 5000, 0);
      }
    }
    for (let i = 0; i < PEER_SLOTS; i++) {
      if (seen[i]) continue;
      peerSlots[i].active = false;
      peerIds[i] = '';
    }
  }

  /** Your hole, lift and rebirths for a join or tick body. */
  function mine(o: Record<string, unknown>): Record<string, unknown> {
    const st = ctx.state;
    const d = st.fieldMaxDepth;
    o.depth = Math.round((typeof d === 'number' && Number.isFinite(d) && d > 0 ? d : 0) * 10) / 10;
    o.rb = Math.max(0, Math.floor(st.rebirths || 0));
    const p = ctx.player;
    const lift = p ? p.lift : null;
    let ls = 0;
    let lt = 0;
    let ld = 1;
    if (lift && (lift.state === 'up' || lift.state === 'down')) {
      ls = lift.state === 'up' ? 1 : 3;
      lt = Number.isFinite(lift.t) ? Math.min(1, Math.max(0, lift.t)) : 0;
      ld = Number.isFinite(lift.durationS) && lift.durationS > 0.2 ? lift.durationS : 1;
    } else if (p && p.atSurface) ls = 2;
    o.ls = ls;
    o.lt = Math.round(lt * 100) / 100;
    o.ld = Math.round(ld * 10) / 10;
    return o;
  }

  function backoffMs(n: number): number {
    const [a, b] = B.rejoinS;
    return Math.min(b, a * Math.pow(2, Math.max(0, n - 1))) * 1000;
  }

  function dropRoom(): void {
    room = null;
    inRoom = false;
    clearPeers();
  }

  async function join(field: number): Promise<void> {
    const token = await getToken();
    const body = mine({ field });
    if (token) body.token = token;
    const res = await post('/v1/field/join', body);
    if (stopped) return;
    const d = res.data;
    if (res.ok && d && typeof d.sid === 'string' && d.sid) {
      room = { sid: d.sid, field };
      tickMs = clampNum(d.tickMs, 200, 5000, tickMs);
      tickFails = 0;
      joinFails = 0;
      inRoom = true;
      stats.joins++;
      applyPlayers(d.players);
      return;
    }
    joinFails++;
    dropRoom();
    nextJoinAt = now() + (res.status === 429 && res.retryAfterS > 0 ? res.retryAfterS * 1000 : backoffMs(joinFails));
  }

  async function tick(): Promise<void> {
    const r = room;
    if (!r) return;
    const res = await post('/v1/field/tick', mine({ sid: r.sid }));
    if (stopped || room !== r) return;
    if (res.ok && res.data) {
      tickFails = 0;
      inRoom = true;
      stats.ticks++;
      applyPlayers(res.data.players);
      return;
    }
    if (res.status === 404) {
      // Expired or replaced: join again right away (the peers stay until the new room answers).
      room = null;
      nextJoinAt = now();
      return;
    }
    if (res.status === 429) {
      holdUntil = now() + Math.max(1, res.retryAfterS) * 1000;
      return;
    }
    tickFails++;
    if (tickFails >= B.failLimit) {
      joinFails++;
      dropRoom();
      nextJoinAt = now() + backoffMs(joinFails);
    }
  }

  async function pump(): Promise<void> {
    if (!on || !cfg.shared || stopped || pumping) return;
    pumping = true;
    try {
      const t0 = now();
      if (t0 < holdUntil) return;
      const field = ctx.state.fieldNumber || 1;
      if (room && room.field !== field) {
        // A rebirth moved you to the next field: leave the old room, join the new field's.
        const old = room;
        dropRoom();
        void post('/v1/field/leave', { sid: old.sid });
        nextJoinAt = t0;
      }
      if (!room) {
        if (t0 >= nextJoinAt) await join(field);
        return;
      }
      await tick();
    } finally {
      pumping = false;
    }
  }

  function schedulePump(ms: number): void {
    if (stopped || pumpTimer !== null) return;
    pumpTimer = timers.setTimer(() => {
      pumpTimer = null;
      pump().then(
        () => schedulePump(tickMs),
        () => schedulePump(tickMs),
      );
    }, ms);
  }

  function start(): void {
    if (started) return;
    started = true;
    if (!on || stopped) return;
    if (cfg.shared) {
      schedulePump(1000);
      const hook =
        deps.onPageHide ??
        ((fn: () => void) => {
          if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') window.addEventListener('pagehide', fn);
        });
      const beacon =
        deps.sendBeacon ??
        ((url: string, body: string) =>
          typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function' ? navigator.sendBeacon(url, body) : false);
      try {
        hook(() => {
          if (!room) return;
          try {
            beacon(cfg.url + '/v1/field/leave', JSON.stringify({ sid: room.sid }));
          } catch {
            /* best effort */
          }
        });
      } catch {
        /* no page events (tests, tools) */
      }
    }
  }

  if (on) {
    ctx.bus.on('sell', () => requestSubmit());
    ctx.bus.on('depth:record', () => requestSubmit());
    ctx.bus.on('rebirth:done', () => requestSubmit());
  }

  const api: OnlineImpl = {
    get enabled(): boolean {
      return on;
    },
    get sharedFields(): boolean {
      return on && cfg.shared;
    },
    get inRoom(): boolean {
      return inRoom;
    },
    config: cfg,
    stats,
    update(): void {
      if (!started) start();
    },
    board: () => view,
    refreshBoard,
    peers: () => peerSlots,
    submitNow,
    pump,
    stop(): void {
      stopped = true;
      if (submitTimer !== null) timers.clearTimer(submitTimer);
      if (pumpTimer !== null) timers.clearTimer(pumpTimer);
      submitTimer = null;
      pumpTimer = null;
      if (room) void postJson(fetchFn ?? (() => Promise.reject(new Error('no fetch'))), cfg.url + '/v1/field/leave', { sid: room.sid }, 2000, timers);
      dropRoom();
    },
  };
  return api;
}
