// @vitest-environment node
/**
 * Regression tests for serverless-api / global-limit-lockout (formerly global-limit-lockout.poc.test.ts).
 *
 * The shared per-instance window is charged only for requests that passed the client's own limit and validation and
 * are about to call the provider. Junk or over-limit traffic from one client therefore never locks other visitors out
 * of /api/coach, /api/tts or /api/quality-model. Production default limiters are used (fresh module = cold instance);
 * every upstream is mocked.
 */
import { describe, expect, it, vi } from 'vitest';
import { readConfig } from '../../../api/_lib/env';
import { createRateLimiter } from '../../../api/_lib/rate-limit';
import { signSpeech } from '../../../api/_lib/signing';
import { geminiResponse, groundedExplanation, sampleAssessment } from './api-fixtures';

const SECRET = 'k'.repeat(40);
const config = readConfig({ GEMINI_API_KEY: 'test-gemini-key', ELEVENLABS_API_KEY: 'test-eleven-key', COACH_SIGNING_SECRET: SECRET });
const ADAPTION_ENV = { ADAPTION_INFERENCE_URL: 'https://inference.example/v1', ADAPTION_MODEL_ID: 'moveguard-squat', ADAPTION_INFERENCE_KEY: 'k' };
const ATTACKER = '198.51.100.66';
const VICTIM = '203.0.113.7';
const T0 = Date.UTC(2026, 11, 18, 12, 0, 0);

