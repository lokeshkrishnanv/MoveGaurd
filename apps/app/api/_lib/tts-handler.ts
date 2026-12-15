/** POST /api/tts: ElevenLabs speech for coach text carrying a valid signature from /api/coach. */
import { createHash } from 'node:crypto';
import type { AiConfig } from './env.js';
import { binary, clientIp, errorResponse, isCrossSiteBrowserRequest, logEvent, methodNotAllowed, rateLimited, readJsonBody } from './http.js';
import { checkLimits, createRateLimiter, type RateLimiter } from './rate-limit.js';
import { verifySpeech } from './signing.js';

export const TTS_LIMITS = { bodyBytes: 4096, textChars: 900, sigChars: 200 } as const;
export const TTS_RATE = { perIpPerMinute: 8, globalPerMinute: 60 } as const;
export const TTS_TIMEOUT_MS = 20_000;
const ELEVEN_BASE = 'https://api.elevenlabs.io/v1/text-to-speech';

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

/** Deterministic, meaning-preserving rewrite of unit symbols so they are read naturally (after verification). */
export function toSpeakable(text: string): string {
  return text
    .replace(/(\d)\s*°/g, '$1 degrees')
    .replace(/(\d)\s*%/g, '$1 percent')
    .replace(/torso lengths\/s²/g, 'torso lengths per second squared')
    .replace(/(\d) spm\b/g, '$1 steps per minute')
    .replace(/(\d) s\b/g, '$1 seconds');
}

export interface TtsDeps {
  config: AiConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  limiters?: { perIp: RateLimiter; global: RateLimiter };
  cache?: AudioCache;
}

const defaultLimiters = {
  perIp: createRateLimiter({ limit: TTS_RATE.perIpPerMinute, windowMs: 60_000 }),
  global: createRateLimiter({ limit: TTS_RATE.globalPerMinute, windowMs: 60_000 }),
};
const defaultCache = createAudioCache();

export async function handleTts(request: Request, deps: TtsDeps): Promise<Response> {
  if (request.method !== 'POST') return methodNotAllowed(['POST']);
  if (isCrossSiteBrowserRequest(request)) return errorResponse(403, 'forbidden', 'Cross-site requests are not allowed.');
  const now = deps.now ?? Date.now;
  const { elevenlabs, signingSecret } = deps.config;
  if (!elevenlabs || !signingSecret) return errorResponse(503, 'not_configured', 'ElevenLabs speech is not configured on this deployment.');

  const limiters = deps.limiters ?? defaultLimiters;
  const decision = checkLimits(limiters.perIp, limiters.global, clientIp(request), now());
  if (!decision.allowed) return rateLimited(decision.retryAfterSec);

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
  let voiceId = elevenlabs.voices[0].id;
  if (b.voiceId !== undefined && b.voiceId !== null) {
    const match = typeof b.voiceId === 'string' ? elevenlabs.voices.find((v) => v.id === b.voiceId) : undefined;
    if (!match) return errorResponse(400, 'bad_request', 'Unknown voice.');
    voiceId = match.id;
  }

  const cache = deps.cache ?? defaultCache;
  const cacheKey = createHash('sha256').update(`${voiceId}|${elevenlabs.modelId}|${b.text}`).digest('hex');
  const cached = cache.get(cacheKey);
  if (cached) return binary(cached, 'audio/mpeg');

  let res: Response;
  try {
    res = await (deps.fetchImpl ?? fetch)(`${ELEVEN_BASE}/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': elevenlabs.apiKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      body: JSON.stringify({
        text: toSpeakable(b.text),
        model_id: elevenlabs.modelId,
        voice_settings: { stability: 0.6, similarity_boost: 0.75, style: 0, use_speaker_boost: true, speed: 0.95 },
      }),
      signal: AbortSignal.timeout(TTS_TIMEOUT_MS),
    });
  } catch (err) {
    const name = (err as { name?: string } | null)?.name;
    logEvent('tts', 'elevenlabs_failed', { reason: name === 'TimeoutError' ? 'timeout' : 'network' });
    return name === 'TimeoutError' || name === 'AbortError'
      ? errorResponse(504, 'timeout', 'Speech took too long. Please try again.')
      : errorResponse(503, 'upstream_unavailable', 'Speech is unavailable right now.');
  }

  const type = res.headers.get('content-type') ?? '';
  if (!res.ok || !type.startsWith('audio/')) {
    let code = '';
    if (type.includes('json')) {
      const detail = ((await res.json().catch(() => null)) as { detail?: { code?: unknown } } | null)?.detail;
      code = typeof detail?.code === 'string' ? detail.code.slice(0, 40) : '';
    }
    logEvent('tts', 'elevenlabs_failed', { status: res.status, code });
    if (res.status === 429) return errorResponse(429, 'rate_limited', 'Speech is busy right now. Please try again shortly.', { 'Retry-After': '20' });
    return errorResponse(503, 'upstream_unavailable', 'Speech is unavailable right now.');
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (bytes.byteLength === 0) return errorResponse(503, 'upstream_unavailable', 'Speech is unavailable right now.');
  cache.set(cacheKey, bytes);
  return binary(bytes, 'audio/mpeg');
}
