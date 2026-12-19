/**
 * In-memory sliding-window rate limiter. Serverless instances are ephemeral and may run in parallel, so this is a
 * best-effort per-instance guard (paired with a per-instance global cap), not a distributed quota.
 */
export interface RateDecision {
  allowed: boolean;
  remaining: number;
  /** seconds until the next request would be allowed (0 when allowed) */
  retryAfterSec: number;
}

export interface RateLimiter {
  check(key: string, now?: number): RateDecision;
  /** number of tracked keys (for tests / memory bound) */
  size(): number;
}

export function createRateLimiter(opts: { limit: number; windowMs: number; maxKeys?: number }): RateLimiter {
  const { limit, windowMs } = opts;
  const maxKeys = opts.maxKeys ?? 5000;
  const hits = new Map<string, number[]>();

  const prune = (now: number): void => {
    for (const [key, times] of hits) {
      if (times.length === 0 || times[times.length - 1] <= now - windowMs) hits.delete(key);
    }
    // Still too many keys: drop the oldest-inserted ones (Map keeps insertion order).
    while (hits.size >= maxKeys) {
      const oldest = hits.keys().next().value;
      if (oldest === undefined) break;
      hits.delete(oldest);
    }
  };

  return {
    check(key: string, now: number = Date.now()): RateDecision {
      let times = hits.get(key);
      if (!times) {
        if (hits.size >= maxKeys) prune(now);
        times = [];
        hits.set(key, times);
      }
      const cutoff = now - windowMs;
      while (times.length > 0 && times[0] <= cutoff) times.shift();
      if (times.length >= limit) {
        return { allowed: false, remaining: 0, retryAfterSec: Math.max(1, Math.ceil((times[0] + windowMs - now) / 1000)) };
      }
      times.push(now);
      return { allowed: true, remaining: limit - times.length, retryAfterSec: 0 };
    },
    size: () => hits.size,
  };
}

/**
 * Checks the per-client limiter first and charges the shared per-instance limiter only for requests the client's own
 * limit admitted, so one client cannot use up the shared window with requests that are refused anyway. Handlers go
 * further and charge the shared window only right before they call the provider.
 */
export function checkLimits(perClient: RateLimiter, global: RateLimiter, clientKey: string, now: number = Date.now()): RateDecision {
  const own = perClient.check(clientKey, now);
  if (!own.allowed) return own;
  return global.check('*', now);
}
