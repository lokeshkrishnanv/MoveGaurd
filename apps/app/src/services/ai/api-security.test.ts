// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { resolveSigningSecret, signSpeech, verifySpeech, SPEECH_SIG_TTL_MS } from '../../../api/_lib/signing';
import { checkLimits, createRateLimiter } from '../../../api/_lib/rate-limit';
import { parseVoices, readConfig, DEFAULT_VOICES } from '../../../api/_lib/env';
import { buildStatus } from '../../../api/_lib/status';

const SECRET = 's'.repeat(32);

describe('speech signatures (HMAC-SHA256)', () => {
  it('verifies the exact signed text only', () => {
    const now = 1_800_000_000_000;
    const sig = signSpeech('Keep your knees aligned.', SECRET, now);
    expect(sig).toMatch(/^v2\.\d{10}\.[A-Za-z0-9_-]{43}$/);
    expect(verifySpeech('Keep your knees aligned.', sig, SECRET, now)).toBe(true);
    expect(verifySpeech('Keep your knees aligned!', sig, SECRET, now)).toBe(false);
    expect(verifySpeech('Keep your knees aligned.', sig, 'x'.repeat(32), now)).toBe(false);
    expect(verifySpeech('Keep your knees aligned.', `${sig.slice(0, -2)}AA`, SECRET, now)).toBe(false);
    expect(verifySpeech('Keep your knees aligned.', 'garbage', SECRET, now)).toBe(false);
  });

  it('expires signatures', () => {
    const now = 1_800_000_000_000;
    const sig = signSpeech('Hello.', SECRET, now);
    expect(verifySpeech('Hello.', sig, SECRET, now + SPEECH_SIG_TTL_MS - 5_000)).toBe(true);
    expect(verifySpeech('Hello.', sig, SECRET, now + SPEECH_SIG_TTL_MS + 5_000)).toBe(false);
  });

  it('uses COACH_SIGNING_SECRET, else derives a key from the Gemini key, else none', () => {
    expect(resolveSigningSecret({ COACH_SIGNING_SECRET: SECRET })).toBe(SECRET);
    const derived = resolveSigningSecret({ COACH_SIGNING_SECRET: 'short', GEMINI_API_KEY: 'g-key' });
    expect(derived).toMatch(/^[0-9a-f]{64}$/);
    expect(derived).not.toContain('g-key');
    expect(resolveSigningSecret({})).toBeNull();
  });
});

describe('sliding-window rate limiter', () => {
  it('allows the limit, then blocks with Retry-After until the window slides', () => {
    const rl = createRateLimiter({ limit: 3, windowMs: 60_000 });
    const t = 1_000_000;
    expect([rl.check('a', t), rl.check('a', t + 1), rl.check('a', t + 2)].every((d) => d.allowed)).toBe(true);
    const blocked = rl.check('a', t + 3);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBe(60);
    expect(rl.check('b', t + 3).allowed).toBe(true);
    expect(rl.check('a', t + 60_001).allowed).toBe(true);
  });

  it('bounds memory, and charges the shared cap only for requests the client limit admitted', () => {
    const rl = createRateLimiter({ limit: 1, windowMs: 1_000, maxKeys: 10 });
    for (let i = 0; i < 50; i += 1) rl.check(`ip${i}`, i);
    expect(rl.size()).toBeLessThanOrEqual(10);
    const perIp = createRateLimiter({ limit: 1, windowMs: 60_000 });
    const global = createRateLimiter({ limit: 2, windowMs: 60_000 });
    expect(checkLimits(perIp, global, 'x', 1).allowed).toBe(true);
    for (let i = 0; i < 20; i += 1) expect(checkLimits(perIp, global, 'x', 2 + i).allowed).toBe(false); // x is over its own limit
    expect(checkLimits(perIp, global, 'y', 30).allowed).toBe(true); // ... and did not use up the shared cap
    expect(checkLimits(perIp, global, 'z', 31).allowed).toBe(false); // the shared cap still applies
  });
});

describe('configuration and status', () => {
  it('parses the voice allow-list defensively', () => {
    expect(parseVoices(undefined)).toEqual(DEFAULT_VOICES);
    expect(parseVoices('not json')).toEqual(DEFAULT_VOICES);
    expect(parseVoices('[{"id":"EXAVITQu4vr4xnSDxMaL","label":"Sarah"},{"id":"../../etc","label":"x"}]')).toEqual([
      { id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah' },
    ]);
  });

  it('reports configured features without leaking secrets', () => {
    const env = {
      GEMINI_API_KEY: 'gemini-secret-value',
      GEMINI_MODEL: 'gemini-3.5-flash-lite',
      ELEVENLABS_API_KEY: 'eleven-secret-value',
      COACH_SIGNING_SECRET: SECRET,
      ADAPTION_API_KEY: 'adaption-secret-value',
    };
    const status = buildStatus(readConfig(env), true);
    const text = JSON.stringify(status);
    expect(status.gemini).toEqual({ available: true, model: 'gemini-3.5-flash-lite' });
    expect(status.elevenlabs.available).toBe(true);
    expect(status.elevenlabs.cuePack).toBe(true);
    expect(status.adaption.available).toBe(false); // needs ADAPTION_INFERENCE_URL too
    for (const secret of Object.values(env)) if (secret.includes('secret') || secret === SECRET) expect(text).not.toContain(secret);
  });

  it('reports Adaption only when its function is fully configured (URL + model id + inference key, https)', () => {
    const base = { ADAPTION_INFERENCE_KEY: 'k', ADAPTION_MODEL_ID: 'moveguard-squat', ADAPTION_INFERENCE_URL: 'https://inference.example/v1' };
    expect(readConfig(base).adaption).toEqual({ available: true, modelLabel: 'Experimental model trained with Adaption' });
    expect(readConfig({ ...base, ADAPTION_MODEL_ID: '' }).adaption.available).toBe(false);
    expect(readConfig({ ...base, ADAPTION_INFERENCE_URL: 'http://inference.example/v1' }).adaption.available).toBe(false);
    expect(readConfig({ ADAPTION_INFERENCE_KEY: 'k' }).adaption).toEqual({ available: false, modelLabel: null });
    // The Adaption platform key is not an inference token.
    const { ADAPTION_INFERENCE_KEY: _unused, ...withoutInferenceKey } = base;
    expect(readConfig({ ...withoutInferenceKey, ADAPTION_API_KEY: 'platform' }).adaption.available).toBe(false);
  });

  it('ignores unsafe model ids and reports nothing when unconfigured', () => {
    expect(readConfig({ GEMINI_API_KEY: 'k', GEMINI_MODEL: '../evil?x=1' }).gemini?.model).toBe('gemini-3.5-flash-lite');
    const off = buildStatus(readConfig({}), false);
    expect(off.gemini.available).toBe(false);
    expect(off.elevenlabs).toEqual({ available: false, voices: [], cuePack: false });
  });
});
