/**
 * Server signatures (HMAC-SHA256) over coach text.
 *  - Speech: /api/coach signs the exact text /api/tts may speak (the explanation summary); /api/tts only speaks text
 *    with a valid, unexpired signature, so the ElevenLabs key cannot be used to voice arbitrary text.
 *    Format "v2.<expiryUnixSeconds>.<base64url hmac>", valid for one hour.
 *  - Coach turns: /api/coach signs each answer together with the question it answers. In later requests a "coach" turn
 *    of the history is passed to Gemini only when its signature matches, so clients cannot put words in the coach's
 *    mouth. Format "c1.<expiryUnixSeconds>.<base64url hmac>", valid for a day.
 *
 * Keys: the configured secret is stretched once per instance with scrypt (memory-hard, so guessing a weak secret
 * offline from collected signatures is slow), then one key per purpose is derived with HKDF, so the two kinds of
 * signature can never be swapped. A signature whose expiry lies further ahead than its lifetime allows is refused.
 */
import { createHmac, hkdfSync, scryptSync, timingSafeEqual } from 'node:crypto';
import { logEvent } from './http.js';

/** A speech signature is a bearer token for ElevenLabs credits, so it is short-lived. */
export const SPEECH_SIG_TTL_MS = 60 * 60 * 1000;
export const COACH_TURN_SIG_TTL_MS = 24 * 60 * 60 * 1000;
/** Tolerated clock difference between the instance that signed and the one that verifies. */
export const CLOCK_SKEW_MS = 5 * 60 * 1000;
/** COACH_SIGNING_SECRET: shorter values still work (never rejected), but 32+ random characters are recommended. */
export const RECOMMENDED_SECRET_CHARS = 32;
const MIN_SECRET_CHARS = 16;

const SPEECH_DOMAIN = 'moveguard-coach-speech-v2';
const TURN_DOMAIN = 'moveguard-coach-turn-v1';
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 } as const;

interface SigningKeys {
  speech: Buffer;
  turn: Buffer;
}
const keyCache = new Map<string, SigningKeys>();

/** Purpose keys for `secret`, derived once per instance (scrypt takes tens of milliseconds by design). */
export function signingKeys(secret: string): SigningKeys {
  let keys = keyCache.get(secret);
  if (!keys) {
    const master = scryptSync(secret.normalize('NFC'), 'moveguard/coach-signing/v2', 32, SCRYPT);
    const derive = (info: string): Buffer => Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), info, 32));
    keys = { speech: derive('moveguard speech signature v2'), turn: derive('moveguard coach turn signature v1') };
    if (keyCache.size >= 4) keyCache.clear();
    keyCache.set(secret, keys);
  }
  return keys;
}

function sign(prefix: string, key: Buffer, domain: string, ttlMs: number, nowMs: number, message: string): string {
  const expiry = Math.floor((nowMs + ttlMs) / 1000);
  const mac = createHmac('sha256', key).update(`${domain}\n${expiry}\n${message}`, 'utf8').digest('base64url');
  return `${prefix}.${expiry}.${mac}`;
}

function verify(prefix: string, key: Buffer, domain: string, ttlMs: number, nowMs: number, message: string, sig: unknown): boolean {
  if (typeof sig !== 'string' || sig.length > 200) return false;
  const m = /^([a-z0-9]{2})\.(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(sig);
  if (!m || m[1] !== prefix) return false;
  const expiryMs = Number(m[2]) * 1000;
  // Expired, or valid for longer than this server ever signs: refused.
  if (expiryMs < nowMs || expiryMs > nowMs + ttlMs + CLOCK_SKEW_MS) return false;
  const expected = createHmac('sha256', key).update(`${domain}\n${m[2]}\n${message}`, 'utf8').digest();
  const given = Buffer.from(m[3], 'base64url');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export function signSpeech(text: string, secret: string, nowMs: number = Date.now()): string {
  return sign('v2', signingKeys(secret).speech, SPEECH_DOMAIN, SPEECH_SIG_TTL_MS, nowMs, text);
}

export function verifySpeech(text: string, sig: string, secret: string, nowMs: number = Date.now()): boolean {
  if (typeof text !== 'string') return false;
  return verify('v2', signingKeys(secret).speech, SPEECH_DOMAIN, SPEECH_SIG_TTL_MS, nowMs, text, sig);
}

/** Signs a coach answer together with the exact (cleaned) question it answers. */
export function signCoachTurn(question: string, answer: string, secret: string, nowMs: number = Date.now()): string {
  return sign('c1', signingKeys(secret).turn, TURN_DOMAIN, COACH_TURN_SIG_TTL_MS, nowMs, JSON.stringify([question, answer]));
}

export function verifyCoachTurn(question: string, answer: string, sig: unknown, secret: string, nowMs: number = Date.now()): boolean {
  if (typeof question !== 'string' || typeof answer !== 'string') return false;
  return verify('c1', signingKeys(secret).turn, TURN_DOMAIN, COACH_TURN_SIG_TTL_MS, nowMs, JSON.stringify([question, answer]), sig);
}

let warnedShortSecret = false;

/**
 * COACH_SIGNING_SECRET when set (>= 16 chars; 32 or more random characters are recommended, for example from
 * `openssl rand -base64 32`). Otherwise a key derived from GEMINI_API_KEY, so the feature still works when only the
 * provider keys are configured; both functions derive the same key from the same env.
 */
export function resolveSigningSecret(env: Record<string, string | undefined>): string | null {
  const explicit = env.COACH_SIGNING_SECRET?.trim();
  if (explicit && explicit.length >= MIN_SECRET_CHARS) {
    if (explicit.length < RECOMMENDED_SECRET_CHARS && !warnedShortSecret) {
      warnedShortSecret = true;
      logEvent('signing', 'short_secret', { recommendedChars: RECOMMENDED_SECRET_CHARS });
    }
    return explicit;
  }
  const gemini = env.GEMINI_API_KEY?.trim();
  if (gemini) return createHmac('sha256', gemini).update('moveguard/coach-speech-signing/v1').digest('hex');
  return null;
}
