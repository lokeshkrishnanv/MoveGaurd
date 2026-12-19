/**
 * After the experience level changes in Settings, the current routine is planned again from the same assessment so
 * the new level applies straight away (the planner reads the saved profile). No JSX.
 */
import type { Repository } from '../../services/data/types';

export type ReplanOutcome = 'updated' | 'no_routine' | 'clinician' | 'kept' | 'failed';

export async function replanForExperience(repo: Pick<Repository, 'getCurrentRoutine' | 'planRoutine'>): Promise<ReplanOutcome> {
  try {
    const current = await repo.getCurrentRoutine();
    if (!current) return 'no_routine';
    // A routine a clinician assigned is theirs to change.
    if (current.source === 'clinician') return 'clinician';
    if (!current.sourceAssessmentId) return 'kept';
    const plan = await repo.planRoutine(current.sourceAssessmentId);
    return plan ? 'updated' : 'kept';
  } catch {
    return 'failed';
  }
}

/** Text added to the "Profile saved" message (null: nothing to add). */
export const REPLAN_TEXT: Readonly<Record<ReplanOutcome, string | null>> = {
  updated: 'Your current routine was updated for your new experience level.',
  no_routine: null,
  clinician: 'Your current routine was assigned by a clinician, so it was not changed.',
  kept: 'Your current routine was not changed. Your next routine will use the new level.',
  failed: 'Your current routine could not be updated right now. Your next routine will use the new level.',
};
