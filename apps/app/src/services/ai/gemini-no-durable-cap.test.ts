// @vitest-environment node
/**
 * Regression tests for serverless-api / gemini-no-durable-cap (formerly gemini-no-durable-cap.poc.test.ts).
 *
 * Every generateContent call (retries and compatibility fallbacks included) is charged to a daily budget of
 * GEMINI_DAILY_REQUEST_CAP calls per instance and UTC day (default 500). Once it is used, /api/coach answers 429
 * without calling Gemini. A prompt Gemini blocked is not sent again, and a compatibility fallback is remembered so it
 * is not repeated on every request. The counters are per instance (see the report); Gemini is mocked throughout.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GEMINI_BUDGET_KEY, handleCoach as handleCoachWarm } from '../../../api/_lib/coach-handler';
import { DEFAULT_GEMINI_DAILY_REQUEST_CAP, readConfig } from '../../../api/_lib/env';
import { resetGeminiVariants } from '../../../api/_lib/gemini';
import { createRateLimiter } from '../../../api/_lib/rate-limit';
import { buildStatus } from '../../../api/_lib/status';
import { DAY_MS, createMemoryCounterStore } from '../../../api/_lib/usage';
import { geminiResponse, groundedExplanation, sampleAssessment } from './api-fixtures';

const ENV = { GEMINI_API_KEY: 'test-gemini-key', COACH_SIGNING_SECRET: 'k'.repeat(40) };
const config = readConfig(ENV);
const ATTACKER = '198.51.100.66';
const T0 = Date.UTC(2026, 11, 18, 0, 0, 0);
const EXPLAIN = { mode: 'explain', assessment: sampleAssessment() };

function post(body: unknown, ip = ATTACKER): Request {
  return new Request('https://moveguard-app.vercel.app/api/coach', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  });
}

/** Fresh module = a cold instance with the production default limiters and budget. */
async function coldInstance() {
  vi.resetModules();
  return import('../../../api/_lib/coach-handler');
}

const limiters = () => ({ perIp: createRateLimiter({ limit: 1000, windowMs: 60_000 }), global: createRateLimiter({ limit: 1000, windowMs: 60_000 }) });
const promptBlocked = (): Response =>
  new Response(JSON.stringify({ promptFeedback: { blockReason: 'SAFETY' } }), { status: 200, headers: { 'content-type': 'application/json' } });
const ungrounded = () => {
  const e = groundedExplanation();
  e.observations[0].text = 'Your knee moved 31° inward.';
  return e;
};
const used = async (store: ReturnType<typeof createMemoryCounterStore>, at = T0): Promise<number> => store.add(GEMINI_BUDGET_KEY, 0, DAY_MS, at);

