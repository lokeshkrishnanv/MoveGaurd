import { describe, expect, it, vi } from 'vitest';
import type { AssessmentRecord, AssessmentSummary, RoutinePlan } from '@moveguard/core';
import type { Repository } from '../../services/data/types';
import { isNewerThanRoutine, routineAvailability } from './routineAvailability';

const routine = { sourceAssessmentId: 'a1', createdAt: '2026-12-10T10:00:00.000Z' } as Pick<RoutinePlan, 'sourceAssessmentId' | 'createdAt'>;

function repo(latest: { id: string; createdAt: string } | null, record: Partial<AssessmentRecord> = {}) {
  const getAssessment = vi.fn(async () => ({ status: 'completed', painReported: false, risk: { status: 'scored' }, ...record }) as AssessmentRecord);
  const r: Pick<Repository, 'listAssessments' | 'getAssessment'> = {
    listAssessments: async () => ({ items: latest ? [latest as AssessmentSummary] : [], nextCursor: null }),
    getAssessment,
  };
  return { r, getAssessment };
}

describe('routine availability (pain rule from every entry point)', () => {
  it('withholds the earlier routine when a newer assessment reported pain', async () => {
    const { r } = repo({ id: 'a2', createdAt: '2026-12-12T10:00:00.000Z' }, { painReported: true });
    expect(await routineAvailability(r, routine)).toEqual({ withheld: true, lastUnscored: false });
  });

  it('offers the routine when the latest assessment is its source or older', async () => {
    const source = repo({ id: 'a1', createdAt: '2026-12-10T09:59:00.000Z' }, { painReported: true });
    expect(await routineAvailability(source.r, routine)).toEqual({ withheld: false, lastUnscored: false });
    expect(source.getAssessment).not.toHaveBeenCalled();
    const older = repo({ id: 'a0', createdAt: '2026-12-01T10:00:00.000Z' }, { painReported: true });
    expect((await routineAvailability(older.r, routine)).withheld).toBe(false);
    expect((await routineAvailability(repo(null).r, routine)).withheld).toBe(false);
  });

  it('reports an unscored latest assessment without withholding', async () => {
    const { r } = repo({ id: 'a2', createdAt: '2026-12-12T10:00:00.000Z' }, { risk: { status: 'insufficient_quality' } as unknown as AssessmentRecord['risk'] });
    expect(await routineAvailability(r, null)).toEqual({ withheld: false, lastUnscored: true });
  });

  it('compares against the routine by source and creation time', () => {
    expect(isNewerThanRoutine({ id: 'a2', createdAt: '2026-12-12T00:00:00.000Z' }, null)).toBe(true);
    expect(isNewerThanRoutine({ id: 'a1', createdAt: '2026-12-12T00:00:00.000Z' }, routine)).toBe(false);
  });
});
