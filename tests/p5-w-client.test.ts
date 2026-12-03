/**
 * Roadmap Phase 5, lane W: the game side of the World server, with a fake fetch and manual timers.
 * Off by default (no URL: no request, no listener, the game unchanged); the config sources and the
 * mock-only URL override; user tokens (mock, CrazyGames SDK); record submissions (after a sell or
 * a record, throttled, guests never); the World Board fetch (fresh, stale, failures, timeouts);
 * and the shared field loop (join, tick, rejoin, failures back to AI crews, field change, leave).
 */
import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/config/balance';
import { createTestCtx, FakePlatform, noopOnline } from '../src/core/testing';
import { resolveOnlineConfig } from '../src/online/config';
import { postJson, type FetchLike } from '../src/online/net';
import { createOnline, PEER_SLOTS, type OnlineImpl } from '../src/online/online';
import { CrazyPlatform } from '../src/platform/crazy';
import type { BrowserEnv } from '../src/platform/env';
import { MockPlatform } from '../src/platform/mock';
import type { CrazySdk } from '../src/platform/sdk';
import { t } from '../src/ui/i18n';

const BASE = 'http://world.test';
const T0 = Date.UTC(2026, 11, 3, 12, 0, 0);

const flush = async (): Promise<void> => {
  for (let i = 0; i < 30; i++) await Promise.resolve();
};

/** Timers on a manual clock (ms). */
class ManualTimers {
  t = T0;
  private seq = 0;
  private q: { id: number; at: number; fn: () => void }[] = [];
  setTimer = (fn: () => void, ms: number): unknown => {
    const id = ++this.seq;
    this.q.push({ id, at: this.t + Math.max(0, ms), fn });
    return id;
  };
  clearTimer = (h: unknown): void => {
    this.q = this.q.filter((x) => x.id !== h);
  };
  now = (): number => this.t;
  async advance(ms: number): Promise<void> {
    const end = this.t + ms;
    await flush();
    for (;;) {
      this.q.sort((a, b) => a.at - b.at || a.id - b.id);
      const next = this.q[0];
      if (!next || next.at > end) break;
      this.q.shift();
      this.t = Math.max(this.t, next.at);
      next.fn();
      await flush();
    }
    this.t = end;
    await flush();
  }
  get pending(): number {
    return this.q.length;
  }
}

type Reply = { status: number; json?: unknown; retryAfter?: string } | 'reject' | 'hang';
interface Call {
  path: string;
  body: Record<string, unknown>;
  headers: Record<string, string>;
  credentials?: string;
}

function fakeFetch(handler: (path: string, body: Record<string, unknown>) => Reply): { fn: FetchLike; calls: Call[] } {
  const calls: Call[] = [];
  const fn: FetchLike = (url, init) => {
    const path = url.slice(BASE.length);
    const body = init.body ? (JSON.parse(init.body) as Record<string, unknown>) : {};
    calls.push({ path, body, headers: init.headers ?? {}, credentials: init.credentials });
    const r = handler(path, body);
    if (r === 'reject') return Promise.reject(new TypeError('Failed to fetch'));
    if (r === 'hang') return new Promise(() => {});
    return Promise.resolve({
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      json: () => (r.json === undefined ? Promise.reject(new SyntaxError('no json')) : Promise.resolve(r.json)),
      headers: { get: (n: string) => (n === 'retry-after' ? (r.retryAfter ?? null) : null) },
    });
  };
  return { fn, calls };
}

function rig(opts: { shared?: boolean; token?: string | null; handler: (path: string, body: Record<string, unknown>) => Reply; beacon?: string[] }) {
  const ctx = createTestCtx();
  (ctx.platform as FakePlatform).token = opts.token === undefined ? 'tok.en.sig' : opts.token;
  const timers = new ManualTimers();
  const net = fakeFetch(opts.handler);
  let pageHide: (() => void) | null = null;
  const online = createOnline(ctx, {
    fetch: net.fn,
    setTimer: timers.setTimer,
    clearTimer: timers.clearTimer,
    now: timers.now,
    config: { url: BASE, shared: !!opts.shared },
    onPageHide: (fn) => {
      pageHide = fn;
    },
    sendBeacon: (url, body) => {
      opts.beacon?.push(url + ' ' + body);
      return true;
    },
  });
  ctx.online = online;
  return { ctx, online, timers, net, pageHide: () => pageHide?.() };
}

