/**
 * Fixed-window usage counters for the daily budgets: ElevenLabs characters, Gemini calls and spoken answers per client.
 *
 * The default store keeps its counters in this instance's memory. They reset on a cold start or a new deployment, and
 * every instance that runs at the same time has its own, so each budget is enforced per instance, best effort. A
 * durable store (for example Redis INCRBY with PEXPIRE, called over REST with fetch) can implement CounterStore to make
 * the budgets global without changing the handlers.
 */

export const DAY_MS = 86_400_000;

export interface CounterStore {
  /**
   * Adds `delta` (negative to give units back) to counter `key` in the fixed window of `windowMs` that contains `now`,
   * and returns the new total. Windows start at multiples of `windowMs` since the Unix epoch, so daily windows reset at
   * 00:00 UTC. Must be atomic (read and update in one step).
   */
  add(key: string, delta: number, windowMs: number, now: number): number | Promise<number>;
}

/** End of the fixed window that contains `now`. */
export function windowEnd(now: number, windowMs: number): number {
  return (Math.floor(now / windowMs) + 1) * windowMs;
}

/**
 * In-memory CounterStore. Memory is bounded: when `maxKeys` counters exist, expired ones are dropped first, then the
 * least recently used. Keep instance-wide counters in their own store so per-client keys can never push them out.
 */
export function createMemoryCounterStore(maxKeys = 10_000): CounterStore {
  const counters = new Map<string, { end: number; total: number }>();
  return {
    add(key, delta, windowMs, now) {
      let entry = counters.get(key);
      if (!entry && counters.size >= maxKeys) {
        for (const [k, e] of counters) if (now >= e.end) counters.delete(k);
        while (counters.size >= maxKeys) {
          const oldest = counters.keys().next().value;
          if (oldest === undefined) break;
          counters.delete(oldest);
        }
      }
      if (!entry || now >= entry.end) entry = { end: windowEnd(now, windowMs), total: 0 };
      entry.total = Math.max(0, entry.total + delta);
      // Re-insert so the Map's order is least recently used first.
      counters.delete(key);
      counters.set(key, entry);
      return entry.total;
    },
  };
}

export interface Quota {
  /** counter key, for example "elevenlabs:chars" or a client address */
  key: string;
  limit: number;
  windowMs: number;
  /** units this request uses (default 1) */
  amount?: number;
}

export type QuotaResult = { ok: true; refund(): Promise<void> } | { ok: false; retryAfterSec: number };

/**
 * Charges `quota` when the new total stays within its limit. Otherwise charges nothing and reports how many seconds
 * remain until the window resets. `refund()` gives the units back (for work that never reached the provider).
 */
export async function chargeQuota(store: CounterStore, quota: Quota, now: number): Promise<QuotaResult> {
  const amount = quota.amount ?? 1;
  const total = await store.add(quota.key, amount, quota.windowMs, now);
  if (total > quota.limit) {
    await store.add(quota.key, -amount, quota.windowMs, now);
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowEnd(now, quota.windowMs) - now) / 1000)) };
  }
  let refunded = false;
  return {
    ok: true,
    async refund() {
      if (refunded) return;
      refunded = true;
      await store.add(quota.key, -amount, quota.windowMs, now);
    },
  };
}
