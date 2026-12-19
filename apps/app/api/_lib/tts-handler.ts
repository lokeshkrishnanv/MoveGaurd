/**
 * POST /api/tts: ElevenLabs speech for an explanation summary carrying a valid signature from /api/coach.
 *
 * Spend is bounded in this order (docs/briefs/app-ai.md, "ElevenLabs credit budget"):
 *  1. per client, on every request: 3 a minute and 20 a day;
 *  2. the signed text must be the short summary, at most SPEECH_MAX_CHARS after unit symbols are spelled out (the
 *     characters ElevenLabs bills);
 *  3. repeated text is served from the audio cache, and concurrent requests for the same audio share one upstream call;
 *  4. only a request that will reach ElevenLabs is charged to the instance-wide budgets: 60 calls a minute and
 *     ELEVENLABS_DAILY_CHAR_CAP characters a UTC day.
 * Counters live in instance memory (see usage.ts), so with several instances each has its own budget.
 */
import { createHash } from 'node:crypto';
import type { AiConfig } from './env.js';
import { binary, clientIp, errorResponse, isCrossSiteBrowserRequest, logEvent, methodNotAllowed, rateLimited, readJsonBody, type ApiErrorCode } from './http.js';
import { createRateLimiter, type RateLimiter } from './rate-limit.js';
import { verifySpeech } from './signing.js';
import { SPEECH_MAX_CHARS, toSpeakable } from './speech.js';
import { DAY_MS, chargeQuota, createMemoryCounterStore, type CounterStore } from './usage.js';

export { toSpeakable } from './speech.js';

export const TTS_LIMITS = { bodyBytes: 4096, textChars: SPEECH_MAX_CHARS, sigChars: 200 } as const;
export const TTS_RATE = { perIpPerMinute: 3, perIpPerDay: 20, globalPerMinute: 60 } as const;
export const TTS_TIMEOUT_MS = 20_000;
const ELEVEN_BASE = 'https://api.elevenlabs.io/v1/text-to-speech';
const CHAR_BUDGET_KEY = 'elevenlabs:chars';

export interface AudioCache {
  get(key: string): Uint8Array<ArrayBuffer> | undefined;
  set(key: string, bytes: Uint8Array<ArrayBuffer>): void;
}

/** Small in-memory LRU so replaying the same coach text does not spend credits again (per instance). */
export function createAudioCache(maxEntries = 32, maxBytes = 24 * 1024 * 1024): AudioCache {
  const map = new Map<string, Uint8Array<ArrayBuffer>>();
  let total = 0;
  return {
    get(key) {
      const hit = map.get(key);
      if (hit) {
        map.delete(key);
        map.set(key, hit);
      }
      return hit;
    },
    set(key, bytes) {
      if (bytes.byteLength > maxBytes) return;
      const old = map.get(key);
      if (old) {
        total -= old.byteLength;
        map.delete(key);
      }
      map.set(key, bytes);
      total += bytes.byteLength;
      while (map.size > maxEntries || total > maxBytes) {
        const oldest = map.keys().next().value;
        if (oldest === undefined) break;
        total -= map.get(oldest)?.byteLength ?? 0;
        map.delete(oldest);
      }
    },
  };
}

/** Daily counters: per-client requests (bounded memory) and instance-wide characters, in separate stores. */
export interface TtsBudget {
  perIp: CounterStore;
  global: CounterStore;
}

export function createTtsBudget(): TtsBudget {
  return { perIp: createMemoryCounterStore(), global: createMemoryCounterStore(16) };
}

/** Outcome of one upstream synthesis, shared by every request that waited for it. */
export type SpeechResult =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; status: number; code: ApiErrorCode; message: string; headers?: Record<string, string> };