function env(search: string): BrowserEnv {
  return { search, language: 'en-US', storage: null, matchMedia: null, screenMin: 0, maxTouchPoints: 0 };
}

const board = (over: Record<string, unknown> = {}) => ({
  week: '2026-W49',
  endsAt: Date.UTC(2026, 11, 7),
  total: 120,
  top: [
    { rank: 1, name: 'Alpha_one', depth: 900, rebirths: 2 },
    { rank: 2, name: '<img src=x>', depth: 640, rebirths: 0 },
    { rank: 3, name: 'Me_digger', depth: 500, rebirths: 0, you: true },
  ],
  you: { rank: 3, depth: 500, rebirths: 0 },
  guest: false,
  ...over,
});

describe('lane W client: off by default', () => {
  it('ships with no server URL and shared fields off', () => {
    expect(BALANCE.online.url).toBe('');
    expect(BALANCE.online.sharedFields).toBe(false);
    expect(resolveOnlineConfig(new MockPlatform({ env: env('') }), BALANCE.online, {})).toEqual({ url: '', shared: false });
  });

  it('without a URL: no listener, no timer, no request, a board that says off', async () => {
    const ctx = createTestCtx();
    const sells = ctx.bus.listenerCount('sell');
    const records = ctx.bus.listenerCount('depth:record');
    const timers = new ManualTimers();
    const calls: string[] = [];
    const online = createOnline(ctx, {
      fetch: (url) => {
        calls.push(url);
        return Promise.reject(new Error('never'));
      },
      setTimer: timers.setTimer,
      clearTimer: timers.clearTimer,
      now: timers.now,
      config: resolveOnlineConfig(null, BALANCE.online, {}),
    });
    expect(online.enabled).toBe(false);
    expect(online.sharedFields).toBe(false);
    expect(ctx.bus.listenerCount('sell')).toBe(sells);
    expect(ctx.bus.listenerCount('depth:record')).toBe(records);
    for (let i = 0; i < 120; i++) online.update(1 / 60);
    online.refreshBoard();
    ctx.state.recordDepth = 50;
    ctx.bus.emit('sell', { amount: 10, count: 3 });
    expect(await online.submitNow()).toBe(false);
    await online.pump();
    await timers.advance(120000);
    expect(calls).toEqual([]);
    expect(timers.pending).toBe(0);
    expect(online.board().status).toBe('off');
    expect(online.peers().every((p) => !p.active)).toBe(true);
    // The test fake agrees.
    expect(noopOnline().enabled).toBe(false);
    expect(createTestCtx().online.board().status).toBe('off');
  });
});

describe('lane W client: where the server is', () => {
  it('takes BALANCE, then the build env, then the mock-only ?online= / ?shared= override', () => {
    expect(resolveOnlineConfig(null, { url: 'https://world.example/api/', sharedFields: false }, {})).toEqual({ url: 'https://world.example/api', shared: false });
    expect(resolveOnlineConfig(null, { url: '', sharedFields: false }, { VITE_DH_ONLINE_URL: 'https://w.example', VITE_DH_SHARED: '1' })).toEqual({
      url: 'https://w.example',
      shared: true,
    });
    const mock = (q: string) => new MockPlatform({ env: env(q) });
    expect(resolveOnlineConfig(mock('?online=http://localhost:8787/&shared=1'), { url: '', sharedFields: false }, {})).toEqual({
      url: 'http://localhost:8787',
      shared: true,
    });
    expect(resolveOnlineConfig(mock('?online=off'), { url: 'https://world.example', sharedFields: true }, {})).toEqual({ url: '', shared: false });
    expect(resolveOnlineConfig(mock('?shared=0'), { url: 'https://world.example', sharedFields: true }, {})).toEqual({ url: 'https://world.example', shared: false });
    // Shared fields need a server; odd URLs mean off.
    expect(resolveOnlineConfig(mock('?shared=1'), { url: '', sharedFields: false }, {})).toEqual({ url: '', shared: false });
    expect(resolveOnlineConfig(mock('?online=javascript:alert(1)'), { url: '', sharedFields: false }, {}).url).toBe('');
    expect(resolveOnlineConfig(mock('?online=https://user:pw@evil.example'), { url: '', sharedFields: false }, {}).url).toBe('');
  });

  it('never lets a URL parameter redirect the game on CrazyGames; the SDK local mode (localhost) may', async () => {
    const sdk: CrazySdk = { init: () => undefined, user: {} };
    const q = '?online=https://evil.example&shared=1&mockToken=x.y.z';
    const crazy = new CrazyPlatform(sdk, env(q), 'crazygames');
    expect(resolveOnlineConfig(crazy, { url: '', sharedFields: false }, {})).toEqual({ url: '', shared: false });
    expect(resolveOnlineConfig(crazy, { url: 'https://world.example', sharedFields: false }, {})).toEqual({ url: 'https://world.example', shared: false });
    expect(await crazy.getUserToken()).toBeNull();
    const local = new CrazyPlatform(sdk, env(q), 'local');
    expect(resolveOnlineConfig(local, { url: '', sharedFields: false }, {})).toEqual({ url: 'https://evil.example', shared: true });
    expect(await local.getUserToken()).toBe('x.y.z');
  });
});

