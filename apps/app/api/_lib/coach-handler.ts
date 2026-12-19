/**
 * POST /api/coach: grounded Gemini explanations and Q&A for one assessment summary.
 *
 * Gemini spend is bounded by: the client's own limit (15 a minute, every request); a shared window (150 a minute) charged
 * only by requests that will call Gemini; and a daily budget of GEMINI_DAILY_REQUEST_CAP generateContent calls per
 * UTC day, charged before every call (retries and compatibility fallbacks included). A prompt Gemini blocked is not
 * sent again. Counters live in instance memory (see usage.ts), so with several instances each has its own budget.
 */
import type { AiConfig } from './env.js';
import { COACH_LIMITS, parseCoachRequest } from './coach-input.js';
import { ASK_SCHEMA, askRequest, explainRequest, explainSchema } from './coach-prompt.js';
import { generateJson, type GeminiFailure } from './gemini.js';
import {
  DECLINE_MEDICAL,
  DECLINE_UNRELATED,
  checkAnswer,
  checkExplanation,
  isMedicalQuestion,
  type ExplanationOut,
  type Problem,
} from './grounding.js';
import { clientIp, errorResponse, isCrossSiteBrowserRequest, json, logEvent, methodNotAllowed, rateLimited, readJsonBody } from './http.js';
import { trustedHistory } from './history.js';
import { createRateLimiter, type RateLimiter } from './rate-limit.js';
import { signCoachTurn, signSpeech } from './signing.js';
import { buildSpeechText } from './speech.js';
import { DAY_MS, chargeQuota, createMemoryCounterStore, windowEnd, type CounterStore } from './usage.js';

export const COACH_RATE = { perIpPerMinute: 15, globalPerMinute: 150 } as const;
/** Total time budget (function maxDuration is 30 s) and the per-attempt Gemini timeout. */
export const COACH_BUDGET_MS = 26_000;
export const GEMINI_TIMEOUT_MS = 20_000;
/** Shown as the "model" of answers produced by MoveGuard's own safety rules rather than Gemini. */
export const RULES_MODEL = 'moveguard-safety-rules';
export const GEMINI_BUDGET_KEY = 'gemini:calls';

export interface CoachDeps {
  config: AiConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  limiters?: { perIp: RateLimiter; global: RateLimiter };
  /** daily Gemini call counter (key GEMINI_BUDGET_KEY) */
  budget?: CounterStore;
}

const defaultLimiters = {
  perIp: createRateLimiter({ limit: COACH_RATE.perIpPerMinute, windowMs: 60_000 }),
  global: createRateLimiter({ limit: COACH_RATE.globalPerMinute, windowMs: 60_000 }),
};
const defaultBudget = createMemoryCounterStore(16);

/** Only the explanation summary may be spoken (speech.ts); the fields are left out when it is too long to speak. */
function speechFields(e: ExplanationOut, sign: (text: string) => string): { speechText?: string; speechSig?: string } {
  const speechText = buildSpeechText(e.summary);
  return speechText ? { speechText, speechSig: sign(speechText) } : {};
}

