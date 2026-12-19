/**
 * dash-real-data: in cloud mode the dashboard, progress and passport pages load every summary through
 * loadAllSummaries. The API accepts limit 1..50, so the repository never sends more, and pagination follows nextCursor.
 *
 * Risk Passport sharing: each call is checked against a recording fetch behind the real API client, for the exact
 * path, method and body of docs/API.md, the 1..10 selection and 1..50 page limits, and the error codes the page handles.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AssessmentSummary, PassportCreate, PassportGrant } from '@moveguard/core';
import { loadAllSummaries } from '../../../features/dashboard/records';
import { record, routineLog as fixtureLog, summary } from '../../../features/dashboard/testFixtures';
import { createApiClient, type ApiClient } from '../../api/client';
import { ApiError, OfflineError } from '../types';
import { CloudRepository, MAX_ASSESSMENT_PAGE, MAX_ROUTINE_LOGS, ROUTINE_LOG_PAGE } from './CloudRepository';

/** Fake API with `total` summaries; rejects a limit above 50 like the server (422 validation_error). */
function fakeApi(total: number) {
  const all: AssessmentSummary[] = Array.from({ length: total }, (_, i) =>
    summary({ id: `a${String(i).padStart(3, '0')}`, createdAt: new Date(Date.UTC(2026, 11, 19) - i * 3_600_000).toISOString() }),
  );
  const get = vi.fn(async (path: string, options?: { query?: Record<string, unknown> }) => {
    expect(path).toBe('/v1/assessments');
    const limit = Number(options?.query?.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error(`422 validation_error: limit ${limit}`);
    const start = options?.query?.cursor ? Number(options.query.cursor) : 0;
    const items = all.slice(start, start + limit);
    return { items, nextCursor: start + limit < all.length ? String(start + limit) : null };
  });
  return { api: { baseUrl: 'https://api.test', get } as unknown as ApiClient, get };
}

describe('CloudRepository.listAssessments', () => {
  it('clamps the page size to what the API accepts', async () => {
    const { api, get } = fakeApi(5);
    const repo = new CloudRepository(api);
    await repo.listAssessments({ limit: 100 });
    await repo.listAssessments({ limit: 0 });
    await repo.listAssessments();
    expect(get.mock.calls.map((c) => (c[1] as { query: { limit: number } }).query.limit)).toEqual([MAX_ASSESSMENT_PAGE, 1, 20]);
  });

  it('lets the dashboard load every summary page by page', async () => {
    const { api, get } = fakeApi(120);
    const summaries = await loadAllSummaries(new CloudRepository(api));
    expect(summaries).toHaveLength(120);
    expect(new Set(summaries.map((s) => s.id)).size).toBe(120);
    expect(summaries[0]!.id).toBe('a000'); // newest first
    expect(get).toHaveBeenCalledTimes(3);
    expect(get.mock.calls.map((c) => (c[1] as { query: { cursor?: string } }).query.cursor)).toEqual([undefined, '50', '100']);
  });
});

// ───────────────────────────── Risk Passport sharing ─────────────────────────────

const BASE = 'https://api.example.test';
const TOKEN = 'Zp0Q4n1mXc7yT2bV9kLw3sR8eJ5uH6gA0dF1iK4oP7a'; // 43-char base64url, as minted by the API
const GRANT_ID = 'a'.repeat(64);

function grant(overrides: Partial<PassportGrant> = {}): PassportGrant {
  return {
    id: GRANT_ID,
    createdAt: '2026-12-19T10:00:00.000Z',
    expiresAt: '2026-12-26T10:00:00.000Z',
    status: 'active',
    scope: 'selected',
    assessmentIds: ['a1', 'a2'],
    include: { displayName: false, activityContexts: false, experienceLevel: false },
    claimed: false,
    ...overrides,
  };
}

function json(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

const envelope = (code: string, message = 'Server message.') => ({ error: { code, message, requestId: 'req-1' } });

/** Real API client in front of a recording fetch that answers with the given responses in order. */
function recordingRepo(...responses: Array<Response | Error>) {
  const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit): Promise<Response> => {
    const next = responses.shift();
    if (!next) throw new Error('unexpected request');
    if (next instanceof Error) throw next;
    return next;
  });
  const getIdToken = vi.fn(async () => 'id-token');
  const repo = new CloudRepository(createApiClient({ baseUrl: BASE, getIdToken, fetch, sleep: async () => undefined }));
  const call = (index: number) => {
    const [url, init] = fetch.mock.calls[index] as [string, RequestInit];
    return {
      url: new URL(url),
      method: init.method,
      headers: init.headers as Record<string, string>,
      body: typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
  };
  return { repo, fetch, call };
}

const SHARE: PassportCreate = {
  scope: 'selected',
  assessmentIds: ['a1', 'a2'],
  include: { displayName: true, activityContexts: false, experienceLevel: false },
  expiresInDays: 7,
  label: '  Dr Lee, knee  ',
};

afterEach(() => vi.restoreAllMocks());

describe('CloudRepository.createPassport', () => {
  it('sends exactly the documented body and returns the one-time token', async () => {
    const { repo, fetch, call } = recordingRepo(json(201, { ...grant({ label: 'Dr Lee, knee' }), token: TOKEN }));
    const created = await repo.createPassport({ ...SHARE, extra: 'never sent' } as PassportCreate);

    expect(fetch).toHaveBeenCalledTimes(1);
    const sent = call(0);
    expect(sent.method).toBe('POST');
    expect(sent.url.pathname).toBe('/v1/passports');
    expect(sent.headers.Authorization).toBe('Bearer id-token');
    expect(sent.headers['Content-Type']).toBe('application/json');
    expect(sent.body).toEqual({
      scope: 'selected',
      assessmentIds: ['a1', 'a2'],
      include: { displayName: true, activityContexts: false, experienceLevel: false, replay: false, painReported: false },
      expiresInDays: 7,
      label: 'Dr Lee, knee',
    });
    expect(created.token).toBe(TOKEN);
    expect(created.status).toBe('active');
  });

  it('leaves out an empty label and sends no selection for scope "all"', async () => {
    const { repo, call } = recordingRepo(json(201, { ...grant({ scope: 'all', assessmentIds: [] }), token: TOKEN }));
    await repo.createPassport({ ...SHARE, scope: 'all', assessmentIds: ['a1'], label: '   ' });
    expect(call(0).body).toEqual({
      scope: 'all',
      assessmentIds: [],
      include: { displayName: true, activityContexts: false, experienceLevel: false, replay: false, painReported: false },
      expiresInDays: 7,
    });
  });

  it('sends the replay and pain flags only as the owner chose them', async () => {
    const { repo, call } = recordingRepo(json(201, { ...grant(), token: TOKEN }));
    await repo.createPassport({ ...SHARE, include: { ...SHARE.include, replay: true, painReported: false } });
    expect((call(0).body as PassportCreate).include).toEqual({
      displayName: true,
      activityContexts: false,
      experienceLevel: false,
      replay: true,
      painReported: false,
    });
  });

  it('refuses include flags that are not booleans without sending a request', async () => {
    const { repo, fetch } = recordingRepo();
    const bad = { ...SHARE, include: { ...SHARE.include, replay: 'yes' } } as unknown as PassportCreate;
    await expect(repo.createPassport(bad)).rejects.toMatchObject({ status: 422, code: 'validation_error' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['no assessment', { assessmentIds: [] }, 'assessmentIds'],
    ['more than 10 assessments', { assessmentIds: Array.from({ length: 11 }, (_, i) => `a${i}`) }, 'assessmentIds'],
    ['the same assessment twice', { assessmentIds: ['a1', 'a1'] }, 'assessmentIds'],
    ['an id the API cannot accept', { assessmentIds: ['bad id!'] }, 'assessmentIds.0'],
    ['0 days', { expiresInDays: 0 }, 'expiresInDays'],
    ['91 days', { expiresInDays: 91 }, 'expiresInDays'],
    ['a fraction of a day', { expiresInDays: 7.5 }, 'expiresInDays'],
    ['a label over 60 characters', { label: 'x'.repeat(61) }, 'label'],
    ['a label on two lines', { label: 'Dr Lee\tknee' }, 'label'],
  ] as const)('refuses %s without sending a request', async (_name, change, path) => {
    const { repo, fetch } = recordingRepo();
    const err = await repo.createPassport({ ...SHARE, ...change } as PassportCreate).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 422, code: 'validation_error' });
    expect((err as ApiError).details?.[0]?.path).toBe(path);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('accepts 10 assessments, 90 days and a 60-character label (emoji counted once, like the API)', async () => {
    const ids = Array.from({ length: 10 }, (_, i) => `a${i}`);
    const label = `${'x'.repeat(58)}😀😀`;
    const { repo, call } = recordingRepo(json(201, { ...grant({ assessmentIds: ids, label }), token: TOKEN }));
    await repo.createPassport({ ...SHARE, assessmentIds: ids, expiresInDays: 90, label });
    expect(call(0).body).toMatchObject({ assessmentIds: ids, expiresInDays: 90, label });
  });

  it('fails closed when the API answers without a usable token', async () => {
    const { repo } = recordingRepo(json(201, grant()));
    await expect(repo.createPassport(SHARE)).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('passes on the errors the page explains, without retrying the request', async () => {
    const cases: Array<[Response | Error, Record<string, unknown>]> = [
      [json(403, envelope('email_verification_required')), { status: 403, code: 'email_verification_required' }],
      [json(401, envelope('reauth_required')), { status: 401, code: 'reauth_required' }],
      [json(409, envelope('conflict')), { status: 409, code: 'conflict' }],
      [json(429, envelope('rate_limited'), { 'Retry-After': '7200' }), { status: 429, code: 'rate_limited', retryAfterSec: 7200 }],
    ];
    for (const [response, expected] of cases) {
      const { repo, fetch } = recordingRepo(response);
      await expect(repo.createPassport(SHARE)).rejects.toMatchObject(expected);
      expect(fetch).toHaveBeenCalledTimes(1);
    }
  });

  it('reports a network failure as OfflineError', async () => {
    const { repo } = recordingRepo(new TypeError('Failed to fetch'));
    await expect(repo.createPassport(SHARE)).rejects.toBeInstanceOf(OfflineError);
  });
});

describe('CloudRepository.listPassports', () => {
  it('asks for one page of at most 50 and follows the cursor', async () => {
    const { repo, call } = recordingRepo(
      json(200, { items: [grant()], nextCursor: 'cursor-1' }),
      json(200, { items: [grant({ id: 'b'.repeat(64), status: 'revoked' })], nextCursor: null }),
    );
    const first = await repo.listPassports();
    const second = await repo.listPassports({ cursor: first.nextCursor ?? undefined });

    expect(call(0).method).toBe('GET');
    expect(call(0).url.pathname).toBe('/v1/passports');
    expect(Object.fromEntries(call(0).url.searchParams)).toEqual({ limit: '50' });
    expect(Object.fromEntries(call(1).url.searchParams)).toEqual({ limit: '50', cursor: 'cursor-1' });
    expect(first).toEqual({ items: [grant()], nextCursor: 'cursor-1' });
    expect(second.nextCursor).toBeNull();
    expect(second.items[0]!.status).toBe('revoked');
  });

  it('keeps the page size within 1..50', async () => {
    const { repo, call } = recordingRepo(json(200, { items: [], nextCursor: null }), json(200, { items: [], nextCursor: null }));
    await repo.listPassports({ limit: 100 });
    await repo.listPassports({ limit: 0 });
    expect(call(0).url.searchParams.get('limit')).toBe('50');
    expect(call(1).url.searchParams.get('limit')).toBe('1');
  });

  it('never returns a token from a listing', async () => {
    const { repo } = recordingRepo(json(200, { items: [{ ...grant(), token: TOKEN }], nextCursor: null }));
    const page = await repo.listPassports();
    expect(JSON.stringify(page)).not.toContain(TOKEN);
  });
});

describe('CloudRepository.revokePassport and revokeAllPassports', () => {
  it('revokes one link with POST /v1/passports/{id}/revoke and no body', async () => {
    const { repo, call } = recordingRepo(json(200, grant({ status: 'revoked', claimed: true })));
    const revoked = await repo.revokePassport(GRANT_ID);
    expect(call(0).method).toBe('POST');
    expect(call(0).url.pathname).toBe(`/v1/passports/${GRANT_ID}/revoke`);
    expect(call(0).body).toBeUndefined();
    expect(revoked.status).toBe('revoked');
  });

  it('does not report success unless the API says the link is revoked', async () => {
    const { repo } = recordingRepo(json(200, grant({ status: 'active' })));
    await expect(repo.revokePassport(GRANT_ID)).rejects.toMatchObject({ code: 'invalid_response' });
  });

  it('revokes every link with POST /v1/passports/revoke-all', async () => {
    const { repo, call } = recordingRepo(json(200, { revoked: 3 }));
    await expect(repo.revokeAllPassports()).resolves.toEqual({ revoked: 3 });
    expect(call(0).method).toBe('POST');
    expect(call(0).url.pathname).toBe('/v1/passports/revoke-all');
    expect(call(0).body).toBeUndefined();
  });

  it('passes on a failed revoke so the page keeps the old status', async () => {
    const { repo } = recordingRepo(new TypeError('Failed to fetch'), json(404, envelope('not_found')));
    await expect(repo.revokeAllPassports()).rejects.toBeInstanceOf(OfflineError);
    await expect(repo.revokePassport(GRANT_ID)).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});

describe('CloudRepository.listPassports claimedAt', () => {
  it('keeps when a clinician opened the link', async () => {
    const opened = grant({ claimed: true, claimedAt: '2026-12-19T12:00:00.000Z', lastViewedAt: '2026-12-19T13:00:00.000Z' });
    const { repo } = recordingRepo(json(200, { items: [opened], nextCursor: null }));
    const page = await repo.listPassports();
    expect(page.items[0]).toMatchObject({ claimedAt: '2026-12-19T12:00:00.000Z', lastViewedAt: '2026-12-19T13:00:00.000Z' });
  });
});

// ───────────────────────────── routine logs ─────────────────────────────

function routineLog(id: string, startedAt: string) {
  return {
    id,
    routineId: 'routine-1',
    clientLogId: '3f1c2a4e-1b2c-4d5e-8f90-123456789abc',
    startedAt,
    completedAt: startedAt,
    status: 'completed',
    items: [{ exerciseId: 'glute_bridge', setsCompleted: 2, skipped: false }],
  };
}

describe('CloudRepository.listRoutineLogs', () => {
  it('asks GET /v1/routines/logs page by page, newest first, within the API limits', async () => {
    const { repo, call, fetch } = recordingRepo(
      json(200, { items: [routineLog('l3', '2026-12-18T08:00:00.000Z'), routineLog('l2', '2026-12-17T08:00:00.000Z')], nextCursor: 'c-1' }),
      json(200, { items: [routineLog('l1', '2026-12-10T08:00:00.000Z')], nextCursor: null }),
    );
    const logs = await repo.listRoutineLogs({ days: 60 });
    expect(logs.map((l) => l.id)).toEqual(['l3', 'l2', 'l1']);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(call(0).method).toBe('GET');
    expect(call(0).url.pathname).toBe('/v1/routines/logs');
    expect(Object.fromEntries(call(0).url.searchParams)).toEqual({ days: '60', limit: String(ROUTINE_LOG_PAGE) });
    expect(Object.fromEntries(call(1).url.searchParams)).toEqual({ days: '60', limit: String(ROUTINE_LOG_PAGE), cursor: 'c-1' });
  });

  it('sends no day window when none is asked for, and keeps days within 1..365', async () => {
    const empty = () => json(200, { items: [], nextCursor: null });
    const { repo, call } = recordingRepo(empty(), empty(), empty(), empty());
    await repo.listRoutineLogs();
    await repo.listRoutineLogs({ days: 1000 });
    await repo.listRoutineLogs({ days: 0 });
    await repo.listRoutineLogs({ days: 28.2 });
    expect(call(0).url.searchParams.has('days')).toBe(false);
    expect([1, 2, 3].map((i) => call(i).url.searchParams.get('days'))).toEqual(['365', '1', '29']);
  });

  it('stops after MAX_ROUTINE_LOGS even when the API has more', async () => {
    const page = (n: number) =>
      json(200, {
        items: Array.from({ length: ROUTINE_LOG_PAGE }, (_, i) => routineLog(`p${n}-${i}`, '2026-12-18T08:00:00.000Z')),
        nextCursor: `c-${n + 1}`,
      });
    const pages = Array.from({ length: MAX_ROUTINE_LOGS / ROUTINE_LOG_PAGE + 2 }, (_, n) => page(n));
    const { repo, fetch } = recordingRepo(...pages);
    const logs = await repo.listRoutineLogs();
    expect(logs).toHaveLength(MAX_ROUTINE_LOGS);
    expect(fetch).toHaveBeenCalledTimes(MAX_ROUTINE_LOGS / ROUTINE_LOG_PAGE);
  });

  it('fails closed on a response that is not a page of logs', async () => {
    const { repo } = recordingRepo(json(200, { items: [{ id: 'l1' }] }));
    await expect(repo.listRoutineLogs()).rejects.toMatchObject({ code: 'invalid_response' });
  });
});

// ───────────────────────────── clinician ─────────────────────────────

/** The allow-listed body the API returns for a share without the replay or the pain answer. */
const SHARED_ASSESSMENT = {
  id: 'a1',
  type: 'squat',
  view: 'frontal',
  createdAt: '2026-12-18T09:00:00.000Z',
  status: 'completed',
  features: {
    analysisVersion: 'analysis-v1',
    assessmentType: 'squat',
    view: 'frontal',
    metrics: [{ id: 'knee_in_angle_peak', side: 'left', value: 12.4, unit: 'deg' }],
    tracking: { confidence: 0.9, confidenceLevel: 'high' },
  },
  risk: { status: 'scored', score: 42, category: 'moderate', confidence: 0.9, confidenceLevel: 'high', tags: [], source: 'heuristic-dev', limitations: [] },
  explanation: { source: 'template', summary: 'One pattern stood out.', observations: [], disclaimer: 'Not a diagnosis.' },
};

describe('CloudRepository.getClinicianAssessment', () => {
  it('accepts the narrowed view: no session id, recording times, next steps, replay or pain answer', async () => {
    const { repo, call } = recordingRepo(json(200, SHARED_ASSESSMENT));
    const seen = await repo.getClinicianAssessment(GRANT_ID, 'a1');
    expect(call(0).url.pathname).toBe(`/v1/clinician/athletes/${GRANT_ID}/assessments/a1`);
    expect(seen.id).toBe('a1');
    expect(seen.replay).toBeUndefined();
    expect(seen.painReported).toBeUndefined();
  });

  it('keeps the replay, the pain answer and the clinician’s own review when the API sends them', async () => {
    const review = {
      id: 'r1',
      assessmentId: 'a1',
      createdAt: '2026-12-19T09:00:00.000Z',
      decision: 'override',
      overrideCategory: 'low',
      rationale: 'Controlled on review.',
      reviewerLabel: 'Your physiotherapist',
    };
    const replay = { fps: 15, t: [0, 66.7], landmarks: [null, null], keyFrames: [], video: { width: 1280, height: 720, mirrored: true } };
    const { repo } = recordingRepo(json(200, { ...SHARED_ASSESSMENT, replay, painReported: true, review }));
    const seen = await repo.getClinicianAssessment(GRANT_ID, 'a1');
    expect(seen.replay?.fps).toBe(15);
    expect(seen.painReported).toBe(true);
    expect(seen.review).toEqual(review);
  });

  it('fails closed on a malformed body', async () => {
    const { repo } = recordingRepo(json(200, { ...SHARED_ASSESSMENT, risk: { status: 'scored' } }));
    await expect(repo.getClinicianAssessment(GRANT_ID, 'a1')).rejects.toMatchObject({ code: 'invalid_response' });
  });
});

describe('CloudRepository clinician writes', () => {
  const plan = {
    id: 'assigned-1',
    createdAt: '2026-12-19T09:00:00.000Z',
    source: 'clinician',
    rulesVersion: 'planner-v1',
    libraryVersion: 'library-1',
    totalSec: 240,
    targetSec: 240,
    items: [{ exerciseId: 'glute_bridge', sets: 2, reps: 10, perSide: false, restSec: 30, estimatedSec: 120, reason: 'general' }],
    rationale: [{ tagId: 'general', exerciseIds: ['glute_bridge'] }],
  };

  it('assigns a routine with the exercises in order and a trimmed note, or no note when it is blank', async () => {
    const { repo, call } = recordingRepo(json(201, plan), json(201, plan));
    await repo.assignRoutine(GRANT_ID, ['single_leg_balance', 'glute_bridge'], '  Slow and steady.  ');
    await repo.assignRoutine(GRANT_ID, ['glute_bridge'], '   ');
    expect(call(0).method).toBe('POST');
    expect(call(0).url.pathname).toBe(`/v1/clinician/athletes/${GRANT_ID}/routine`);
    expect(call(0).body).toEqual({ exerciseIds: ['single_leg_balance', 'glute_bridge'], note: 'Slow and steady.' });
    expect(call(1).body).toEqual({ exerciseIds: ['glute_bridge'] });
  });

  it('passes on 503 not_configured while the server has no routine planner', async () => {
    const { repo } = recordingRepo(json(503, envelope('not_configured', 'Routine planning is not available on this server yet.')));
    await expect(repo.assignRoutine(GRANT_ID, ['glute_bridge'])).rejects.toMatchObject({ status: 503, code: 'not_configured' });
  });

  it('sends a review and accepts only a complete review back', async () => {
    const review = {
      id: 'r1',
      assessmentId: 'a1',
      createdAt: '2026-12-19T09:00:00.000Z',
      decision: 'agree',
      rationale: 'Looks controlled.',
      reviewerLabel: 'Your clinician',
    };
    const { repo, call } = recordingRepo(json(201, review), json(201, { id: 'r1', decision: 'agree' }));
    await expect(repo.reviewAssessment(GRANT_ID, 'a1', { decision: 'agree', rationale: 'Looks controlled.' })).resolves.toEqual(review);
    expect(call(0).url.pathname).toBe(`/v1/clinician/athletes/${GRANT_ID}/assessments/a1/review`);
    expect(call(0).body).toEqual({ decision: 'agree', rationale: 'Looks controlled.' });
    await expect(repo.reviewAssessment(GRANT_ID, 'a1', { decision: 'agree', rationale: 'x' })).rejects.toMatchObject({ code: 'invalid_response' });
  });
});

describe('CloudRepository.buildOwnReport', () => {
  it('counts the routine sessions of the last 365 days, like the report the clinician sees', async () => {
    const own = record({ id: 'a1', createdAt: '2026-12-18T09:00:00.000Z' });
    const me = { uid: 'u1', email: 'a@example.test', emailVerified: true, role: 'athlete', clinicianVerified: false, profile: null };
    const requested: URL[] = [];
    const fetch = vi.fn(async (url: RequestInfo | URL): Promise<Response> => {
      const target = new URL(String(url));
      requested.push(target);
      if (target.pathname === '/v1/me') return json(200, me);
      if (target.pathname === '/v1/routines/logs') return json(200, { items: [fixtureLog('l1', '2026-12-17T08:00:00.000Z')], nextCursor: null });
      if (target.pathname === '/v1/assessments/a1') return json(200, own);
      throw new Error(`unexpected request ${target.pathname}`);
    });
    const repo = new CloudRepository(
      createApiClient({ baseUrl: BASE, getIdToken: async () => 'id-token', fetch, sleep: async () => undefined }),
      () => new Date('2026-12-19T10:00:00.000Z'),
    );
    const report = await repo.buildOwnReport({ scope: 'selected', assessmentIds: ['a1'], include: { displayName: false, activityContexts: false, experienceLevel: false } });
    const logsRequest = requested.find((u) => u.pathname === '/v1/routines/logs');
    expect(logsRequest?.searchParams.get('days')).toBe('365');
    expect(report.routines.completedSessions).toBe(1);
    expect(report.assessments.map((a) => a.id)).toEqual(['a1']);
  });
});

describe('CloudRepository.getAdherence', () => {
  const summary = { days: 28, plannedSessions: 28, completedSessions: 3, partialSessions: 1, streakDays: 1, byDay: [] };

  it('counts the person’s own calendar days by sending the device time zone', async () => {
    const fetch = vi.fn(async (_url: RequestInfo | URL): Promise<Response> => json(200, summary));
    const api = createApiClient({ baseUrl: BASE, getIdToken: async () => 'id-token', fetch, sleep: async () => undefined });
    await new CloudRepository(api, () => new Date(), () => 'Asia/Kolkata').getAdherence(28);
    await new CloudRepository(api, () => new Date(), () => '+05:30').getAdherence(7);
    const first = new URL(String(fetch.mock.calls[0]![0]));
    expect(first.pathname).toBe('/v1/adherence');
    expect(Object.fromEntries(first.searchParams)).toEqual({ days: '28', timeZone: 'Asia/Kolkata' });
    expect(String(fetch.mock.calls[1]![0])).toContain('timeZone=%2B05%3A30');
  });

  it('sends no zone when the device has none the API accepts (UTC days)', async () => {
    const fetch = vi.fn(async (_url: RequestInfo | URL): Promise<Response> => json(200, summary));
    const api = createApiClient({ baseUrl: BASE, getIdToken: async () => 'id-token', fetch, sleep: async () => undefined });
    await new CloudRepository(api, () => new Date(), () => undefined).getAdherence(28);
    await new CloudRepository(api, () => new Date(), () => 'not a zone').getAdherence(28);
    for (const call of fetch.mock.calls) expect(new URL(String(call[0])).searchParams.has('timeZone')).toBe(false);
  });
});
