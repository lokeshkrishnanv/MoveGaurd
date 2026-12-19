// @vitest-environment node
/**
 * Regression tests for serverless-api / speech-sig-expiry-and-secret-strength (formerly speech-sig-expiry.poc.test.ts).
 *
 * - A signature whose expiry lies further ahead than its lifetime plus a small clock skew is refused, even with a
 *   correct MAC, so a leaked key cannot mint long-lived signatures.
 * - Keys are derived properly: the configured secret is stretched once per instance with scrypt (memory-hard), then
 *   one key per purpose is derived with HKDF. Testing a guessed secret offline against a collected signature costs a
 *   full scrypt run per guess instead of one HMAC, and speech and coach-turn signatures cannot be swapped.
 * - Production keeps working: any COACH_SIGNING_SECRET of 16 or more characters is still accepted (its length is not
 *   known here); 32 or more random characters are recommended and a shorter one logs a one-time note.
 */
import { createHmac, hkdfSync, scryptSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import {
  CLOCK_SKEW_MS,
  RECOMMENDED_SECRET_CHARS,
  SPEECH_SIG_TTL_MS,
  resolveSigningSecret,
  signCoachTurn,
  signSpeech,
  signingKeys,
  verifyCoachTurn,
  verifySpeech,
} from '../../../api/_lib/signing';

const SECRET = 's'.repeat(32);
const NOW = Date.UTC(2026, 11, 18, 12, 0, 0);
const TEXT = 'Your squat screening found two patterns to work on.';

/** A v2 speech signature with a correct MAC for any expiry (what a holder of the derived key could build). */
const speechSigFor = (expiry: number, text = TEXT, key: Buffer = signingKeys(SECRET).speech): string =>
  `v2.${expiry}.${createHmac('sha256', key).update(`moveguard-coach-speech-v2\n${expiry}\n${text}`, 'utf8').digest('base64url')}`;

describe('speech-sig-expiry-and-secret-strength', () => {
  it('refuses a correctly MACed signature whose expiry lies beyond the lifetime plus clock skew', () => {
    const nowSec = Math.floor(NOW / 1000);
    expect(verifySpeech(TEXT, speechSigFor(nowSec + 3_600), SECRET, NOW)).toBe(true);
    expect(verifySpeech(TEXT, speechSigFor(nowSec + 3_600 + 4 * 60), SECRET, NOW)).toBe(true); // within the skew
    expect(verifySpeech(TEXT, speechSigFor(nowSec + 3_600 + 6 * 60), SECRET, NOW)).toBe(false);
    expect(verifySpeech(TEXT, speechSigFor(nowSec + 30 * 86_400), SECRET, NOW)).toBe(false);
    expect(verifySpeech(TEXT, speechSigFor(999_999_999_999), SECRET, NOW)).toBe(false);
    expect(verifySpeech(TEXT, speechSigFor(nowSec - 1), SECRET, NOW)).toBe(false); // expired
  });

  it('accepts signatures from an instance whose clock runs a few minutes ahead, not more', () => {
    expect(SPEECH_SIG_TTL_MS + CLOCK_SKEW_MS).toBe(65 * 60_000);
    expect(verifySpeech(TEXT, signSpeech(TEXT, SECRET, NOW + 4 * 60_000), SECRET, NOW)).toBe(true);
    expect(verifySpeech(TEXT, signSpeech(TEXT, SECRET, NOW + 10 * 60_000), SECRET, NOW)).toBe(false);
  });

  it('refuses old v1 signatures and MACs made with the raw secret', () => {
    const expiry = Math.floor(NOW / 1000) + 3_000;
    const rawV1 = createHmac('sha256', SECRET).update(`moveguard-coach-speech-v1\n${expiry}\n${TEXT}`, 'utf8').digest('base64url');
    expect(verifySpeech(TEXT, `v1.${expiry}.${rawV1}`, SECRET, NOW)).toBe(false);
    expect(verifySpeech(TEXT, speechSigFor(expiry, TEXT, Buffer.from(SECRET)), SECRET, NOW)).toBe(false);
  });

  it('stretches the secret with scrypt and derives one key per purpose with HKDF', () => {
    const master = scryptSync(SECRET, 'moveguard/coach-signing/v2', 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
    const derive = (info: string) => Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), info, 32));
    const keys = signingKeys(SECRET);
    expect(keys.speech.equals(derive('moveguard speech signature v2'))).toBe(true);
    expect(keys.turn.equals(derive('moveguard coach turn signature v1'))).toBe(true);
    expect(keys.speech.equals(keys.turn)).toBe(false);
    expect(signingKeys(SECRET)).toBe(keys); // derived once per instance

    // The two kinds of signature cannot be swapped.
    const turn = signCoachTurn('Why?', TEXT, SECRET, NOW);
    expect(verifyCoachTurn('Why?', TEXT, turn, SECRET, NOW)).toBe(true);
    expect(verifySpeech(TEXT, turn, SECRET, NOW)).toBe(false);
    expect(verifyCoachTurn('Why?', TEXT, signSpeech(TEXT, SECRET, NOW), SECRET, NOW)).toBe(false);
  });

  it('keeps accepting any 16+ character COACH_SIGNING_SECRET and recommends 32+ once, without logging it', () => {
    vi.resetModules();
    return import('../../../api/_lib/signing').then((fresh) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const weak = 'moveguard-secret'; // 16 characters, human-chosen
      expect(fresh.resolveSigningSecret({ COACH_SIGNING_SECRET: weak, GEMINI_API_KEY: 'g' })).toBe(weak);
      expect(fresh.resolveSigningSecret({ COACH_SIGNING_SECRET: weak })).toBe(weak);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0])).toContain('short_secret');
      expect(String(warn.mock.calls[0])).not.toContain(weak);
      // A signature made with it still works end to end.
      expect(fresh.verifySpeech(TEXT, fresh.signSpeech(TEXT, weak, NOW), weak, NOW)).toBe(true);
      const strong = 'Q'.repeat(RECOMMENDED_SECRET_CHARS);
      expect(fresh.resolveSigningSecret({ COACH_SIGNING_SECRET: strong })).toBe(strong);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });
  });

  it('still falls back to a key derived from the Gemini key when no usable secret is set', () => {
    const derived = resolveSigningSecret({ COACH_SIGNING_SECRET: 'too-short', GEMINI_API_KEY: 'g-key' });
    expect(derived).toMatch(/^[0-9a-f]{64}$/);
    expect(resolveSigningSecret({})).toBeNull();
  });
});