export interface TtsDeps {
  config: AiConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** per-minute sliding windows: `perIp` counts every request, `global` only calls that reach ElevenLabs */
  limiters?: { perIp: RateLimiter; global: RateLimiter };
  budget?: TtsBudget;
  cache?: AudioCache;
  /** synthesis in progress by cache key (default: one map per cache) */
  inflight?: Map<string, Promise<SpeechResult>>;
}

const defaultLimiters = {
  perIp: createRateLimiter({ limit: TTS_RATE.perIpPerMinute, windowMs: 60_000 }),
  global: createRateLimiter({ limit: TTS_RATE.globalPerMinute, windowMs: 60_000 }),
};
const defaultBudget = createTtsBudget();
const defaultCache = createAudioCache();
const inflightByCache = new WeakMap<AudioCache, Map<string, Promise<SpeechResult>>>();

function inflightFor(cache: AudioCache): Map<string, Promise<SpeechResult>> {
  let map = inflightByCache.get(cache);
  if (!map) {
    map = new Map();
    inflightByCache.set(cache, map);
  }
  return map;
}

function dailyLimit(message: string, retryAfterSec: number): Response {
  return errorResponse(429, 'rate_limited', message, { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSec))) });
}

type SpeechFailure = Extract<SpeechResult, { ok: false }>;
const UNAVAILABLE: SpeechFailure = { ok: false, status: 503, code: 'upstream_unavailable', message: 'Speech is unavailable right now.' };
const busy = (retryAfterSec: number, message = 'Speech is busy right now. Please try again shortly.'): SpeechFailure => ({
  ok: false,
  status: 429,
  code: 'rate_limited',
  message,
  headers: { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSec))) },
});