describe('lane W client: user tokens', () => {
  it('MockPlatform hands out ?mockToken= (else a guest)', async () => {
    expect(await new MockPlatform({ env: env('?mockToken=aaa.bbb.ccc') }).getUserToken()).toBe('aaa.bbb.ccc');
    expect(await new MockPlatform({ env: env('') }).getUserToken()).toBeNull();
  });

  it('CrazyPlatform asks the SDK with the IN_GAME_AUTH key; guests and errors are null', async () => {
    const asked: unknown[] = [];
    const user = {
      isUserAccountAvailable: true,
      getUserToken: (o?: unknown) => {
        asked.push(o);
        return Promise.resolve('h.p.s');
      },
    };
    const sdk = { init: () => undefined, user } as unknown as CrazySdk;
    const p = new CrazyPlatform(sdk, env(''), 'crazygames');
    expect(await p.getUserToken()).toBe('h.p.s');
    expect(asked).toEqual([{ signingKeyType: 'IN_GAME_AUTH' }]);
    user.isUserAccountAvailable = false;
    expect(await p.getUserToken()).toBeNull();
    expect(asked).toHaveLength(1);
    user.isUserAccountAvailable = true;
    user.getUserToken = () => Promise.reject({ code: 'userNotAuthenticated' });
    expect(await p.getUserToken()).toBeNull();
    expect(await new CrazyPlatform({ init: () => undefined } as CrazySdk, env(''), 'crazygames').getUserToken()).toBeNull();
  });
});

describe('lane W client: record submissions', () => {
  const ok = (path: string): Reply =>
    path === '/v1/board/submit' ? { status: 200, json: { ok: true, week: '2026-W49', best: { depth: 42, rebirths: 1 }, rank: 3, total: 9 } } : { status: 404, json: {} };

  it('sends the record after a sell, as text/plain without cookies, and shows the new rank', async () => {
    const r = rig({ handler: ok });
    r.ctx.state.recordDepth = 42.7;
    r.ctx.state.rebirths = 1;
    r.online.update(1 / 60);
    r.ctx.bus.emit('sell', { amount: 10, count: 3 });
    await r.timers.advance(BALANCE.online.submitDelayS * 1000 - 1);
    expect(r.net.calls).toHaveLength(0);
    await r.timers.advance(1);
    expect(r.net.calls).toHaveLength(1);
    const c = r.net.calls[0];
    expect(c.path).toBe('/v1/board/submit');
    expect(c.body).toEqual({ token: 'tok.en.sig', depth: 42, rebirths: 1 });
    expect(c.headers['content-type']).toBe('text/plain;charset=UTF-8');
    expect(c.credentials).toBe('omit');
    expect(r.online.board().you).toEqual({ rank: 3, depth: 42, rebirths: 1 });
    expect(r.online.board().total).toBe(9);
    expect(r.online.board().guest).toBe(false);
  });

  it('throttles: a sell and a record together send once; the next waits for submitEveryS (trailing)', async () => {
    const r = rig({ handler: ok });
    r.ctx.state.recordDepth = 30;
    r.ctx.bus.emit('depth:record', { depth: 30, previous: 29 });
    r.ctx.bus.emit('sell', { amount: 10, count: 3 });
    await r.timers.advance(3000);
    expect(r.net.calls).toHaveLength(1);
    r.ctx.state.recordDepth = 31;
    r.ctx.bus.emit('depth:record', { depth: 31, previous: 30 });
    r.ctx.state.recordDepth = 35;
    r.ctx.bus.emit('depth:record', { depth: 35, previous: 31 });
    await r.timers.advance(50000);
    expect(r.net.calls).toHaveLength(1);
    await r.timers.advance(10000);
    expect(r.net.calls).toHaveLength(2);
    expect(r.net.calls[1].body.depth).toBe(35);
    // Nothing new: nothing sent.
    expect(await r.online.submitNow()).toBe(false);
    expect(r.net.calls).toHaveLength(2);
  });

  it('guests never send (and the board says so); refused values are not resent', async () => {
    const g = rig({ token: null, handler: ok });
    g.ctx.state.recordDepth = 40;
    g.ctx.bus.emit('sell', { amount: 1, count: 1 });
    await g.timers.advance(5000);
    expect(g.net.calls).toHaveLength(0);
    expect(g.online.board().guest).toBe(true);

    const r = rig({ handler: () => ({ status: 422, json: { error: 'implausible', reason: 'depth' } }) });
    r.ctx.state.recordDepth = 9000;
    expect(await r.online.submitNow()).toBe(false);
    expect(await r.online.submitNow()).toBe(false);
    expect(r.net.calls).toHaveLength(1);
  });

  it('a failed send stays quiet and is tried again on the next trigger', async () => {
    let fail = true;
    const r = rig({ handler: (p) => (fail ? 'reject' : ok(p)) });
    r.ctx.state.recordDepth = 20;
    await expect(r.online.submitNow()).resolves.toBe(false);
    fail = false;
    expect(await r.online.submitNow()).toBe(true);
    expect(r.net.calls).toHaveLength(2);
  });
});

