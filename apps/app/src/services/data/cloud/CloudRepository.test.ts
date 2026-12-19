/**
 * dash-real-data: in cloud mode the dashboard, progress and passport pages load every summary through
 * loadAllSummaries. The API accepts limit 1..50, so the repository never sends more, and pagination follows nextCursor.
 */
import { describe, expect, it, vi } from 'vitest';
import type { AssessmentSummary } from '@moveguard/core';
import { loadAllSummaries } from '../../../features/dashboard/records';
import { summary } from '../../../features/dashboard/testFixtures';
import type { ApiClient } from '../../api/client';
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
