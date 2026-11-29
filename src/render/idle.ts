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
    if (d.didTimeout || d.timeRemaining() > 6) this.runOne();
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
