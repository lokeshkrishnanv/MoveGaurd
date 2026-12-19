/**
 * Planner rule 1 (Part 8 pain advice): when the latest assessment reported pain, no routine is offered and the
 * person is advised to see a qualified professional first. A pain assessment does not replace the earlier routine,
 * so every entry point (routine page, routine player, dashboard) must run this check, not only the routine page.
 */
import type { RoutinePlan } from '@moveguard/core';
import type { Repository } from '../../services/data/types';

export interface RoutineAvailability {
  /** the latest assessment reported pain: do not offer a routine */
  withheld: boolean;
  /** the latest assessment could not be scored, so no routine was planned from it */
  lastUnscored: boolean;
}

/** Only an assessment newer than the routine (and not its source) can explain why no new routine exists. */
export function isNewerThanRoutine(last: { id: string; createdAt: string }, routine: Pick<RoutinePlan, 'sourceAssessmentId' | 'createdAt'> | null): boolean {
  return !routine || (routine.sourceAssessmentId !== last.id && routine.createdAt < last.createdAt);
}

export async function routineAvailability(
  repo: Pick<Repository, 'listAssessments' | 'getAssessment'>,
  routine: Pick<RoutinePlan, 'sourceAssessmentId' | 'createdAt'> | null,
): Promise<RoutineAvailability> {
  const latest = await repo.listAssessments({ limit: 1 });
  const last = latest.items[0];
  if (!last || !isNewerThanRoutine(last, routine)) return { withheld: false, lastUnscored: false };
  const record = await repo.getAssessment(last.id);
  const withheld = record.painReported;
  return { withheld, lastUnscored: !withheld && (record.status !== 'completed' || record.risk.status !== 'scored') };
}
