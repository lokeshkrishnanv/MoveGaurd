// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import type { AssessmentRecord } from '@moveguard/core';
import {
  MODEL_LABEL,
  createLimiter,
  fmtNumber,
  handleQualityModel,
  parseModelOutput,
  readInferenceConfig,
  renderInstruction,
  validateInput,
  type ProfileName,
} from '../../../api/quality-model';
import { QUALITY_LABEL_TEXT, classifySquatQuality, toQualityModelRequest } from './adaption';

interface Fixture { name: string; profile: ProfileName; features: Record<string, number | null>; instruction: string }
const fixtures = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../../../ml/adaption/reports/render_fixtures.json', import.meta.url)), 'utf8'),
) as Fixture[];

const ENV = { ADAPTION_INFERENCE_URL: 'https://inference.example/v1', ADAPTION_MODEL_ID: 'moveguard-quality', ADAPTION_INFERENCE_KEY: 'test-inference-key' };
const validBody = { view: 'frontal', features: { duration_s: 2.1, knee_flex_range_l: 95, knee_flex_range_r: 101, pelvis_drop_ll: 0.42, knee_asym_pct: 6, knee_ankle_sep_ratio: 0.93 } };

function post(body: unknown, headers: Record<string, string> = {}): Request {
  return new Request('https://app.test/api/quality-model', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': '203.0.113.9', ...headers },
    body: JSON.stringify(body),
  });
}
const completion = (content: string, status = 200) =>
  new Response(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }), { status, headers: { 'content-type': 'application/json' } });
const freshLimits = () => ({ perClient: createLimiter(20, 60_000), global: createLimiter(300, 60_000) });

describe('rendering parity with the Python training pipeline', () => {
  it('reproduces every golden fixture byte for byte', () => {
    expect(fixtures.length).toBeGreaterThanOrEqual(6);
    for (const f of fixtures) expect(renderInstruction(f.features, f.profile), f.name).toBe(f.instruction);
  });

  it('rounds half away from zero like render.fmt_number', () => {
    expect([fmtNumber(2.5, 0), fmtNumber(-2.5, 0), fmtNumber(0.125, 2), fmtNumber(-0.4, 0), fmtNumber(1.005, 2)]).toEqual(['3', '-3', '0.13', '0', '1.00']);
    expect([fmtNumber(null, 1), fmtNumber(Number.NaN, 1), fmtNumber(Infinity, 0)]).toEqual(['n/a', 'n/a', 'n/a']);
  });
});

describe('parseModelOutput', () => {
  it('accepts only a valid exercise/form pair', () => {
    expect(parseModelOutput('{"exercise": "m01 deep squat", "form": "incorrect"}')).toEqual({ exercise: 'm01 deep squat', form: 'incorrect' });
    expect(parseModelOutput('Answer: {"exercise": "m04 side lunge", "form": "correct"}')).toEqual({ exercise: 'm04 side lunge', form: 'correct' });
    expect(parseModelOutput('{"exercise": "m01 deep squat", "form": "great"}')).toBeNull();
    expect(parseModelOutput('{"exercise": "squat"}')).toBeNull();
    expect(parseModelOutput(42)).toBeNull();
  });
});

describe('validateInput', () => {
  it('accepts the camera subset for the view and rejects anything else', () => {
    expect(validateInput(validBody)).toMatchObject({ ok: true, profile: 'camera_front' });
    expect(validateInput({ view: 'sagittal', features: { knee_flex_range_r: 90, pelvis_drop_ll: 0.3, trunk_incl_peak: 30 } })).toMatchObject({ ok: true, profile: 'camera_side' });
    expect(validateInput({ ...validBody, extra: 1 }).ok).toBe(false);
    expect(validateInput({ ...validBody, view: 'top' }).ok).toBe(false);
    expect(validateInput({ view: 'frontal', features: { ...validBody.features, trunk_incl_peak: 20 } }).ok).toBe(false); // side-view feature
    expect(validateInput({ view: 'frontal', features: { ...validBody.features, knee_flex_range_l: 400 } }).ok).toBe(false);
    expect(validateInput({ view: 'frontal', features: { ...validBody.features, knee_flex_range_l: '95' } }).ok).toBe(false);
    expect(validateInput({ view: 'frontal', features: { duration_s: 2 } }).ok).toBe(false); // knee + depth required
  });
});