export async function handleCoach(request: Request, deps: CoachDeps): Promise<Response> {
  if (request.method !== 'POST') return methodNotAllowed(['POST']);
  if (isCrossSiteBrowserRequest(request)) return errorResponse(403, 'forbidden', 'Cross-site requests are not allowed.');
  const now = deps.now ?? Date.now;
  const { gemini, signingSecret } = deps.config;
  if (!gemini || !signingSecret) return errorResponse(503, 'not_configured', 'The AI coach is not configured on this deployment.');

  // The client's own limit applies to every request; the shared window only to requests that will call Gemini.
  const limiters = deps.limiters ?? defaultLimiters;
  const own = limiters.perIp.check(clientIp(request), now());
  if (!own.allowed) return rateLimited(own.retryAfterSec);

  const body = await readJsonBody(request, COACH_LIMITS.bodyBytes);
  if (!body.ok) return body.response;
  const parsed = parseCoachRequest(body.value);
  if (!parsed.ok) return errorResponse(400, 'bad_request', parsed.message);
  const req = parsed.value;
  const sign = (text: string): string => signSpeech(text, signingSecret, now());
  // Answers are not signed for speech (only the explanation summary may be spoken). Each answer is signed together
  // with its question instead, so the client can send it back as a trusted turn of later history.
  const answer = (question: string, text: string, model: string, declined: boolean): Response =>
    json({ answer: text, model, declined, coachSig: signCoachTurn(question, text, signingSecret, now()) });

  if (req.mode === 'ask' && isMedicalQuestion(req.question)) return answer(req.question, DECLINE_MEDICAL, RULES_MODEL, true);
  const history = req.mode === 'ask' ? trustedHistory(req.history, signingSecret, now()) : [];

  const shared = limiters.global.check('*', now());
  if (!shared.allowed) return rateLimited(shared.retryAfterSec);

  // Charged before every generateContent request; once today's budget is used, Gemini is not called again.
  const budget = deps.budget ?? defaultBudget;
  const allowCall = async (): Promise<boolean> =>
    (await chargeQuota(budget, { key: GEMINI_BUDGET_KEY, limit: gemini.dailyRequestCap, windowMs: DAY_MS }, now())).ok;

  const start = now();
  let problems: Problem[] | undefined;
  let failure: GeminiFailure | 'invalid' = 'invalid';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remaining = COACH_BUDGET_MS - (now() - start);
    if (attempt > 0 && remaining < 5_000) break;
    const prompt =
      req.mode === 'explain' ? explainRequest(req.assessment, problems) : askRequest(req.assessment, req.question, history, problems);
    const result = await generateJson({
      apiKey: gemini.apiKey,
      model: gemini.model,
      ...prompt,
      responseSchema: req.mode === 'explain' ? explainSchema(req.assessment) : ASK_SCHEMA,
      timeoutMs: Math.min(GEMINI_TIMEOUT_MS, remaining),
      fetchImpl: deps.fetchImpl,
      beforeRequest: allowCall,
    });

    if (!result.ok) {
      failure = result.reason;
      logEvent('coach', 'gemini_failed', { reason: result.reason, status: result.status ?? 0, attempt });
      // Do not retry when retrying cannot help: our daily budget, Google's quota, a timeout, key or configuration
      // problems, or a prompt Gemini blocked (the same prompt would be blocked again).
      if (result.reason === 'over_budget' || result.reason === 'rate_limited' || result.reason === 'timeout' || result.reason === 'blocked') break;
      if (result.reason === 'http' && (result.status ?? 500) < 500) break;
      problems = result.reason === 'truncated' ? ['length'] : result.reason === 'bad_json' || result.reason === 'empty' ? ['schema'] : undefined;
      continue;
    }

    const model = result.modelVersion ?? gemini.model;
    if (req.mode === 'explain') {
      const checked = checkExplanation(result.data, req.assessment);
      if (checked.ok) return json({ ...checked.value, model, ...speechFields(checked.value, sign) });
      problems = checked.problems;
    } else {
      const checked = checkAnswer(result.data, req.assessment);
      if (checked.ok) {
        if (checked.value.declined) {
          return answer(req.question, checked.value.declineReason === 'medical' ? DECLINE_MEDICAL : DECLINE_UNRELATED, model, true);
        }
        return answer(req.question, checked.value.answer, model, false);
      }
      problems = checked.problems;
    }
    failure = 'invalid';
    logEvent('coach', 'output_rejected', { problems: problems.join(','), attempt });
  }

  switch (failure) {
    case 'over_budget':
      logEvent('coach', 'daily_request_cap_reached', { cap: gemini.dailyRequestCap });
      return errorResponse(429, 'rate_limited', 'The AI coach has reached its limit for today. Please try again tomorrow.', {
        'Retry-After': String(Math.max(1, Math.ceil((windowEnd(now(), DAY_MS) - now()) / 1000))),
      });
    case 'rate_limited':
      return errorResponse(429, 'rate_limited', 'The AI coach is busy right now. Please try again in a minute.', { 'Retry-After': '30' });
    case 'timeout':
      return errorResponse(504, 'timeout', 'The AI coach took too long to answer. Please try again.');
    case 'http':
    case 'network':
      return errorResponse(503, 'upstream_unavailable', 'The AI coach is unavailable right now. Please try again later.');
    default:
      return errorResponse(502, 'invalid_output', 'The AI coach could not produce a reliable answer this time.');
  }
}