function post(path: string, body: string, ip: string): Request {
  return new Request(`https://moveguard-app.vercel.app${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': ip }, body });
}

async function coldInstance() {
  vi.resetModules();
  return {
    coach: await import('../../../api/_lib/coach-handler'),
    tts: await import('../../../api/_lib/tts-handler'),
    quality: await import('../../../api/quality-model'),
  };
}

const tally = (statuses: number[]): Record<number, number> => statuses.reduce<Record<number, number>>((m, s) => ({ ...m, [s]: (m[s] ?? 0) + 1 }), {});
const VALID_EXPLAIN = JSON.stringify({ mode: 'explain', assessment: sampleAssessment() });

describe('global-limit-lockout: one client cannot use up the shared per-instance window', () => {
  it('/api/coach: 150 junk POSTs from one IP leave other visitors unaffected', async () => {
    const { coach } = await coldInstance();
    const gemini = vi.fn(async () => geminiResponse(groundedExplanation()));
    const statuses: number[] = [];
    for (let i = 0; i < coach.COACH_RATE.globalPerMinute; i += 1) {
      statuses.push((await coach.handleCoach(post('/api/coach', '{}', ATTACKER), { config, fetchImpl: gemini, now: () => T0 + i })).status);
    }
    expect(tally(statuses)).toEqual({ 400: 15, 429: 135 });
    expect(gemini).not.toHaveBeenCalled();

    const victim = await coach.handleCoach(post('/api/coach', VALID_EXPLAIN, VICTIM), { config, fetchImpl: gemini, now: () => T0 + 1_000 });
    expect(victim.status).toBe(200);
    expect(gemini).toHaveBeenCalledTimes(1);
  });

  it('/api/coach: valid requests over the client limit, and declined medical questions, do not use the shared window', async () => {
    const { coach } = await coldInstance();
    const gemini = vi.fn(async () => geminiResponse(groundedExplanation()));
    const deps = (at: number) => ({ config, fetchImpl: gemini, now: () => T0 + at });
    // 15 per minute are admitted for the attacker; the next 135 are refused by its own limit only.
    for (let i = 0; i < 150; i += 1) await coach.handleCoach(post('/api/coach', VALID_EXPLAIN, ATTACKER), deps(i));
    expect(gemini).toHaveBeenCalledTimes(15);
    // Medical questions are answered by the safety rules without Gemini, from many addresses.
    const medical = JSON.stringify({ mode: 'ask', assessment: sampleAssessment(), question: 'My knee hurts, is it injured?', history: [] });
    for (let i = 0; i < 140; i += 1) expect((await coach.handleCoach(post('/api/coach', medical, `198.18.0.${i}`), deps(200 + i))).status).toBe(200);
    expect(gemini).toHaveBeenCalledTimes(15);
    // 135 slots of the shared 150 are still free for other visitors.
    const visitors: number[] = [];
    for (let i = 0; i < 135; i += 1) visitors.push((await coach.handleCoach(post('/api/coach', VALID_EXPLAIN, `203.0.113.${i}`), deps(500 + i))).status);
    expect(tally(visitors)).toEqual({ 200: 135 });
    // The shared window still caps calls to Gemini per instance.
    expect((await coach.handleCoach(post('/api/coach', VALID_EXPLAIN, '192.0.2.1'), deps(900))).status).toBe(429);
    expect(gemini).toHaveBeenCalledTimes(150);
  });

  it('/api/coach: a sustained junk loop from one IP (20 requests a second) refuses no other visitor', async () => {
    const { coach } = await coldInstance();
    const gemini = vi.fn(async () => geminiResponse(groundedExplanation()));
    const events: { t: number; victim: boolean }[] = [];
    for (let k = 0; k < 20 * 120; k += 1) events.push({ t: T0 + k * 50, victim: false }); // 2 minutes
    for (let j = 0; j < 40; j += 1) events.push({ t: T0 + 30_000 + j * 2_000 + 7, victim: true });
    events.sort((a, b) => a.t - b.t);
    const victimStatuses: number[] = [];
    for (const e of events) {
      const at = e.t;
      if (e.victim) victimStatuses.push((await coach.handleCoach(post('/api/coach', VALID_EXPLAIN, `203.0.113.${victimStatuses.length + 1}`), { config, fetchImpl: gemini, now: () => at })).status);
      else await coach.handleCoach(post('/api/coach', '{}', ATTACKER), { config, fetchImpl: gemini, now: () => at });
    }
    expect(tally(victimStatuses)).toEqual({ 200: 40 });
  });

  it('/api/tts: 60 junk POSTs from one IP leave a visitor holding a valid signature unaffected', async () => {
    const { tts } = await coldInstance();
    const eleven = vi.fn(async () => new Response(new Uint8Array([0x49, 0x44, 0x33]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }));
    const statuses: number[] = [];
    for (let i = 0; i < tts.TTS_RATE.globalPerMinute; i += 1) {
      statuses.push((await tts.handleTts(post('/api/tts', '{"text":"x","sig":"y"}', ATTACKER), { config, fetchImpl: eleven, now: () => T0 + i })).status);
    }
    expect(tally(statuses)).toEqual({ 403: 3, 429: 57 });

    const text = 'Your squat screening found two patterns to work on.';
    const victim = await tts.handleTts(post('/api/tts', JSON.stringify({ text, sig: signSpeech(text, SECRET, T0) }), VICTIM), { config, fetchImpl: eleven, now: () => T0 + 100 });
    expect(victim.status).toBe(200);
    expect(eleven).toHaveBeenCalledTimes(1);
  });

  it('/api/tts: cached audio does not use the shared window', async () => {
    const { tts } = await coldInstance();
    const eleven = vi.fn(async () => new Response(new Uint8Array([0x49, 0x44, 0x33]), { status: 200, headers: { 'content-type': 'audio/mpeg' } }));
    const limiters = { perIp: createRateLimiter({ limit: 100, windowMs: 60_000 }), global: createRateLimiter({ limit: 1, windowMs: 60_000 }) };
    const text = 'Your squat screening found two patterns to work on.';
    const body = JSON.stringify({ text, sig: signSpeech(text, SECRET, T0) });
    const statuses: number[] = [];
    for (let i = 0; i < 5; i += 1) statuses.push((await tts.handleTts(post('/api/tts', body, `203.0.113.${i}`), { config, fetchImpl: eleven, limiters, now: () => T0 + i })).status);
    expect(statuses).toEqual([200, 200, 200, 200, 200]);
    expect(eleven).toHaveBeenCalledTimes(1);
  });

  it('/api/quality-model (not configured in production): 300 junk POSTs from one IP leave other visitors unaffected', async () => {
    const { quality } = await coldInstance();
    const upstream = vi.fn(async () => new Response(JSON.stringify({ choices: [{ message: { content: '{"exercise":"m01 deep squat","form":"correct"}' } }] }), { status: 200 }));
    const statuses: number[] = [];
    for (let i = 0; i < 300; i += 1) {
      statuses.push((await quality.handleQualityModel(post('/api/quality-model', '{}', ATTACKER), { env: ADAPTION_ENV, fetchImpl: upstream })).status);
    }
    expect(tally(statuses)).toEqual({ 400: 20, 429: 280 });

    const valid = JSON.stringify({ view: 'frontal', features: { knee_flex_range_l: 95, pelvis_drop_ll: 0.3 } });
    const victim = await quality.handleQualityModel(post('/api/quality-model', valid, VICTIM), { env: ADAPTION_ENV, fetchImpl: upstream });
    expect(victim.status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});
