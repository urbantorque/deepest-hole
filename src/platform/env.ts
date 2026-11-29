/**
 * Lane E. Guarded access to browser globals for the platform layer (SPEC §16). Every read is
 * wrapped so a sandboxed iframe (localStorage throws SecurityError), a privacy mode or a Node test
 * run can never throw into the game. Injectable so tests can fake the browser.
 */

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

export interface BrowserEnv {
  /** location.search ('' when unknown). */
  search: string;
  /** navigator.language, or null. */
  language: string | null;
  /** window.localStorage if it can be touched, else null. */
  storage: StorageLike | null;
  /** window.matchMedia, or null. */
  matchMedia: ((query: string) => { matches: boolean }) | null;
  /** min(screen.width, screen.height) in CSS px (0 when unknown). */
  screenMin: number;
  /** navigator.maxTouchPoints (0 when unknown). */
  maxTouchPoints: number;
}

function tryGet<T>(fn: () => T, fallback: T): T {
  try {
    const v = fn();
    return v === undefined ? fallback : v;
  } catch {
    return fallback;
  }
}

/** Snapshot of the real browser (safe in Node: everything falls back). */
export function browserEnv(): BrowserEnv {
  const g = globalThis as unknown as {
    location?: { search?: string };
    navigator?: { language?: string; maxTouchPoints?: number };
    localStorage?: StorageLike;
    matchMedia?: (q: string) => { matches: boolean };
    screen?: { width?: number; height?: number };
  };
  const storage = tryGet<StorageLike | null>(() => {
    const s = g.localStorage;
    if (!s) return null;
    // Touch it once: some sandboxes expose the object but throw on use.
    s.getItem('__dh_probe');
    return s;
  }, null);
  const mm = tryGet(() => (typeof g.matchMedia === 'function' ? g.matchMedia.bind(globalThis) : null), null);
  return {
    search: tryGet(() => String(g.location?.search ?? ''), ''),
    language: tryGet(() => (g.navigator?.language ? String(g.navigator.language) : null), null),
    storage,
    matchMedia: mm,
    screenMin: tryGet(() => Math.min(Number(g.screen?.width) || 0, Number(g.screen?.height) || 0), 0),
    maxTouchPoints: tryGet(() => Number(g.navigator?.maxTouchPoints) || 0, 0),
  };
}

/** Read a URL query parameter from env.search (null if absent). */
export function queryParam(env: BrowserEnv, name: string): string | null {
  try {
    return new URLSearchParams(env.search).get(name);
  } catch {
    return null;
  }
}

/** Device class from a coarse-pointer media query (touch) and the short screen side. */
export function detectDevice(env: BrowserEnv): 'desktop' | 'tablet' | 'mobile' {
  let coarse = false;
  try {
    coarse = !!env.matchMedia && (env.matchMedia('(pointer: coarse)').matches || env.matchMedia('(hover: none)').matches);
  } catch {
    coarse = false;
  }
  if (!coarse) return 'desktop';
  return env.screenMin > 0 && env.screenMin >= 600 ? 'tablet' : 'mobile';
}

/**
 * localStorage-backed data store that never throws. Falls back to memory when storage is
 * unavailable or a write fails (quota), so a session still saves and loads within itself.
 */
export class SafeStore implements StorageLike {
  private readonly mem = new Map<string, string>();
  constructor(private readonly storage: StorageLike | null) {}
  getItem(k: string): string | null {
    if (this.storage) {
      try {
        const v = this.storage.getItem(k);
        if (v !== null && v !== undefined) return v;
      } catch {
        /* fall through to memory */
      }
    }
    return this.mem.has(k) ? (this.mem.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    this.mem.set(k, v);
    if (!this.storage) return;
    try {
      this.storage.setItem(k, v);
    } catch {
      /* quota / sandbox: memory copy keeps this session working */
    }
  }
  removeItem(k: string): void {
    this.mem.delete(k);
    if (!this.storage) return;
    try {
      this.storage.removeItem(k);
    } catch {
      /* ignore */
    }
  }
}
