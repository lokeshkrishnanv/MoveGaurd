// @vitest-environment node
/**
 * Regression tests for serverless-api / tts-credit-drain (formerly tts-credit-drain.poc.test.ts).
 *
 * ElevenLabs spend is bounded as documented in docs/briefs/app-ai.md ("ElevenLabs credit budget"):
 *  - only the explanation summary is signed for speech, at most 300 characters after unit symbols are spelled out;
 *    answers to questions (declined or not) carry no speech signature;
 *  - the expanded text is what is capped and counted, because it is what ElevenLabs bills;
 *  - concurrent requests for the same audio share one upstream call;
 *  - 3 requests a minute and 20 a day per client, and ELEVENLABS_DAILY_CHAR_CAP characters a day per instance
 *    (default 2,000), answered with 429 before ElevenLabs is called;
 *  - a speech signature expires after one hour.
 * Every upstream (Gemini, ElevenLabs) is mocked. Nothing here touches the network.
 */
import { describe, expect, it, vi } from 'vitest';
import { readConfig, DEFAULT_ELEVENLABS_DAILY_CHAR_CAP } from '../../../api/_lib/env';
import { createRateLimiter } from '../../../api/_lib/rate-limit';
import { SPEECH_SIG_TTL_MS, signSpeech, verifySpeech } from '../../../api/_lib/signing';
import { DECLINE_MEDICAL, DECLINE_UNRELATED } from '../../../api/_lib/grounding';
import { SPEECH_MAX_CHARS, toSpeakable } from '../../../api/_lib/speech';
import { createAudioCache, createTtsBudget, handleTts as handleTtsWarm, TTS_RATE } from '../../../api/_lib/tts-handler';
import { geminiResponse, sampleAssessment } from './api-fixtures';

const SECRET = 'k'.repeat(40);
const ENV = {
  GEMINI_API_KEY: 'test-gemini-key',
  ELEVENLABS_API_KEY: 'test-eleven-key',
  COACH_SIGNING_SECRET: SECRET,
  ELEVENLABS_VOICES: '[{"id":"EXAVITQu4vr4xnSDxMaL","label":"Sarah"}]',
};
const config = readConfig(ENV);
const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);