/** One ElevenLabs call. `refund` is true when ElevenLabs answered with an error, so no characters were billed. */
async function synthesize(
  doFetch: typeof fetch,
  elevenlabs: NonNullable<AiConfig['elevenlabs']>,
  voiceId: string,
  speakable: string,
): Promise<{ result: SpeechResult; refund: boolean }> {
  let res: Response;
  try {
    res = await doFetch(`${ELEVEN_BASE}/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': elevenlabs.apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text: speakable,
        model_id: elevenlabs.modelId,
        voice_settings: { stability: 0.6, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 0.95 },
      }),
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    const timedOut = name === 'TimeoutError' || name === 'AbortError';
    logEvent('tts', 'elevenlabs_failed', { reason: timedOut ? 'timeout' : 'network' });
    // The request may have been processed (and billed), so its characters stay charged.
    const result: SpeechFailure = timedOut ? { ok: false, status: 504, code: 'timeout', message: 'Speech took too long. Please try again.' } : UNAVAILABLE;
    return { result, refund: false };
  }

  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.startsWith('audio/')) {
    let code = '';
    if (type.includes('json')) {
      const detail = ((await res.json().catch(() => null)) as { detail?: { code?: unknown } } | null)?.detail;
      code = typeof detail?.code === 'string' ? detail.code.slice(0, 40) : '';
    }
    logEvent('tts', 'elevenlabs_failed', { status: res.status, code });
    return { result: res.status === 429 ? busy(20) : UNAVAILABLE, refund: !res.ok };
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0) return { result: UNAVAILABLE, refund: false };
  return { result: { ok: true, bytes }, refund: false };
}

export async function handleTts(request: Request, deps: TtsDeps): Promise<Response> {
  if (request.method !== 'POST') return methodNotAllowed(['POST']);
  if (isCrossSiteBrowserRequest(request)) return errorResponse(403, 'forbidden', 'Cross-site requests are not allowed.');
  const now = deps.now ?? Date.now;
  const { elevenlabs, signingSecret } = deps.config;
  if (!elevenlabs || !signingSecret) return errorResponse(503, 'not_configured', 'ElevenLabs speech is not configured on this deployment.');

  // 1. Per-client limits on every request. A client over its own limit never reaches the shared budgets.
  const ip = clientIp(request);
  const limiters = deps.limiters ?? defaultLimiters;
  const budget = deps.budget ?? defaultBudget;
  const perMinute = limiters.perIp.check(ip, now());
  if (!perMinute.allowed) return rateLimited(perMinute.retryAfterSec);
  const perDay = await chargeQuota(budget.perIp, { key: ip, limit: TTS_RATE.perIpPerDay, windowMs: DAY_MS }, now());
  if (!perDay.ok) return dailyLimit("You have reached today's limit for spoken answers. Please try again tomorrow.", perDay.retryAfterSec);

  // 2. Only short coach text with a valid signature.
  const body = await readJsonBody(request, TTS_LIMITS.bodyBytes);
  if (!body.ok) return body.response;
  const b = body.value as { text?: unknown; sig?: unknown; voiceId?: unknown } | null;
  if (!b || typeof b !== 'object' || typeof b.text !== 'string' || typeof b.sig !== 'string') {
    return errorResponse(400, 'bad_request', 'text and sig are required.');
  }
  if (b.text.length < 1 || b.text.length > TTS_LIMITS.textChars) return errorResponse(400, 'bad_request', `text must be 1 to ${TTS_LIMITS.textChars} characters.`);
  if (b.sig.length > TTS_LIMITS.sigChars || !verifySpeech(b.text, b.sig, signingSecret, now())) {
    return errorResponse(403, 'invalid_signature', 'Only text written by the MoveGuard coach can be spoken.');
  }
  const speakable = toSpeakable(b.text);
  if (speakable.length > SPEECH_MAX_CHARS) return errorResponse(400, 'bad_request', 'This text is too long to be spoken.');
  let voiceId = elevenlabs.voices[0].id;
  if (b.voiceId !== undefined && b.voiceId !== null) {
    const match = typeof b.voiceId === 'string' ? elevenlabs.voices.find((v) => v.id === b.voiceId) : undefined;
    if (!match) return errorResponse(400, 'bad_request', 'Unknown voice.');
    voiceId = match.id;
  }

  // 3. Cached audio, or a synthesis already in progress for the same audio, costs nothing more.
  const cache = deps.cache ?? defaultCache;
  const cacheKey = createHash('sha256').update(`${voiceId}|${elevenlabs.modelId}|${b.text}`).digest('hex');
  const cached = cache.get(cacheKey);
  if (cached) return binary(cached, 'audio/mpeg');
  const inflight = deps.inflight ?? inflightFor(cache);
  let pending = inflight.get(cacheKey);
  if (!pending) {
    const job = (async (): Promise<SpeechResult> => {
      // 4. Instance-wide budgets, charged only for calls that will reach ElevenLabs.
      const global = limiters.global.check('*', now());
      if (!global.allowed) return busy(global.retryAfterSec);
      const chars = await chargeQuota(budget.global, { key: CHAR_BUDGET_KEY, limit: elevenlabs.dailyCharCap, windowMs: DAY_MS, amount: speakable.length }, now());
      if (!chars.ok) {
        logEvent('tts', 'daily_char_cap_reached', { cap: elevenlabs.dailyCharCap });
        return busy(chars.retryAfterSec, 'Spoken answers have reached their limit for today. Please try again tomorrow.');
      }
      const { result, refund } = await synthesize(deps.fetchImpl ?? fetch, elevenlabs, voiceId, speakable);
      if (result.ok) cache.set(cacheKey, result.bytes);
      else if (refund) await chars.refund();
      return result;
    })();
    // Registered before this request first awaits, so concurrent duplicates find it.
    const shared: Promise<SpeechResult> = job.finally(() => {
      if (inflight.get(cacheKey) === shared) inflight.delete(cacheKey);
    });
    inflight.set(cacheKey, shared);
    pending = shared;
  }
  const result = await pending;
  return result.ok ? binary(result.bytes, 'audio/mpeg') : errorResponse(result.status, result.code, result.message, result.headers);
}
