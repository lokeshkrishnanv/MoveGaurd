// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import type { AssessmentRecord } from '@moveguard/core';
import { createAiService, toCoachInput, AiError, UNREACHABLE_STATUS, shouldProbeFunctions } from './index';
import { parseCoachRequest } from '../../../api/_lib/coach-input';

function record(overrides: Record<string, unknown> = {}): AssessmentRecord {
  return {
    id: 'rec-123',
    clientSessionId: 'session-xyz',
    type: 'squat',
    view: 'frontal',
    protocolVersion: 'p1',
    createdAt: '2026-12-15T08:00:00.000Z',
    startedAt: '2026-12-15T08:00:00.000Z',
    completedAt: '2026-12-15T08:01:00.000Z',
    status: 'completed',
    features: {
      analysisVersion: 'analysis-v1',
      assessmentType: 'squat',
      view: 'frontal',
      metrics: [
        { id: 'knee_in_angle_peak', side: 'left', value: 14.271828, unit: 'deg', perRep: [12, 14.2] },
        { id: 'cadence', value: null, unit: 'spm', reason: 'not_applicable_for_view' },
      ],
      reps: [],
      tracking: {},
      scale: null,
    },
    risk: {
      status: 'scored',
      score: 41.6,
      category: 'moderate',
      confidence: 0.7,
      confidenceLevel: 'medium',
      tags: [{ id: 'knee_valgus', side: 'left', severity: 0.6123, metricIds: ['knee_in_angle_peak'] }],
      source: 'heuristic-dev',
      limitations: ['Development heuristic'],
    },
    explanation: { reviewerLabel: 'Dr Example' },
    replay: { frames: [1, 2, 3] },
    painReported: false,
    review: { reviewerLabel: 'Dr Example' },
    ...overrides,
  } as unknown as AssessmentRecord;
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('toCoachInput', () => {
  it('keeps only non-identifying, rounded fields and passes server validation', () => {
    const input = toCoachInput(record(), ['clamshell', 'clamshell', 'BAD ID']);
    const text = JSON.stringify(input);
    for (const secret of ['rec-123', 'session-xyz', '2026-12-15', 'Dr Example', 'perRep', 'frames']) expect(text).not.toContain(secret);
    expect(input.metrics).toEqual([{ id: 'knee_in_angle_peak', side: 'left', value: 14.2718, unit: 'deg' }]);
    expect(input.tags).toEqual([{ id: 'knee_valgus', side: 'left', severity: 0.61 }]);
    expect(input.risk).toEqual({ status: 'scored', score: 42, category: 'moderate', confidenceLevel: 'medium', source: 'heuristic-dev' });
    expect(input.routineExerciseIds).toEqual(['clamshell']);
    expect(parseCoachRequest({ mode: 'explain', assessment: input }).ok).toBe(true);
  });

  it('omits score and category when the result was not scored', () => {
    const input = toCoachInput(record({ status: 'retake_required', risk: { status: 'retake_required', confidence: 0.2, confidenceLevel: 'low', tags: [], source: 'heuristic-dev', limitations: [] } }));
    expect(input.risk).toEqual({ status: 'retake_required', confidenceLevel: 'low', source: 'heuristic-dev' });
  });
});

describe('AI client', () => {
  it('reports unreachable when the status endpoint is missing, offline or not JSON (local preview)', async () => {
    const offline = createAiService({ fetchImpl: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')) });
    expect(await offline.getStatus()).toEqual(UNREACHABLE_STATUS);
    const html = createAiService({ fetchImpl: vi.fn(async () => new Response('<!doctype html>', { headers: { 'content-type': 'text/html' } })) });
    expect((await html.getStatus()).unreachable).toBe(true);
    const missing = createAiService({ fetchImpl: vi.fn(async () => new Response('Not found', { status: 404 })) });
    expect((await missing.getStatus()).unreachable).toBe(true);
  });

  it('skips the status request on a page served from this computer (no 404 in the console)', async () => {
    const fetchImpl = vi.fn();
    const local = createAiService({ fetchImpl, probe: false });
    expect(await local.getStatus()).toEqual(UNREACHABLE_STATUS);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(shouldProbeFunctions('localhost')).toBe(false);
    expect(shouldProbeFunctions('127.0.0.1')).toBe(false);
    expect(shouldProbeFunctions('[::1]')).toBe(false);
    expect(shouldProbeFunctions('localhost', true)).toBe(true);
    expect(shouldProbeFunctions('moveguard-app.vercel.app')).toBe(true);
  });

  it('normalises and caches the status per session; retries an unreachable status later', async () => {
    let t = 0;
    const fetchImpl = vi.fn(async () =>
      json({ gemini: { available: true, model: 'gemini-3.5-flash-lite' }, elevenlabs: { available: true, voices: [{ id: 'v1', label: 'Sarah (calm)' }], cuePack: true }, adaption: { available: false, modelLabel: null } }),
    );
    const svc = createAiService({ fetchImpl, now: () => t });
    const s = await svc.getStatus();
    expect(s).toEqual({
      gemini: { available: true, model: 'gemini-3.5-flash-lite' },
      elevenlabs: { available: true, voices: [{ id: 'v1', label: 'Sarah (calm)' }], cuePack: true },
      adaption: { available: false, modelLabel: null },
      unreachable: false,
    });
    await svc.getStatus();
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    const flaky = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(json({ gemini: { available: false } }));
    const svc2 = createAiService({ fetchImpl: flaky, now: () => t });
    expect((await svc2.getStatus()).unreachable).toBe(true);
    t += 31_000;
    expect((await svc2.getStatus()).unreachable).toBe(false);
  });

  it('explains via POST /api/coach and de-duplicates concurrent calls', async () => {
    const fetchImpl = vi.fn(async () =>
      json({ summary: 'S', observations: [{ tagId: 'knee_valgus', side: 'left', text: 'T' }], nextSteps: ['N'], model: 'gemini-3.5-flash-lite', speechText: 'S', speechSig: 'v1.1.x' }),
    );
    const svc = createAiService({ fetchImpl });
    const [a, b] = await Promise.all([svc.explain(record(), ['clamshell']), svc.explain(record(), ['clamshell'])]);
    expect(a).toBe(b);
    expect(a.observations[0]).toEqual({ tagId: 'knee_valgus', side: 'left', text: 'T' });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/coach');
    expect(JSON.parse(String(init.body))).toMatchObject({ mode: 'explain', assessment: { type: 'squat', routineExerciseIds: ['clamshell'] } });
  });

  it('shows a sentence repeated for both sides only once', async () => {
    const same = 'Knees drifting inward is a common movement pattern.';
    const fetchImpl = vi.fn(async () =>
      json({
        summary: 'S',
        observations: [
          { tagId: 'knee_valgus', side: 'left', text: same },
          { tagId: 'knee_valgus', side: 'right', text: ` ${same} ` },
          { tagId: 'stiff_landing', text: 'Other' },
        ],
        nextSteps: [],
        model: 'gemini',
        speechText: 'S',
        speechSig: 'v1.1.x',
      }),
    );
    const out = await createAiService({ fetchImpl }).explain(record());
    expect(out.observations.map((o) => o.text)).toEqual([same, 'Other']);
  });

  it.each([
    [429, { error: { code: 'rate_limited', message: 'busy' } }, 'rate_limited'],
    [502, { error: { code: 'invalid_output', message: 'x' } }, 'invalid_output'],
    [413, { error: { code: 'too_large', message: 'x' } }, 'too_large'],
    [503, { error: { code: 'not_configured', message: 'x' } }, 'unavailable'],
    [504, { error: { code: 'timeout', message: 'x' } }, 'network'],
  ])('maps HTTP %s to AiError kind', async (status, body, kind) => {
    const svc = createAiService({ fetchImpl: vi.fn(async () => json(body, status)) });
    await expect(svc.explain(record())).rejects.toMatchObject({ name: 'AiError', kind });
  });

  it('maps network failures and non-JSON responses', async () => {
    const offline = createAiService({ fetchImpl: vi.fn().mockRejectedValue(new TypeError('offline')) });
    await expect(offline.ask(record(), 'Why?', [])).rejects.toMatchObject({ kind: 'network' });
    const preview = createAiService({ fetchImpl: vi.fn(async () => new Response('Not found', { status: 404 })) });
    await expect(preview.explain(record())).rejects.toBeInstanceOf(AiError);
    await expect(preview.explain(record())).rejects.toMatchObject({ kind: 'unavailable' });
  });

  it('validates questions and trims history before asking', async () => {
    const fetchImpl = vi.fn(async () => json({ answer: 'A', model: 'm', speechSig: 's', declined: false }));
    const svc = createAiService({ fetchImpl });
    await expect(svc.ask(record(), 'x'.repeat(401), [])).rejects.toMatchObject({ kind: 'too_large' });
    const history = Array.from({ length: 9 }, (_, i) => ({ role: (i % 2 ? 'coach' : 'user') as 'user' | 'coach', text: `t${i}` }));
    expect(await svc.ask(record(), '  Which exercise first? ', history)).toEqual({ answer: 'A', model: 'm', speechSig: 's', declined: false });
    const sent = JSON.parse(String((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body));
    expect(sent.question).toBe('Which exercise first?');
    expect(sent.history).toHaveLength(6);
  });

  it('accepts explanations without speech and answers without a speech signature', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ summary: 'S', observations: [], nextSteps: ['N'], model: 'gemini-3.5-flash-lite' }))
      .mockResolvedValueOnce(json({ answer: 'A', model: 'm', declined: false }));
    const svc = createAiService({ fetchImpl });
    expect(await svc.explain(record())).toMatchObject({ summary: 'S', speechText: '', speechSig: '' });
    expect(await svc.ask(record(), 'Why?', [])).toEqual({ answer: 'A', model: 'm', declined: false });
  });

  it('keeps spoken audio for the session: replays and double presses send one request, failures are retried', async () => {
    const fetchImpl = vi.fn(async () => new Response(new Uint8Array([0x49, 0x44, 0x33, 4]), { headers: { 'content-type': 'audio/mpeg' } }));
    const svc = createAiService({ fetchImpl });
    const [a, b] = await Promise.all([svc.speak('Hello.', 'v2.1.x'), svc.speak('Hello.', 'v2.1.x')]);
    expect(a).toBe(b);
    expect(await svc.speak('Hello.', 'v2.1.x')).toBe(a);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    await svc.speak('Hello.', 'v2.1.x', 'voice2'); // another voice is other audio
    expect(fetchImpl).toHaveBeenCalledTimes(2);

    const flaky = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: 'rate_limited', message: 'busy' } }, 429))
      .mockResolvedValue(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/mpeg' } }));
    const svc2 = createAiService({ fetchImpl: flaky });
    await expect(svc2.speak('Hi.', 's')).rejects.toMatchObject({ kind: 'rate_limited' });
    expect((await svc2.speak('Hi.', 's')).size).toBe(3);
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it('returns ElevenLabs audio as a Blob and rejects non-audio responses', async () => {
    const audio = createAiService({ fetchImpl: vi.fn(async () => new Response(new Uint8Array([0x49, 0x44, 0x33, 4]), { headers: { 'content-type': 'audio/mpeg' } })) });
    const blob = await audio.speak('Hello.', 'v1.1.x', 'voice1');
    expect(blob.size).toBe(4);
    expect(blob.type).toBe('audio/mpeg');
    const html = createAiService({ fetchImpl: vi.fn(async () => new Response('<html>', { headers: { 'content-type': 'text/html' } })) });
    await expect(html.speak('Hello.', 'sig')).rejects.toMatchObject({ kind: 'unavailable' });
    const forbidden = createAiService({ fetchImpl: vi.fn(async () => json({ error: { code: 'invalid_signature', message: 'no' } }, 403)) });
    await expect(forbidden.speak('Hello.', 'sig')).rejects.toMatchObject({ kind: 'unavailable' });
  });
});
