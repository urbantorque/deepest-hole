/**
 * Token buckets keyed by IP, user or session. In memory, swept of idle keys; one process only
 * (the server is meant to run as a single instance, see DEPLOY.md).
 */

/** @param {{ ratePerS: number, burst: number, now: () => number, maxKeys?: number }} opts */
export function createLimiter(opts) {
  const buckets = new Map();
  const maxKeys = opts.maxKeys ?? 100000;

  /** Take `cost` tokens for `key`. Returns 0 when allowed, else the seconds to wait. */
  function take(key, cost = 1) {
    const t = opts.now();
    let b = buckets.get(key);
    if (!b) {
      if (buckets.size >= maxKeys) sweep(0);
      b = { tokens: opts.burst, at: t };
      buckets.set(key, b);
    } else {
      const refill = ((t - b.at) / 1000) * opts.ratePerS;
      b.tokens = Math.min(opts.burst, b.tokens + (refill > 0 ? refill : 0));
      b.at = t;
    }
    if (b.tokens >= cost) {
      b.tokens -= cost;
      return 0;
    }
    return Math.max(1, Math.ceil((cost - b.tokens) / opts.ratePerS));
  }

  /** Forget buckets idle for longer than `idleMs` (full again by then anyway). */
  function sweep(idleMs = 600000) {
    const t = opts.now();
    for (const [k, b] of buckets) if (t - b.at > idleMs) buckets.delete(k);
    if (buckets.size >= maxKeys) buckets.clear();
  }

  return { take, sweep, size: () => buckets.size };
}
