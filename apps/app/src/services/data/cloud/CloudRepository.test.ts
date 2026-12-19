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
import { summary } from '../../../features/dashboard/testFixtures';
import { createApiClient, type ApiClient } from '../../api/client';
import { ApiError, OfflineError } from '../types';
import { CloudRepository, MAX_ASSESSMENT_PAGE } from './CloudRepository';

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
      include: { displayName: true, activityContexts: false, experienceLevel: false },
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
      include: { displayName: true, activityContexts: false, experienceLevel: false },
      expiresInDays: 7,
    });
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