describe('lane W client: the World Board fetch', () => {
  it('fetches on request, cleans names, keeps it fresh for a while, refetches after a new record', async () => {
    let n = 0;
    const r = rig({
      handler: (path) => {
        if (path === '/v1/board') {
          n++;
          return { status: 200, json: board() };
        }
        return { status: 200, json: { ok: true, best: { depth: 500, rebirths: 0 }, rank: 3, total: 120 } };
      },
    });
    const v = r.online.board();
    expect(v.status).toBe('idle');
    const v0 = v.version;
    r.online.refreshBoard();
    expect(v.status).toBe('loading');
    expect(v.busy).toBe(true);
    await r.timers.advance(0);
    expect(v.status).toBe('ok');
    expect(v.busy).toBe(false);
    expect(v.version).toBeGreaterThan(v0);
    expect(v.count).toBe(3);
    expect(v.rows[0]).toEqual({ rank: 1, name: 'Alpha_one', depth: 900, rebirths: 2, you: false });
    expect(v.rows[1].name).toBe('?');
    expect(v.rows[2].you).toBe(true);
    expect(v.you).toEqual({ rank: 3, depth: 500, rebirths: 0 });
    expect(v.total).toBe(120);
    expect(v.endsAt).toBe(Date.UTC(2026, 11, 7));
    expect(v.guest).toBe(false);
    expect(r.net.calls[0].body).toEqual({ token: 'tok.en.sig' });
    // Reopened within boardFreshS: no new request.
    await r.timers.advance(5000);
    r.online.refreshBoard();
    await r.timers.advance(0);
    expect(n).toBe(1);
    // A record was taken: the next open fetches again.
    r.ctx.state.recordDepth = 510;
    await r.online.submitNow();
    r.online.refreshBoard();
    await r.timers.advance(0);
    expect(n).toBe(2);
    // And after the fresh window anyway.
    await r.timers.advance(BALANCE.online.boardFreshS * 1000 + 1);
    r.online.refreshBoard();
    await r.timers.advance(0);
    expect(n).toBe(3);
  });

  it('a guest reads the board without a token', async () => {
    const r = rig({ token: null, handler: () => ({ status: 200, json: board({ you: null, guest: true }) }) });
    r.online.refreshBoard();
    await r.timers.advance(0);
    expect(r.net.calls[0].body).toEqual({});
    expect(r.online.board().guest).toBe(true);
    expect(r.online.board().you).toBeNull();
  });

  it('network errors, timeouts, server errors and bad bodies end as "error", quietly; good rows stay', async () => {
    for (const reply of ['reject', { status: 500, json: { error: 'server' } }, { status: 200 }, { status: 200, json: { top: 'nope' } }] as Reply[]) {
      const r = rig({ handler: () => reply });
      r.online.refreshBoard();
      await r.timers.advance(0);
      expect(r.online.board().status, JSON.stringify(reply)).toBe('error');
      expect(r.online.board().busy).toBe(false);
    }
    const hang = rig({ handler: () => 'hang' });
    hang.online.refreshBoard();
    await hang.timers.advance(BALANCE.online.timeoutS * 1000 - 10);
    expect(hang.online.board().status).toBe('loading');
    await hang.timers.advance(10);
    expect(hang.online.board().status).toBe('error');
    // After a good fetch, a later failure keeps the rows on screen.
    let fail = false;
    const r = rig({ handler: () => (fail ? 'reject' : { status: 200, json: board() }) });
    r.online.refreshBoard();
    await r.timers.advance(0);
    fail = true;
    await r.timers.advance(BALANCE.online.boardFreshS * 1000 + 1);
    r.online.refreshBoard();
    await r.timers.advance(0);
    expect(r.online.board().status).toBe('ok');
    expect(r.online.board().count).toBe(3);
  });

  it('postJson never throws, even when fetch itself throws', async () => {
    const timers = new ManualTimers();
    const throwing = (() => {
      throw new Error('sync');
    }) as unknown as FetchLike;
    await expect(postJson(throwing, BASE + '/x', {}, 1000, timers)).resolves.toEqual({ ok: false, status: 0, data: null, retryAfterS: 0 });
    const r429 = fakeFetch(() => ({ status: 429, json: { error: 'rate' }, retryAfter: '7' }));
    await expect(postJson(r429.fn, BASE + '/x', {}, 1000, timers)).resolves.toMatchObject({ ok: false, status: 429, retryAfterS: 7 });
  });
});

