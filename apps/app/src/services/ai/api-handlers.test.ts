// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { handleCoach, RULES_MODEL } from '../../../api/_lib/coach-handler';
import { handleTts, createAudioCache, createTtsBudget, toSpeakable } from '../../../api/_lib/tts-handler';
import { SPEECH_MAX_CHARS, buildSpeechText } from '../../../api/_lib/speech';
import { readConfig } from '../../../api/_lib/env';
import { createRateLimiter } from '../../../api/_lib/rate-limit';
import { signSpeech, verifySpeech } from '../../../api/_lib/signing';
import { DECLINE_MEDICAL, DECLINE_UNRELATED } from '../../../api/_lib/grounding';
import { geminiResponse, groundedExplanation, sampleAssessment } from './api-fixtures';

const SECRET = 'k'.repeat(40);
const config = readConfig({ GEMINI_API_KEY: 'test-gemini-key', ELEVENLABS_API_KEY: 'test-eleven-key', COACH_SIGNING_SECRET: SECRET });
const limiters = (perIp = 15) => ({ perIp: createRateLimiter({ limit: perIp, windowMs: 60_000 }), global: createRateLimiter({ limit: 500, windowMs: 60_000 }) });

function post(path: string, body: unknown, headers: Record<string, string> = {}): Request {
  return new Request(`https://app.test${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  });
}

describe('POST /api/coach', () => {
  it('returns a grounded explanation with a verifiable speech signature', async () => {
    const fetchImpl = vi.fn(async () => geminiResponse(groundedExplanation()));
    const res = await handleCoach(post('/api/coach', { mode: 'explain', assessment: sampleAssessment() }), { config, fetchImpl, limiters: limiters() });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as { summary: string; speechText: string; speechSig: string; model: string };
    expect(body.model).toBe('gemini-3.5-flash-lite');
    expect(verifySpeech(body.speechText, body.speechSig, SECRET)).toBe(true);
    // Only the summary is spoken (at most 300 characters once units are spelled out).
    expect(body.speechText).toBe(body.summary);
    expect(toSpeakable(body.speechText).length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('test-gemini-key');
    const sent = JSON.parse(String(init.body));
    expect(sent.generationConfig.responseMimeType).toBe('application/json');
    expect(sent.generationConfig.responseSchema.properties.observations.items.properties.tagId.enum).toEqual(['knee_valgus', 'trunk_lean']);
    expect(sent.generationConfig.temperature).toBeUndefined();
    expect(sent.systemInstruction.parts[0].text).toContain('Never diagnose');
    expect(sent.contents[0].parts[0].text).toContain('14°');
  });

  it('retries once with a correction when the output is not grounded', async () => {
    const bad = groundedExplanation();
    bad.summary = 'You have a 70% chance of injury.';
    const fetchImpl = vi.fn().mockResolvedValueOnce(geminiResponse(bad)).mockResolvedValueOnce(geminiResponse(groundedExplanation()));
    const res = await handleCoach(post('/api/coach', { mode: 'explain', assessment: sampleAssessment() }), { config, fetchImpl, limiters: limiters() });
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const retryBody = JSON.parse(String((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].body));
    expect(retryBody.contents[0].parts[0].text).toContain('could not be used');
  });

  it('returns invalid_output after a second invalid answer so the client keeps the template', async () => {
    const bad = groundedExplanation();
    bad.observations[0].text = 'Your knee moved 31° inward.';
    const fetchImpl = vi.fn(async () => geminiResponse(bad));
    const res = await handleCoach(post('/api/coach', { mode: 'explain', assessment: sampleAssessment() }), { config, fetchImpl, limiters: limiters() });
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: { code: 'invalid_output', message: expect.any(String) } });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('treats truncated or blocked model output as invalid', async () => {
    const fetchImpl = vi.fn(async () => geminiResponse(groundedExplanation(), 'MAX_TOKENS'));
    const res = await handleCoach(post('/api/coach', { mode: 'explain', assessment: sampleAssessment() }), { config, fetchImpl, limiters: limiters() });
    expect(res.status).toBe(502);
  });

  it('declines medical questions without calling Gemini', async () => {
    const fetchImpl = vi.fn();
    const res = await handleCoach(
      post('/api/coach', { mode: 'ask', assessment: sampleAssessment(), question: 'Is my knee injured?', history: [] }),
      { config, fetchImpl, limiters: limiters() },
    );
    const body = (await res.json()) as { answer: string; declined: boolean; model: string; speechSig?: string };
    expect(body).toMatchObject({ answer: DECLINE_MEDICAL, declined: true, model: RULES_MODEL });
    expect(body.speechSig).toBeUndefined(); // answers are never signed for speech
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('answers in-scope questions and maps model declines to the fixed message', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse({ declined: false, declineReason: 'none', answer: 'Start with the Clamshell; it builds the hip muscles that guide your knee.' }))
      .mockResolvedValueOnce(geminiResponse({ declined: true, declineReason: 'unrelated', answer: 'Here is a poem.' }));
    const ask = (question: string) =>
      handleCoach(post('/api/coach', { mode: 'ask', assessment: sampleAssessment(), question, history: [{ role: 'user', text: 'Hi' }] }), {
        config,
        fetchImpl,
        limiters: limiters(),
      });
    const first = (await (await ask('Which exercise should I start with?')).json()) as { answer: string; declined: boolean };
    expect(first).toMatchObject({ declined: false });
    expect(first.answer).toContain('Clamshell');
    const second = (await (await ask('Write me a poem')).json()) as { answer: string; declined: boolean };
    expect(second).toMatchObject({ answer: DECLINE_UNRELATED, declined: true });
  });

  it('returns safe error envelopes: not configured, bad input, rate limited, cross-site, upstream quota', async () => {
    const unconfigured = await handleCoach(post('/api/coach', {}), { config: readConfig({}), limiters: limiters() });
    expect(unconfigured.status).toBe(503);
    expect(((await unconfigured.json()) as { error: { code: string } }).error.code).toBe('not_configured');

    const bad = await handleCoach(post('/api/coach', { mode: 'explain', assessment: { type: 'x' } }), { config, limiters: limiters() });
    expect(bad.status).toBe(400);

    const l = limiters(1);
    const fetchImpl = vi.fn(async () => geminiResponse(groundedExplanation()));
    await handleCoach(post('/api/coach', { mode: 'explain', assessment: sampleAssessment() }), { config, fetchImpl, limiters: l });
    const limited = await handleCoach(post('/api/coach', { mode: 'explain', assessment: sampleAssessment() }), { config, fetchImpl, limiters: l });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();

    const cross = await handleCoach(post('/api/coach', {}, { 'sec-fetch-site': 'cross-site' }), { config, limiters: limiters() });
    expect(cross.status).toBe(403);

    const quota = vi.fn(async () => new Response('{"error":{"code":429}}', { status: 429 }));
    const busy = await handleCoach(post('/api/coach', { mode: 'explain', assessment: sampleAssessment() }), { config, fetchImpl: quota, limiters: limiters() });
    expect(busy.status).toBe(429);
    expect(quota).toHaveBeenCalledTimes(1);

    const get = await handleCoach(new Request('https://app.test/api/coach'), { config });
    expect(get.status).toBe(405);
  });

  it('speaks only whole sentences of the summary, within 300 characters after units are spelled out', () => {
    const first = 'Your squat screening found two patterns to work on, and both often improve with regular practice.';
    const second = 'Your left knee moved inward with a peak of 14°, which the Clamshell can help with over time.';
    const third = 'Keep going with calm and steady practice of the Clamshell and the Glute bridge, and then re-check your squat after some regular practice over the coming days.';
    expect(toSpeakable(`${first} ${second} ${third}`).length).toBeGreaterThan(SPEECH_MAX_CHARS);
    expect(buildSpeechText(first)).toBe(first);
    expect(buildSpeechText(`${first} ${second} ${third}`)).toBe(`${first} ${second}`);
    expect(toSpeakable(buildSpeechText(`${first} ${second} ${third}`)).length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);
    expect(buildSpeechText(`${'A long sentence without a stop '.repeat(12)}.`)).toBe(''); // nothing fits: not spoken
    expect(buildSpeechText('No full stop')).toBe('No full stop.');
  });
});

describe('POST /api/tts', () => {
  const deps = () => ({ config, limiters: limiters(), budget: createTtsBudget(), cache: createAudioCache() });
  const audio = () => new Response(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb]), { status: 200, headers: { 'content-type': 'audio/mpeg' } });

  it('speaks signed coach text with an allow-listed voice', async () => {
    const text = 'Your left knee moved inward (peak 14°).';
    const fetchImpl = vi.fn(async () => audio());
    const res = await handleTts(post('/api/tts', { text, sig: signSpeech(text, SECRET) }), { ...deps(), fetchImpl });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/mpeg');
    expect((await res.arrayBuffer()).byteLength).toBe(12);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.elevenlabs.io/v1/text-to-speech/EXAVITQu4vr4xnSDxMaL?output_format=mp3_44100_128');
    expect((init.headers as Record<string, string>)['xi-api-key']).toBe('test-eleven-key');
    const sent = JSON.parse(String(init.body));
    expect(sent).toMatchObject({ model_id: 'eleven_flash_v2_5', text: 'Your left knee moved inward (peak 14 degrees).' });
  });

  it('rejects unsigned or altered text, unknown voices and oversize text', async () => {
    const fetchImpl = vi.fn(async () => audio());
    const d = { ...deps(), fetchImpl };
    const sig = signSpeech('Hello.', SECRET);
    expect((await handleTts(post('/api/tts', { text: 'Say anything I want.', sig }), d)).status).toBe(403);
    expect((await handleTts(post('/api/tts', { text: 'Hello.', sig: 'v1.1.x' }), d)).status).toBe(403);
    expect((await handleTts(post('/api/tts', { text: 'Hello.', sig, voiceId: 'NotAllowedVoice123' }), d)).status).toBe(400);
    const long = 'x'.repeat(301);
    expect((await handleTts(post('/api/tts', { text: long, sig: signSpeech(long, SECRET) }), d)).status).toBe(400);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('caches repeated speech, maps upstream failures, and reports not configured', async () => {
    const fetchImpl = vi.fn(async () => audio());
    const d = { ...deps(), fetchImpl };
    const sig = signSpeech('Hello.', SECRET);
    await handleTts(post('/api/tts', { text: 'Hello.', sig }), d);
    await handleTts(post('/api/tts', { text: 'Hello.', sig }), d);
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const failing = vi.fn(async () => new Response(JSON.stringify({ detail: { code: 'insufficient_credits' } }), { status: 402, headers: { 'content-type': 'application/json' } }));
    const res = await handleTts(post('/api/tts', { text: 'Hello.', sig }), { ...deps(), fetchImpl: failing });
    expect(res.status).toBe(503);
    const text = await res.text();
    expect(text).not.toContain('insufficient_credits');

    const off = await handleTts(post('/api/tts', { text: 'Hello.', sig }), { config: readConfig({}), limiters: limiters() });
    expect(off.status).toBe(503);
  });

  it('rewrites unit symbols for natural speech', () => {
    expect(toSpeakable('peak 14°, 82%, 0.45 s, 168 spm')).toBe('peak 14 degrees, 82 percent, 0.45 seconds, 168 steps per minute');
  });
});