function post(path: string, body: unknown, ip = '198.51.100.66'): Request {
  return new Request(`https://moveguard-app.vercel.app${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': ip },
    body: JSON.stringify(body),
  });
}

/** Fresh module copies = a cold serverless instance with the production default limiters, budgets and audio cache. */
async function coldInstance() {
  vi.resetModules();
  const coach = await import('../../../api/_lib/coach-handler');
  const tts = await import('../../../api/_lib/tts-handler');
  return { handleCoach: coach.handleCoach, handleTts: tts.handleTts };
}

/** Mocked ElevenLabs that records the exact text it is asked to speak (= the characters billed). */
function elevenLabs(delayMs = 0, status = 200) {
  const billed: string[] = [];
  const fetchImpl = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    billed.push((JSON.parse(String(init?.body)) as { text: string }).text);
    if (delayMs > 0) await new Promise((r) => setTimeout(r, delayMs));
    if (status !== 200) return new Response(JSON.stringify({ detail: { code: 'busy' } }), { status, headers: { 'content-type': 'application/json' } });
    return new Response(new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb]), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
  });
  return { fetchImpl, billed, chars: () => billed.reduce((n, t) => n + t.length, 0) };
}

/** Isolated, generous per-client limits so a test can focus on one budget. */
const isolated = () => ({
  limiters: { perIp: createRateLimiter({ limit: 1000, windowMs: 60_000 }), global: createRateLimiter({ limit: 1000, windowMs: 60_000 }) },
  budget: createTtsBudget(),
  cache: createAudioCache(),
});

/** A distinct signed summary sentence of exactly `length` characters (no unit symbols). */
function signedText(seed: number, length: number, at = T0): { text: string; sig: string } {
  const head = `Summary ${seed}: your movement shows steady control`;
  const text = `${head}${' and calm practice'.repeat(40)}`.slice(0, length - 1) + '.';
  return { text, sig: signSpeech(text, SECRET, at) };
}

const TAGS = ['knee_valgus', 'trunk_lean', 'asymmetry', 'limited_range', 'form_drift', 'inconsistent_movement'] as const;
const WORDS = ['amber', 'birch', 'cedar', 'delta', 'ember', 'fjord', 'grove', 'harbor', 'indigo', 'juniper', 'kestrel', 'linden'];

/** A grounded explanation with a long summary (no digits, no banned words, library exercise only). */
function longExplanation(seed: number) {
  const word = `${WORDS[seed % WORDS.length]} ${WORDS[Math.floor(seed / WORDS.length) % WORDS.length]}`;
  const base = `Session ${word} shows calm and steady control that keeps improving with gentle practice. `;
  const fill = (len: number): string => `${base.repeat(12).slice(0, len - 1).trimEnd()}.`;
  return {
    summary: fill(480),
    observations: TAGS.slice(0, 4).map((tagId) => ({ tagId, text: fill(112) })),
    nextSteps: ['Start with the Clamshell, then re-check your squat after some practice.'],
  };
}

describe('tts-credit-drain: ElevenLabs spend stays within the documented budget', () => {
  it('coalesces 8 concurrent requests for the same audio into one ElevenLabs call', async () => {
    const eleven = elevenLabs(50);
    const deps = { config, fetchImpl: eleven.fetchImpl, now: () => T0, ...isolated() };
    const { text, sig } = signedText(1, 120);
    const burst = await Promise.all(Array.from({ length: 8 }, () => handleTtsWarm(post('/api/tts', { text, sig }), deps)));
    expect(burst.map((r) => r.status)).toEqual(Array(8).fill(200));
    for (const r of burst) expect((await r.arrayBuffer()).byteLength).toBe(12);
    expect(eleven.fetchImpl).toHaveBeenCalledTimes(1);

    // Afterwards the same text is a cache hit, and a failed synthesis is shared by its waiters but not cached.
    expect((await handleTtsWarm(post('/api/tts', { text, sig }), deps)).status).toBe(200);
    expect(eleven.fetchImpl).toHaveBeenCalledTimes(1);
    const failing = elevenLabs(20, 500);
    const other = signedText(2, 120);
    const failed = await Promise.all(Array.from({ length: 4 }, () => handleTtsWarm(post('/api/tts', other), { ...deps, fetchImpl: failing.fetchImpl })));
    expect(failed.map((r) => r.status)).toEqual(Array(4).fill(503));
    expect(failing.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('answers 429 without calling ElevenLabs once ELEVENLABS_DAILY_CHAR_CAP characters were spent today', async () => {
    const capped = readConfig({ ...ENV, ELEVENLABS_DAILY_CHAR_CAP: '2000' });
    expect(capped.elevenlabs?.dailyCharCap).toBe(2000);
    const eleven = elevenLabs();
    const deps = { config: capped, fetchImpl: eleven.fetchImpl, now: () => T0, ...isolated() };
    const statuses: number[] = [];
    for (let i = 0; i < 8; i += 1) statuses.push((await handleTtsWarm(post('/api/tts', signedText(i, 290)), deps)).status);
    // 6 x 290 = 1,740 characters fit; the 7th (2,030) would go over the cap.
    expect(statuses).toEqual([200, 200, 200, 200, 200, 200, 429, 429]);
    expect(eleven.fetchImpl).toHaveBeenCalledTimes(6);
    expect(eleven.chars()).toBeLessThanOrEqual(2000);

    const refused = await handleTtsWarm(post('/api/tts', signedText(99, 290)), deps);
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBe(12 * 3600); // until 00:00 UTC
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('rate_limited');
    expect(eleven.fetchImpl).toHaveBeenCalledTimes(6);

    // A new UTC day has a new budget.
    const tomorrow = T0 + 12 * 3600_000 + 1;
    expect((await handleTtsWarm(post('/api/tts', signedText(7, 290, tomorrow)), { ...deps, now: () => tomorrow })).status).toBe(200);
  });

  it('reads the cap from the environment: default 2,000, 0 turns speech off, invalid values keep the default', async () => {
    expect(DEFAULT_ELEVENLABS_DAILY_CHAR_CAP).toBe(2000);
    expect(config.elevenlabs?.dailyCharCap).toBe(2000);
    expect(readConfig({ ...ENV, ELEVENLABS_DAILY_CHAR_CAP: ' 600 ' }).elevenlabs?.dailyCharCap).toBe(600);
    for (const bad of ['-5', '2,000', '1e4', 'lots']) expect(readConfig({ ...ENV, ELEVENLABS_DAILY_CHAR_CAP: bad }).elevenlabs?.dailyCharCap).toBe(2000);
    const off = readConfig({ ...ENV, ELEVENLABS_DAILY_CHAR_CAP: '0' });
    const eleven = elevenLabs();
    const res = await handleTtsWarm(post('/api/tts', signedText(1, 40)), { config: off, fetchImpl: eleven.fetchImpl, now: () => T0, ...isolated() });
    expect(res.status).toBe(429);
    expect(eleven.fetchImpl).not.toHaveBeenCalled();
  });

  it('gives the characters back when ElevenLabs answers with an error (nothing was billed)', async () => {
    const capped = readConfig({ ...ENV, ELEVENLABS_DAILY_CHAR_CAP: '600' });
    const deps = { config: capped, now: () => T0, ...isolated() };
    const down = elevenLabs(0, 503);
    expect((await handleTtsWarm(post('/api/tts', signedText(1, 290)), { ...deps, fetchImpl: down.fetchImpl })).status).toBe(503);
    const up = elevenLabs();
    expect((await handleTtsWarm(post('/api/tts', signedText(2, 290)), { ...deps, fetchImpl: up.fetchImpl })).status).toBe(200);
    expect((await handleTtsWarm(post('/api/tts', signedText(3, 290)), { ...deps, fetchImpl: up.fetchImpl })).status).toBe(200);
    expect((await handleTtsWarm(post('/api/tts', signedText(4, 290)), { ...deps, fetchImpl: up.fetchImpl })).status).toBe(429);
  });

  it('caps the expanded text: a signed text that unit expansion would push over 300 characters is refused', async () => {
    const eleven = elevenLabs();
    const deps = { config, fetchImpl: eleven.fetchImpl, now: () => T0, ...isolated() };
    const degrees = '1°'.repeat(100); // 200 signed characters, 900 once spoken
    expect(toSpeakable(degrees).length).toBe(900);
    expect((await handleTtsWarm(post('/api/tts', { text: degrees, sig: signSpeech(degrees, SECRET, T0) }), deps)).status).toBe(400);
    const long = signedText(1, SPEECH_MAX_CHARS + 1);
    expect((await handleTtsWarm(post('/api/tts', long), deps)).status).toBe(400);
    expect(eleven.fetchImpl).not.toHaveBeenCalled();
  });

  it('signs only the explanation summary for speech; answers, declined or not, carry no speech signature', async () => {
    const { handleCoach } = await coldInstance();
    // The free medical decline no longer yields a signature.
    const gemini = vi.fn();
    const decline = await handleCoach(post('/api/coach', { mode: 'ask', assessment: sampleAssessment(), question: 'pain', history: [] }), { config, fetchImpl: gemini });
    const declined = (await decline.json()) as { answer: string; declined: boolean; speechSig?: string };
    expect(declined).toMatchObject({ answer: DECLINE_MEDICAL, declined: true });
    expect(declined.speechSig).toBeUndefined();
    expect(gemini).not.toHaveBeenCalled();

    const answers = vi
      .fn()
      .mockResolvedValueOnce(geminiResponse({ declined: true, declineReason: 'unrelated', answer: 'x' }))
      .mockResolvedValueOnce(geminiResponse({ declined: false, declineReason: 'none', answer: 'Start with the Clamshell.' }));
    for (const expected of [DECLINE_UNRELATED, 'Start with the Clamshell.']) {
      const res = await handleCoach(post('/api/coach', { mode: 'ask', assessment: sampleAssessment(), question: 'Which exercise first?', history: [] }), {
        config,
        fetchImpl: answers,
      });
      const body = (await res.json()) as { answer: string; speechSig?: string };
      expect(body.answer).toBe(expected);
      expect(body.speechSig).toBeUndefined();
    }

    // Explain: the spoken text is whole sentences from the start of the summary, at most 300 characters.
    const explain = await handleCoach(
      post('/api/coach', { mode: 'explain', assessment: sampleAssessment({ tags: TAGS.slice(0, 4).map((id) => ({ id, severity: 0.5 })), metrics: [] }) }),
      { config, fetchImpl: vi.fn(async () => geminiResponse(longExplanation(3))) },
    );
    const body = (await explain.json()) as { summary: string; speechText: string; speechSig: string };
    expect(body.summary.length).toBeGreaterThan(SPEECH_MAX_CHARS);
    expect(body.summary.startsWith(body.speechText)).toBe(true);
    expect(body.speechText.endsWith('.')).toBe(true);
    expect(toSpeakable(body.speechText).length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);
    expect(verifySpeech(body.speechText, body.speechSig, SECRET)).toBe(true);
  });

  it('expires a speech signature after one hour', async () => {
    expect(SPEECH_SIG_TTL_MS).toBe(3_600_000);
    const eleven = elevenLabs();
    const { text, sig } = signedText(1, 80, T0);
    const at = (ms: number) => ({ config, fetchImpl: eleven.fetchImpl, now: () => T0 + ms, ...isolated() });
    expect((await handleTtsWarm(post('/api/tts', { text, sig }), at(59 * 60_000))).status).toBe(200);
    expect((await handleTtsWarm(post('/api/tts', { text, sig }), at(61 * 60_000))).status).toBe(403);
    expect(eleven.fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('limits each client to 3 requests a minute and 20 a day (production defaults)', async () => {
    expect(TTS_RATE).toMatchObject({ perIpPerMinute: 3, perIpPerDay: 20 });
    const { handleTts } = await coldInstance();
    const eleven = elevenLabs();
    const statuses: number[] = [];
    for (let minute = 0; minute < 8; minute += 1) {
      for (let i = 0; i < 4; i += 1) {
        const at = T0 + minute * 60_000 + i * 1_000;
        const { text, sig } = signedText(100 + statuses.length, 30, at);
        statuses.push((await handleTts(post('/api/tts', { text, sig }), { config, fetchImpl: eleven.fetchImpl, now: () => at })).status);
      }
    }
    expect(statuses.filter((s) => s === 200)).toHaveLength(20);
    expect(statuses.slice(0, 4)).toEqual([200, 200, 200, 429]); // per minute
    expect(statuses.slice(28)).toEqual([429, 429, 429, 429]); // per day, although a new minute started
    expect(eleven.fetchImpl).toHaveBeenCalledTimes(20);
    // Another client is unaffected.
    const fresh = signedText(999, 30, T0 + 8 * 60_000);
    expect((await handleTts(post('/api/tts', fresh, '203.0.113.9'), { config, fetchImpl: eleven.fetchImpl, now: () => T0 + 8 * 60_000 })).status).toBe(200);
  });

  it('bounds the old drain scenario: one client, three minutes, production defaults, at most 2,000 characters', async () => {
    const { handleCoach, handleTts } = await coldInstance();
    const assessment = sampleAssessment({ tags: TAGS.map((id) => ({ id, severity: 0.5 })), metrics: [] });
    let seed = 0;
    const gemini = vi.fn(async () => geminiResponse(longExplanation(seed++)));
    const eleven = elevenLabs();
    const ttsStatuses: number[] = [];
    for (let minute = 0; minute < 3; minute += 1) {
      for (let i = 0; i < 8; i += 1) {
        const now = () => T0 + minute * 60_000 + i * 1_000;
        const c = await handleCoach(post('/api/coach', { mode: 'explain', assessment }), { config, fetchImpl: gemini, now });
        expect(c.status).toBe(200);
        const { speechText, speechSig } = (await c.json()) as { speechText: string; speechSig: string };
        expect(toSpeakable(speechText).length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);
        ttsStatuses.push((await handleTts(post('/api/tts', { text: speechText, sig: speechSig }), { config, fetchImpl: eleven.fetchImpl, now })).status);
      }
    }
    expect(ttsStatuses.filter((s) => s === 200).length).toBeLessThanOrEqual(9); // 3 a minute
    expect(eleven.chars()).toBeLessThanOrEqual(2000);
    for (const text of eleven.billed) expect(text.length).toBeLessThanOrEqual(SPEECH_MAX_CHARS);
  });
});