describe('POST /api/quality-model', () => {
  it('returns 503 not_configured without the inference settings and never calls upstream', async () => {
    const fetchImpl = vi.fn();
    const res = await handleQualityModel(post(validBody), { env: { ADAPTION_API_KEY: 'k' }, fetchImpl, ...freshLimits() });
    expect(res.status).toBe(503);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_configured');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('renders the training instruction, calls the model and maps the label', async () => {
    const fetchImpl = vi.fn(async () => completion('{"exercise": "m01 deep squat", "form": "incorrect"}'));
    const res = await handleQualityModel(post(validBody), { env: ENV, fetchImpl, ...freshLimits() });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const body = (await res.json()) as Record<string, string>;
    expect(body).toEqual({ label: 'likely_incorrect', modelLabel: MODEL_LABEL, caveat: expect.stringContaining('not a diagnosis') });
    expect(JSON.stringify(body)).not.toContain('test-inference-key');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://inference.example/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-inference-key');
    const sent = JSON.parse(String(init.body)) as { model: string; temperature: number; messages: { content: string }[] };
    expect(sent.model).toBe('moveguard-quality');
    expect(sent.temperature).toBe(0);
    expect(sent.messages[0]!.content).toBe(renderInstruction(validBody.features, 'camera_front'));
    expect(sent.messages[0]!.content).toContain('knee flexion range L 95 deg, R 101 deg; pelvis vertical range 0.42 leg lengths');
  });

  it('answers "uncertain" when the model does not see a deep squat, 502 on unusable output', async () => {
    const other = await handleQualityModel(post(validBody), { env: ENV, fetchImpl: vi.fn(async () => completion('{"exercise": "m05 sit to stand", "form": "correct"}')), ...freshLimits() });
    expect(((await other.json()) as { label: string }).label).toBe('uncertain');
    const junk = await handleQualityModel(post(validBody), { env: ENV, fetchImpl: vi.fn(async () => completion('I think it is fine')), ...freshLimits() });
    expect(junk.status).toBe(502);
    const down = await handleQualityModel(post(validBody), { env: ENV, fetchImpl: vi.fn(async () => completion('', 500)), ...freshLimits() });
    expect(down.status).toBe(502);
    const offline = await handleQualityModel(post(validBody), { env: ENV, fetchImpl: vi.fn(async () => { throw new TypeError('fetch failed'); }), ...freshLimits() });
    expect(offline.status).toBe(502);
  });

  it('rejects bad input without echoing it, cross-site calls, wrong methods and floods', async () => {
    const fetchImpl = vi.fn(async () => completion('{"exercise": "m01 deep squat", "form": "correct"}'));
    const bad = await handleQualityModel(post({ view: 'frontal', features: { knee_flex_range_l: 999.123, pelvis_drop_ll: 0.4 } }), { env: ENV, fetchImpl, ...freshLimits() });
    expect(bad.status).toBe(400);
    expect(await bad.text()).not.toContain('999.123');
    expect(fetchImpl).not.toHaveBeenCalled();
    expect((await handleQualityModel(post(validBody, { 'sec-fetch-site': 'cross-site' }), { env: ENV, fetchImpl, ...freshLimits() })).status).toBe(403);
    expect((await handleQualityModel(new Request('https://app.test/api/quality-model'), { env: ENV, fetchImpl, ...freshLimits() })).status).toBe(405);
    const big = await handleQualityModel(post({ view: 'frontal', features: {}, pad: 'x'.repeat(5000) }), { env: ENV, fetchImpl, ...freshLimits() });
    expect(big.status).toBe(413);
    const limits = { perClient: createLimiter(2, 60_000), global: createLimiter(300, 60_000) };
    const codes: number[] = [];
    for (let i = 0; i < 3; i += 1) codes.push((await handleQualityModel(post(validBody), { env: ENV, fetchImpl, ...limits })).status);
    expect(codes).toEqual([200, 200, 429]);
  });

  it('only accepts https endpoints (http for localhost development)', () => {
    expect(readInferenceConfig({ ...ENV, ADAPTION_INFERENCE_URL: 'http://evil.example/v1' })).toBeNull();
    expect(readInferenceConfig({ ...ENV, ADAPTION_INFERENCE_URL: 'http://localhost:8000/v1/' })?.url).toBe('http://localhost:8000/v1');
    expect(readInferenceConfig({ ...ENV, ADAPTION_INFERENCE_KEY: 'own-server-key' })?.apiKey).toBe('own-server-key');
  });

  it('never sends the Adaption platform key to the inference endpoint (adaption-platform-key-overexposed)', async () => {
    const platformOnly = { ADAPTION_INFERENCE_URL: 'https://gpu-rental-host.example/v1', ADAPTION_MODEL_ID: 'moveguard', ADAPTION_API_KEY: 'FAKE-ADAPTION-PLATFORM-KEY' };
    expect(readInferenceConfig(platformOnly)).toBeNull();
    const fetchImpl = vi.fn(async () => completion('{"exercise": "m01 deep squat", "form": "correct"}'));
    const res = await handleQualityModel(post(validBody), { env: platformOnly, fetchImpl, ...freshLimits() });
    expect(res.status).toBe(503);
    expect(fetchImpl).not.toHaveBeenCalled();
    // With both set, only the inference key is sent.
    const both = await handleQualityModel(post(validBody), { env: { ...platformOnly, ADAPTION_INFERENCE_KEY: 'inference-only' }, fetchImpl, ...freshLimits() });
    expect(both.status).toBe(200);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer inference-only');
    expect(JSON.stringify(init)).not.toContain('FAKE-ADAPTION-PLATFORM-KEY');
  });
});

