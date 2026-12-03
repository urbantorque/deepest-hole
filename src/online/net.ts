/**
 * Roadmap Phase 5, lane W. One JSON POST to the World server that never throws and never hangs:
 * a timeout, a network error or a bad body all come back as `{ ok: false, status: 0 }`.
 * Bodies go as text/plain (a CORS-safelisted type), so browsers send no preflight request and
 * each call costs one round trip; no cookies are sent (credentials: 'omit').
 */

export interface FetchInit {
  method: string;
  body?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  credentials?: 'omit';
  mode?: 'cors';
  keepalive?: boolean;
}

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  headers?: { get(name: string): string | null };
}

export type FetchLike = (url: string, init: FetchInit) => Promise<FetchResponseLike>;

export interface NetResult {
  ok: boolean;
  /** HTTP status, or 0 for a network error / timeout. */
  status: number;
  /** The parsed JSON object (null if none). */
  data: Record<string, unknown> | null;
  /** Seconds to wait (429 Retry-After), else 0. */
  retryAfterS: number;
}

export interface TimerFns {
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
}

export function postJson(fetchFn: FetchLike, url: string, body: unknown, timeoutMs: number, timers: TimerFns): Promise<NetResult> {
  return new Promise<NetResult>((resolve) => {
    let done = false;
    let ctl: AbortController | null = null;
    try {
      ctl = typeof AbortController === 'function' ? new AbortController() : null;
    } catch {
      ctl = null;
    }
    const finish = (r: NetResult): void => {
      if (done) return;
      done = true;
      timers.clearTimer(timer);
      resolve(r);
    };
    const timer = timers.setTimer(() => {
      try {
        if (ctl) ctl.abort();
      } catch {
        /* ignore */
      }
      finish({ ok: false, status: 0, data: null, retryAfterS: 0 });
    }, timeoutMs);
    let text: string;
    try {
      text = JSON.stringify(body);
    } catch {
      finish({ ok: false, status: 0, data: null, retryAfterS: 0 });
      return;
    }
    let p: Promise<FetchResponseLike>;
    try {
      p = fetchFn(url, {
        method: 'POST',
        body: text,
        headers: { 'content-type': 'text/plain;charset=UTF-8' },
        signal: ctl ? ctl.signal : undefined,
        credentials: 'omit',
        mode: 'cors',
      });
    } catch {
      finish({ ok: false, status: 0, data: null, retryAfterS: 0 });
      return;
    }
    p.then(
      (res) => {
        let retry = 0;
        try {
          const h = res.headers && typeof res.headers.get === 'function' ? res.headers.get('retry-after') : null;
          const n = h ? Number(h) : 0;
          retry = Number.isFinite(n) && n > 0 ? Math.min(600, n) : 0;
        } catch {
          retry = 0;
        }
        const status = typeof res.status === 'number' ? res.status : 0;
        Promise.resolve()
          .then(() => res.json())
          .then(
            (data) => {
              const obj = data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : null;
              if (obj && typeof obj.retryAfter === 'number' && retry === 0) retry = Math.min(600, Math.max(0, obj.retryAfter));
              finish({ ok: res.ok === true && obj !== null, status, data: obj, retryAfterS: retry });
            },
            () => finish({ ok: false, status, data: null, retryAfterS: retry }),
          );
      },
      () => finish({ ok: false, status: 0, data: null, retryAfterS: 0 }),
    );
  });
}
