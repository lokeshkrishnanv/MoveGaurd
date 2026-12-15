/**
 * HMAC-SHA256 signatures over coach speech text. /api/coach signs the exact text it produced; /api/tts only speaks
 * text with a valid, unexpired signature, so the ElevenLabs key cannot be used to voice arbitrary text.
 * Format: "v1.<expiryUnixSeconds>.<base64url hmac>".
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const DOMAIN = 'moveguard-coach-speech-v1';
export const SPEECH_SIG_TTL_MS = 24 * 60 * 60 * 1000;

function mac(secret: string, expiry: number, text: string): Buffer {
  return createHmac('sha256', secret).update(`${DOMAIN}\n${expiry}\n${text}`, 'utf8').digest();
}

export function signSpeech(text: string, secret: string, nowMs: number = Date.now(), ttlMs: number = SPEECH_SIG_TTL_MS): string {
  const expiry = Math.floor((nowMs + ttlMs) / 1000);
  return `v1.${expiry}.${mac(secret, expiry, text).toString('base64url')}`;
}

export function verifySpeech(text: string, sig: string, secret: string, nowMs: number = Date.now()): boolean {
  if (typeof text !== 'string' || typeof sig !== 'string' || sig.length > 200) return false;
  const m = /^v1\.(\d{9,12})\.([A-Za-z0-9_-]{43})$/.exec(sig);
  if (!m) return false;
  const expiry = Number(m[1]);
  if (!Number.isSafeInteger(expiry) || expiry * 1000 < nowMs) return false;
  const expected = mac(secret, expiry, text);
  const given = Buffer.from(m[2], 'base64url');
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/**
 * COACH_SIGNING_SECRET when set (>= 16 chars). Otherwise a key derived from GEMINI_API_KEY, so the feature still
 * works when only the provider keys are configured; both functions derive the same key from the same env.
 */
export function resolveSigningSecret(env: Record<string, string | undefined>): string | null {
  const explicit = env.COACH_SIGNING_SECRET?.trim();
  if (explicit && explicit.length >= 16) return explicit;
  const gemini = env.GEMINI_API_KEY?.trim();
  if (gemini) return createHmac('sha256', gemini).update('moveguard/coach-speech-signing/v1').digest('hex');
  return null;
}
