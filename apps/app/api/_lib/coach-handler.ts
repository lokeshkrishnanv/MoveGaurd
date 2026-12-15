/** POST /api/coach: grounded Gemini explanations and Q&A for one assessment summary. */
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
import { checkLimits, createRateLimiter, type RateLimiter } from './rate-limit.js';
import { signSpeech } from './signing.js';

export const COACH_RATE = { perIpPerMinute: 15, globalPerMinute: 150 } as const;
/** Total time budget (function maxDuration is 30 s) and the per-attempt Gemini timeout. */
export const COACH_BUDGET_MS = 26_000;
export const GEMINI_TIMEOUT_MS = 20_000;
/** Shown as the "model" of answers produced by MoveGuard's own safety rules rather than Gemini. */
export const RULES_MODEL = 'moveguard-safety-rules';
export const SPEECH_MAX_CHARS = 900;

export interface CoachDeps {
  config: AiConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  limiters?: { perIp: RateLimiter; global: RateLimiter };
}

const defaultLimiters = {
  perIp: createRateLimiter({ limit: COACH_RATE.perIpPerMinute, windowMs: 60_000 }),
  global: createRateLimiter({ limit: COACH_RATE.globalPerMinute, windowMs: 60_000 }),
};

const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);

/** The text /api/tts may speak for an explanation (≤ 900 chars; drops observations, then steps, if too long). */
export function buildSpeechText(e: ExplanationOut, max: number = SPEECH_MAX_CHARS): string {
  const steps = e.nextSteps.length > 0 ? [`Next steps. ${e.nextSteps.map(sentence).join(' ')}`] : [];
  const full = [sentence(e.summary), ...e.observations.map((o) => sentence(o.text)), ...steps].join(' ');
  if (full.length <= max) return full;
  const shorter = [sentence(e.summary), ...steps].join(' ');
  if (shorter.length <= max) return shorter;
  return sentence(e.summary).slice(0, max);
}

export async function handleCoach(request: Request, deps: CoachDeps): Promise<Response> {
  if (request.method !== 'POST') return methodNotAllowed(['POST']);
  if (isCrossSiteBrowserRequest(request)) return errorResponse(403, 'forbidden', 'Cross-site requests are not allowed.');
  const now = deps.now ?? Date.now;
  const { gemini, signingSecret } = deps.config;
  if (!gemini || !signingSecret) return errorResponse(503, 'not_configured', 'The AI coach is not configured on this deployment.');

  const limiters = deps.limiters ?? defaultLimiters;
  const decision = checkLimits(limiters.perIp, limiters.global, clientIp(request), now());
  if (!decision.allowed) return rateLimited(decision.retryAfterSec);

  const body = await readJsonBody(request, COACH_LIMITS.bodyBytes);
  if (!body.ok) return body.response;
  const parsed = parseCoachRequest(body.value);
  if (!parsed.ok) return errorResponse(400, 'bad_request', parsed.message);
  const req = parsed.value;
  const sign = (text: string): string => signSpeech(text, signingSecret, now());

  if (req.mode === 'ask' && isMedicalQuestion(req.question)) {
    return json({ answer: DECLINE_MEDICAL, model: RULES_MODEL, speechSig: sign(DECLINE_MEDICAL), declined: true });
  }

  const start = now();
  let problems: Problem[] | undefined;
  let failure: GeminiFailure | 'invalid' = 'invalid';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const remaining = COACH_BUDGET_MS - (now() - start);
    if (attempt > 0 && remaining < 5_000) break;
    const prompt =
      req.mode === 'explain' ? explainRequest(req.assessment, problems) : askRequest(req.assessment, req.question, req.history, problems);
    const result = await generateJson({
      apiKey: gemini.apiKey,
      model: gemini.model,
      ...prompt,
      responseSchema: req.mode === 'explain' ? explainSchema(req.assessment) : ASK_SCHEMA,
      timeoutMs: Math.min(GEMINI_TIMEOUT_MS, remaining),
      fetchImpl: deps.fetchImpl,
    });

    if (!result.ok) {
      failure = result.reason;
      logEvent('coach', 'gemini_failed', { reason: result.reason, status: result.status ?? 0, attempt });
      // Do not retry when retrying cannot help (quota, timeout, key/config problems).
      if (result.reason === 'rate_limited' || result.reason === 'timeout') break;
      if (result.reason === 'http' && (result.status ?? 500) < 500) break;
      problems = result.reason === 'truncated' ? ['length'] : result.reason === 'bad_json' ? ['schema'] : undefined;
      continue;
    }

    const model = result.modelVersion ?? gemini.model;
    if (req.mode === 'explain') {
      const checked = checkExplanation(result.data, req.assessment);
      if (checked.ok) {
        const speechText = buildSpeechText(checked.value);
        return json({ ...checked.value, model, speechText, speechSig: sign(speechText) });
      }
      problems = checked.problems;
    } else {
      const checked = checkAnswer(result.data, req.assessment);
      if (checked.ok) {
        if (checked.value.declined) {
          const message = checked.value.declineReason === 'medical' ? DECLINE_MEDICAL : DECLINE_UNRELATED;
          return json({ answer: message, model, speechSig: sign(message), declined: true });
        }
        return json({ answer: checked.value.answer, model, speechSig: sign(checked.value.answer), declined: false });
      }
      problems = checked.problems;
    }
    failure = 'invalid';
    logEvent('coach', 'output_rejected', { problems: problems.join(','), attempt });
  }

  switch (failure) {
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
