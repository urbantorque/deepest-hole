/**
 * Phase 4 perf (QA R1-11): run one-off heavy builds (Gerald's cavern shell, Gerald, Wendy) in the
 * browser's idle time, well before they are needed, instead of in the frame they first appear.
 * Without requestIdleCallback (Safari, Node tests) a queued job runs inline on the next tick().
 * Jobs are closures created once per job (never per frame); tick() allocates nothing.
 */
export interface IdleDeadlineLike {
  readonly didTimeout: boolean;
  timeRemaining(): number;
}

export type IdleScheduler = (fn: (deadline: IdleDeadlineLike) => void) => void;

/**
 * QA R3-02: idle-callback work runs between frames, where the perf probe's frame timings cannot
 * see it, so every idle runner times itself into this meter (debug probe: main.ts PerfProbe).
 * Sources: chunk prefetch jobs, IdleJobs (cavern shell, Gerald, Wendy), museum and room-prop
 * builds, sound bakes. Always on: two clock reads per idle callback that did work.
 */
export const IDLE_CHUNKS = 0;
export const IDLE_JOBS = 1;
export const IDLE_MUSEUM = 2;
export const IDLE_AUDIO = 3;
/** Probe field names per source (perf stats: idle<Name>N / Ms / Max). */
export const IDLE_SOURCE_NAMES = ['Chunks', 'Jobs', 'Museum', 'Audio'] as const;

export const idleNow: () => number =
  typeof performance !== 'undefined' && typeof performance.now === 'function' ? () => performance.now() : () => Date.now();

export const idleMeter = {
  /** Idle callbacks that did work, per source. */
  n: new Float64Array(IDLE_SOURCE_NAMES.length),
  /** Milliseconds of that work, per source. */
  ms: new Float64Array(IDLE_SOURCE_NAMES.length),
  /** Longest single callback (ms), per source. */
  max: new Float64Array(IDLE_SOURCE_NAMES.length),
  /** Idle work (ms) since the perf probe last took it (it books it on the next frame). */
  pendingMs: 0,
  record(source: number, ms: number): void {
    if (!(ms >= 0)) return;
    this.n[source]++;
    this.ms[source] += ms;
    if (ms > this.max[source]) this.max[source] = ms;
    this.pendingMs += ms;
  },
  /** Idle ms since the last call (perf probe, once per frame). */
  take(): number {
    const v = this.pendingMs;
    this.pendingMs = 0;
    return v;
  },
  reset(): void {
    this.n.fill(0);
    this.ms.fill(0);
    this.max.fill(0);
    this.pendingMs = 0;
  },
};

/** requestIdleCallback with a timeout (ms), or null when the browser has none. */
export function browserIdle(timeoutMs: number): IdleScheduler | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { requestIdleCallback?: (fn: IdleRequestCallback, o?: IdleRequestOptions) => number };
  const ric = w.requestIdleCallback;
  if (typeof ric !== 'function') return null;
  const opts: IdleRequestOptions = { timeout: timeoutMs };
  return (fn) => {
    ric.call(window, fn, opts);
  };
}

/** A FIFO of one-off jobs, one per idle period (or one per tick() without an idle scheduler). */
export class IdleJobs {
  private readonly q: (() => void)[] = [];
  private queued = false;
  private readonly run = (d: IdleDeadlineLike): void => {
    this.queued = false;
    // A job may take a few ms: only start one when the idle period has room (or timed out).
    if (d.didTimeout || d.timeRemaining() > 6) {
      const t0 = idleNow();
      this.runOne();
      idleMeter.record(IDLE_JOBS, idleNow() - t0);
    }
    this.kick();
  };

  constructor(private readonly idle: IdleScheduler | null) {}

  get pending(): number {
    return this.q.length;
  }

  add(job: () => void): void {
    this.q.push(job);
    this.kick();
  }

  /** Per frame. Without an idle scheduler: run one queued job now. */
  tick(): void {
    if (this.q.length === 0) return;
    if (!this.idle) this.runOne();
    else this.kick();
  }

  /** Run everything now (tests). */
  flush(): void {
    while (this.q.length > 0) this.runOne();
  }

  private runOne(): void {
    const job = this.q.shift();
    if (!job) return;
    try {
      job();
    } catch (err) {
      console.error('[idle] job failed', err);
    }
  }

  private kick(): void {
    if (this.queued || !this.idle || this.q.length === 0) return;
    this.queued = true;
    this.idle(this.run);
  }
}