describe('lane W client: shared fields', () => {
  const alpha = { id: 'aa11', name: 'Alpha_one', guest: false, n: 0, depth: 30, rb: 1, ls: 0, lt: 0, ld: 1, age: 0 };
  const guest = { id: 'bb22', name: null, guest: true, n: 4321, depth: 12, rb: 0, ls: 1, lt: 0.5, ld: 4, age: 200 };

  function fieldRig(over: Partial<Record<string, (body: Record<string, unknown>) => Reply>> = {}, token?: string | null) {
    const routes: Record<string, (body: Record<string, unknown>) => Reply> = {
      '/v1/field/join': () => ({ status: 200, json: { sid: 'sid-1', room: 'r1', field: 1, tickMs: 500, size: 7, me: {}, players: [alpha] } }),
      '/v1/field/tick': () => ({ status: 200, json: { room: 'r1', depth: 5, players: [{ ...alpha, depth: 31 }, guest] } }),
      '/v1/field/leave': () => ({ status: 200, json: { ok: true } }),
      ...over,
    };
    const beacon: string[] = [];
    const r = rig({ shared: true, token, beacon, handler: (path, body) => (routes[path] ? routes[path](body) : { status: 404, json: {} }) });
    return { ...r, beacon, paths: () => r.net.calls.map((c) => c.path) };
  }

  it('joins with a token, then ticks about twice a second; the reply fills the peer slots', async () => {
    const r = fieldRig();
    expect(r.online.sharedFields).toBe(true);
    r.online.update(1 / 60);
    await r.timers.advance(999);
    expect(r.net.calls).toHaveLength(0);
    await r.timers.advance(1);
    expect(r.paths()).toEqual(['/v1/field/join']);
    const join = r.net.calls[0].body;
    expect(join).toMatchObject({ token: 'tok.en.sig', field: 1, depth: 0, rb: 0, ls: 2, lt: 0, ld: 1 });
    expect(r.online.inRoom).toBe(true);
    const peers = r.online.peers();
    expect(peers).toHaveLength(PEER_SLOTS);
    expect(peers[0]).toMatchObject({ active: true, name: 'Alpha_one', guest: false, depth: 30, rebirths: 1, liftPhase: 0 });
    const key = peers[0].key;
    await r.timers.advance(500);
    expect(r.paths()).toEqual(['/v1/field/join', '/v1/field/tick']);
    expect(r.net.calls[1].body).toMatchObject({ sid: 'sid-1', depth: 0, ls: 2 });
    expect(r.net.calls[1].body.token).toBeUndefined();
    // Same player, same slot and key; the guest takes a new slot with a localised name.
    expect(peers[0]).toMatchObject({ active: true, key, depth: 31 });
    expect(peers[1]).toMatchObject({ active: true, guest: true, name: t('online.guest', { num: 4321 }), liftPhase: 1, liftT: 0.5, liftRideS: 4 });
    expect(peers[1].at).toBe(r.timers.t - 200);
    await r.timers.advance(2000);
    expect(r.paths().filter((p) => p === '/v1/field/tick')).toHaveLength(5);
  });

  it('a guest joins without a token', async () => {
    const r = fieldRig({}, null);
    r.online.update(1 / 60);
    await r.timers.advance(1000);
    expect(r.net.calls[0].body.token).toBeUndefined();
    expect(r.online.inRoom).toBe(true);
  });

  it('a gone session rejoins at once, keeping the peers until the new room answers', async () => {
    let gone = false;
    const r = fieldRig({ '/v1/field/tick': () => (gone ? { status: 404, json: { error: 'gone' } } : { status: 200, json: { players: [alpha] } }) });
    r.online.update(1 / 60);
    await r.timers.advance(1500);
    gone = true;
    await r.timers.advance(500);
    expect(r.online.peers()[0].active).toBe(true);
    gone = false;
    await r.timers.advance(500);
    expect(r.paths().slice(-2)).toEqual(['/v1/field/tick', '/v1/field/join']);
    expect(r.online.inRoom).toBe(true);
  });

  it('failed ticks fall back to AI crews (peers dropped) and the rejoin backs off', async () => {
    let down = false;
    const r = fieldRig({
      '/v1/field/tick': () => (down ? 'reject' : { status: 200, json: { players: [alpha] } }),
      '/v1/field/join': () => (down ? 'reject' : { status: 200, json: { sid: 's', tickMs: 500, players: [alpha] } }),
    });
    r.online.update(1 / 60);
    await r.timers.advance(1500);
    expect(r.online.peers()[0].active).toBe(true);
    down = true;
    await r.timers.advance(500 * (BALANCE.online.failLimit - 1));
    expect(r.online.peers()[0].active).toBe(true);
    await r.timers.advance(500);
    expect(r.online.inRoom).toBe(false);
    expect(r.online.peers().some((p) => p.active)).toBe(false);
    const before = r.net.calls.length;
    await r.timers.advance(BALANCE.online.rejoinS[0] * 1000 - 600);
    expect(r.net.calls.length).toBe(before);
    await r.timers.advance(1000);
    expect(r.paths().slice(before)).toEqual(['/v1/field/join']);
    // Still down: the next wait doubles.
    const after = r.net.calls.length;
    await r.timers.advance(BALANCE.online.rejoinS[0] * 2000 - 600);
    expect(r.net.calls.length).toBe(after);
    down = false;
    await r.timers.advance(1000);
    expect(r.online.inRoom).toBe(true);
  });

  it('a rebirth (next field) leaves the old room and joins the new field', async () => {
    const r = fieldRig();
    r.online.update(1 / 60);
    await r.timers.advance(1500);
    r.ctx.state.fieldNumber = 2;
    await r.timers.advance(500);
    const tail = r.net.calls.slice(-2);
    expect(tail.map((c) => c.path)).toEqual(['/v1/field/leave', '/v1/field/join']);
    expect(tail[0].body).toEqual({ sid: 'sid-1' });
    expect(tail[1].body.field).toBe(2);
  });

  it('a 429 holds the ticks; leaving the page sends a beacon; stop() ends every timer', async () => {
    let limited = false;
    const r = fieldRig({ '/v1/field/tick': () => (limited ? { status: 429, json: { error: 'rate', retryAfter: 3 }, retryAfter: '3' } : { status: 200, json: { players: [] } }) });
    r.online.update(1 / 60);
    await r.timers.advance(1500);
    limited = true;
    await r.timers.advance(500);
    const n = r.net.calls.length;
    await r.timers.advance(2500);
    expect(r.net.calls.length).toBe(n);
    limited = false;
    await r.timers.advance(1000);
    expect(r.net.calls.length).toBeGreaterThan(n);
    r.pageHide();
    expect(r.beacon).toEqual([BASE + '/v1/field/leave {"sid":"sid-1"}']);
    r.online.stop();
    expect(r.paths()[r.paths().length - 1]).toBe('/v1/field/leave');
    const m = r.net.calls.length;
    await r.timers.advance(10000);
    expect(r.net.calls.length).toBe(m);
  });

  it('shared fields off: board features only, no room traffic', async () => {
    const r = rig({ shared: false, handler: () => ({ status: 200, json: board() }) });
    r.online.update(1 / 60);
    await r.timers.advance(10000);
    expect(r.net.calls).toHaveLength(0);
    expect((r.online as OnlineImpl).sharedFields).toBe(false);
  });
});
