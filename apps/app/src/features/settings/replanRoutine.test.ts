import { describe, expect, it, vi } from 'vitest';
import type { RoutinePlan } from '@moveguard/core';
import { REPLAN_TEXT, replanForExperience } from './replanRoutine';

const plan = (over: Partial<RoutinePlan> = {}): RoutinePlan => ({
  id: 'r1',
  createdAt: '2026-12-19T09:00:00.000Z',
  source: 'planner',
  sourceAssessmentId: 'a1',
  rulesVersion: 'planner-v1',
  libraryVersion: 'v1',
  totalSec: 360,
  targetSec: 360,
  items: [],
  rationale: [],
  ...over,
});

function repoWith(current: RoutinePlan | null, planned: RoutinePlan | null | Error = plan({ id: 'r2' })) {
  return {
    getCurrentRoutine: vi.fn(async () => current),
    planRoutine: vi.fn(async (_id: string) => {
      if (planned instanceof Error) throw planned;
      return planned;
    }),
  };
}

describe('replanning after an experience level change', () => {
  it('plans the current routine again from its assessment', async () => {
    const repo = repoWith(plan());
    expect(await replanForExperience(repo)).toBe('updated');
    expect(repo.planRoutine).toHaveBeenCalledWith('a1');
    expect(REPLAN_TEXT.updated).toMatch(/updated for your new experience level/);
  });

  it('leaves a clinician-assigned routine alone', async () => {
    const repo = repoWith(plan({ source: 'clinician', assignedByLabel: 'Your physiotherapist' }));
    expect(await replanForExperience(repo)).toBe('clinician');
    expect(repo.planRoutine).not.toHaveBeenCalled();
  });

  it('reports when there is nothing to plan or planning fails', async () => {
    expect(await replanForExperience(repoWith(null))).toBe('no_routine');
    expect(REPLAN_TEXT.no_routine).toBeNull();
    expect(await replanForExperience(repoWith(plan({ sourceAssessmentId: undefined })))).toBe('kept');
    expect(await replanForExperience(repoWith(plan(), null))).toBe('kept');
    expect(await replanForExperience(repoWith(plan(), new Error('offline')))).toBe('failed');
  });
});