function squatRecord(view: 'frontal' | 'sagittal', overrides: Partial<{ type: string; status: string }> = {}): AssessmentRecord {
  const metrics = [
    { id: 'knee_flexion_peak', side: 'left', value: 92.4, unit: 'deg' },
    { id: 'knee_flexion_peak', side: 'right', value: 88.1, unit: 'deg' },
    { id: 'squat_depth', value: 0.38, unit: 'll' },
    { id: 'knee_ankle_separation_ratio', value: 0.91, unit: 'ratio' },
    { id: 'trunk_forward_lean_peak', value: 31.5, unit: 'deg' },
  ];
  const reps = [
    { index: 0, startT: 1000, endT: 3000, events: {}, valid: true },
    { index: 1, startT: 4000, endT: 6400, events: {}, valid: true },
    { index: 2, startT: 7000, endT: 7100, events: {}, valid: false },
  ];
  return { type: 'squat', status: 'completed', view, features: { metrics, reps }, ...overrides } as unknown as AssessmentRecord;
}

describe('toQualityModelRequest / classifySquatQuality', () => {
  it('maps the on-device squat metrics to the camera-compatible feature names per view', () => {
    const front = toQualityModelRequest(squatRecord('frontal'))!;
    expect(front.view).toBe('frontal');
    expect(front.features).toEqual({
      duration_s: 2.2, knee_flex_range_l: 92.4, knee_flex_range_r: 88.1, pelvis_drop_ll: 0.38,
      knee_asym_pct: (100 * Math.abs(92.4 - 88.1)) / ((92.4 + 88.1) / 2), knee_ankle_sep_ratio: 0.91,
    });
    expect(validateInput(front).ok).toBe(true);
    const side = toQualityModelRequest(squatRecord('sagittal'))!;
    expect(side.features.trunk_incl_peak).toBe(31.5);
    expect('knee_ankle_sep_ratio' in side.features).toBe(false);
    expect(validateInput(side).ok).toBe(true);
    expect(toQualityModelRequest(squatRecord('frontal', { type: 'jump_landing' }))).toBeNull();
    expect(toQualityModelRequest(squatRecord('frontal', { status: 'retake_required' }))).toBeNull();
  });

  it('has careful display text for every label (no diagnostic wording)', () => {
    for (const label of ['likely_correct', 'likely_incorrect', 'uncertain']) {
      expect(QUALITY_LABEL_TEXT[label]).toBeTruthy();
      expect(QUALITY_LABEL_TEXT[label]).not.toMatch(/injur|diagnos|risk|pain/i);
    }
  });

  it('returns the result when available and null otherwise (never throws)', async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ label: 'likely_correct', modelLabel: MODEL_LABEL, caveat: 'c' }), { status: 200 }));
    expect(await classifySquatQuality(squatRecord('frontal'), { fetchImpl: ok })).toEqual({ label: 'likely_correct', modelLabel: MODEL_LABEL, caveat: 'c' });
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/quality-model');
    expect(JSON.parse(String(init.body)).view).toBe('frontal');
    expect(await classifySquatQuality(squatRecord('frontal'), { fetchImpl: vi.fn(async () => new Response('{}', { status: 503 })) })).toBeNull();
    expect(await classifySquatQuality(squatRecord('frontal'), { fetchImpl: vi.fn(async () => new Response('{"label":"great"}', { status: 200 })) })).toBeNull();
    expect(await classifySquatQuality(squatRecord('frontal'), { fetchImpl: vi.fn(async () => { throw new TypeError('offline'); }) })).toBeNull();
    const never = vi.fn();
    expect(await classifySquatQuality(squatRecord('frontal', { type: 'running' }), { fetchImpl: never })).toBeNull();
    expect(never).not.toHaveBeenCalled();
  });

  it('end to end: the client request passes the function validation and gets a label', async () => {
    const upstream = vi.fn(async () => completion('{"exercise": "m01 deep squat", "form": "correct"}'));
    const limits = freshLimits();
    const viaFunction = vi.fn(async (_url: string | URL | Request, init?: RequestInit) =>
      handleQualityModel(new Request('https://app.test/api/quality-model', { method: 'POST', headers: { 'content-type': 'application/json' }, body: init?.body as string }), { env: ENV, fetchImpl: upstream, ...limits }));
    const result = await classifySquatQuality(squatRecord('sagittal'), { fetchImpl: viaFunction as unknown as typeof fetch });
    expect(result?.label).toBe('likely_correct');
    expect(result?.modelLabel).toBe('Experimental model trained with Adaption');
  });
});