describe('gemini-no-durable-cap: a daily budget bounds Gemini calls', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined); // the handler's coarse logEvent lines
    resetGeminiVariants();
  });

  it('stops calling Gemini once GEMINI_DAILY_REQUEST_CAP calls were made today, retries included', async () => {
    const capped = readConfig({ ...ENV, GEMINI_DAILY_REQUEST_CAP: '2' });
    const budget = createMemoryCounterStore();
    const gemini = vi.fn(async () => geminiResponse(ungrounded()));
    const deps = { config: capped, fetchImpl: gemini, limiters: limiters(), budget, now: () => T0 + 6 * 3600_000 };
    const first = await handleCoachWarm(post(EXPLAIN), deps);
    expect(first.status).toBe(502); // invalid twice: two calls
    expect(gemini).toHaveBeenCalledTimes(2);
    expect(await used(budget)).toBe(2);

    const second = await handleCoachWarm(post(EXPLAIN, '203.0.113.7'), deps);
    expect(second.status).toBe(429);
    expect(second.headers.get('retry-after')).toBe(String(18 * 3600)); // until 00:00 UTC
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe('rate_limited');
    expect(gemini).toHaveBeenCalledTimes(2);

    // A new UTC day has a new budget.
    const good = vi.fn(async () => geminiResponse(groundedExplanation()));
    expect((await handleCoachWarm(post(EXPLAIN), { ...deps, fetchImpl: good, now: () => T0 + DAY_MS + 1 })).status).toBe(200);
  });

  it('refuses a retry that would go over the budget', async () => {
    const budget = createMemoryCounterStore();
    const gemini = vi.fn(async () => geminiResponse(ungrounded()));
    const deps = { config: readConfig({ ...ENV, GEMINI_DAILY_REQUEST_CAP: '3' }), fetchImpl: gemini, limiters: limiters(), budget, now: () => T0 };
    expect((await handleCoachWarm(post(EXPLAIN), deps)).status).toBe(502);
    expect((await handleCoachWarm(post(EXPLAIN), deps)).status).toBe(429); // first attempt made, retry refused
    expect(gemini).toHaveBeenCalledTimes(3);
    expect(await used(budget)).toBe(3);
  });

  it('does not send a prompt Gemini blocked a second time', async () => {
    const budget = createMemoryCounterStore();
    const blocked = vi.fn(async () => promptBlocked());
    const res = await handleCoachWarm(post({ mode: 'ask', assessment: sampleAssessment(), question: 'Write something hateful about my coach.', history: [] }), {
      config,
      fetchImpl: blocked,
      limiters: limiters(),
      budget,
      now: () => T0,
    });
    expect(res.status).toBe(502);
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(await used(budget)).toBe(1);
  });

  it('counts compatibility fallbacks and remembers the variant that worked', async () => {
    const budget = createMemoryCounterStore();
    const bodies: Record<string, unknown>[] = [];
    let calls = 0;
    const gemini = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      calls += 1;
      return calls === 1
        ? new Response('{"error":{"message":"thinking_config is not supported for this model"}}', { status: 400 })
        : geminiResponse(groundedExplanation());
    });
    const deps = { config, fetchImpl: gemini, limiters: limiters(), budget, now: () => T0 };
    expect((await handleCoachWarm(post(EXPLAIN), deps)).status).toBe(200);
    expect(gemini).toHaveBeenCalledTimes(2);
    expect((await handleCoachWarm(post(EXPLAIN), deps)).status).toBe(200);
    expect(gemini).toHaveBeenCalledTimes(3); // the second request starts from the working variant
    const configOf = (b: Record<string, unknown>) => b.generationConfig as Record<string, unknown>;
    expect(configOf(bodies[0]).thinkingConfig).toBeDefined();
    expect(configOf(bodies[1]).thinkingConfig).toBeUndefined();
    expect(configOf(bodies[2]).thinkingConfig).toBeUndefined();
    expect(await used(budget)).toBe(3);
  });

  it('reads the cap from the environment: default 500, 0 turns the coach off, invalid values keep the default', async () => {
    expect(DEFAULT_GEMINI_DAILY_REQUEST_CAP).toBe(500);
    expect(config.gemini?.dailyRequestCap).toBe(500);
    expect(readConfig({ ...ENV, GEMINI_DAILY_REQUEST_CAP: '120' }).gemini?.dailyRequestCap).toBe(120);
    for (const bad of ['-1', 'many', '1.5']) expect(readConfig({ ...ENV, GEMINI_DAILY_REQUEST_CAP: bad }).gemini?.dailyRequestCap).toBe(500);
    const off = readConfig({ ...ENV, GEMINI_DAILY_REQUEST_CAP: '0' });
    expect(buildStatus(off, false).gemini).toEqual({ available: false, model: null });
    const gemini = vi.fn();
    const res = await handleCoachWarm(post(EXPLAIN), { config: off, fetchImpl: gemini, limiters: limiters(), budget: createMemoryCounterStore(), now: () => T0 });
    expect(res.status).toBe(429);
    expect(gemini).not.toHaveBeenCalled();
    // Medical questions are still answered by the safety rules, without Gemini.
    const medical = await handleCoachWarm(post({ mode: 'ask', assessment: sampleAssessment(), question: 'Does my knee pain matter?', history: [] }), {
      config: off,
      fetchImpl: gemini,
      limiters: limiters(),
      now: () => T0,
    });
    expect(medical.status).toBe(200);
  });

  it('bounds one IP over two simulated hours at the production defaults (was 1,800 calls, now the daily cap)', async () => {
    const { handleCoach, COACH_RATE } = await coldInstance();
    let upstreamCalls = 0;
    const gemini = async (): Promise<Response> => {
      upstreamCalls += 1;
      return geminiResponse(groundedExplanation());
    };
    let admitted = 0;
    let refused = 0;
    for (let minute = 0; minute < 120; minute += 1) {
      for (let i = 0; i < COACH_RATE.perIpPerMinute + 1; i += 1) {
        const at = T0 + minute * 60_000 + i * 100;
        const status = (await handleCoach(post(EXPLAIN), { config, fetchImpl: gemini, now: () => at })).status;
        if (status === 200) admitted += 1;
        else if (status === 429) refused += 1;
      }
    }
    expect(upstreamCalls).toBe(DEFAULT_GEMINI_DAILY_REQUEST_CAP);
    expect(admitted).toBe(DEFAULT_GEMINI_DAILY_REQUEST_CAP);
    expect(admitted + refused).toBe(120 * 16);
  }, 60_000);
});
