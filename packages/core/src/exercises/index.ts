/** Vetted-structure exercise library and the rule-based planner (six-minute corrective routine). */
import type { Exercise } from '../types';
import { EXERCISE_LIBRARY, libraryExercise, libraryExercises } from './library';

export { ExerciseLibraryError, parseExerciseLibrary } from './library';
export type { ExerciseLibrary } from './library';
export {
  CLINICIAN_ASSIGNED_LABEL,
  MAX_ASSIGNED_EXERCISES,
  MAX_ASSIGNED_NOTE_CHARS,
  PLANNER_DEFAULT_TARGET_SEC,
  PLANNER_FOUNDATION_IDS,
  PLANNER_MAX_ITEMS,
  PLANNER_MAX_SETS,
  PLANNER_RULES_VERSION,
  PLANNER_TOLERANCE_SEC,
  PLANNER_TRANSITION_SEC,
  PLANNER_WARM_UP_ID,
  PLANNER_WITHHELD_REASON,
  RoutineInputError,
  buildAssignedRoutine,
  estimateRoutineItemSec,
  planRoutine,
  plannerCandidates,
} from './planner';
export type { RoutineInputErrorCode } from './planner';
export { MAX_ADHERENCE_DAYS, calendarDayIndexer, computeAdherence } from './adherence';
export { exerciseDemoCamera, exerciseDemoFloorY, exerciseDemoFrame } from './demo';

/** All library exercises in library order (immutable objects). */
export function listExercises(): Exercise[] {
  return [...libraryExercises()];
}

export function getExercise(id: string): Exercise | undefined {
  return libraryExercise(id);
}

export function getLibraryVersion(): string {
  return EXERCISE_LIBRARY.version;
}

/** Library-level review status; "pending_clinical_review" until a qualified physiotherapist has reviewed it. */
export function getLibraryReviewStatus(): Exercise['reviewStatus'] {
  return EXERCISE_LIBRARY.reviewStatus;
}
