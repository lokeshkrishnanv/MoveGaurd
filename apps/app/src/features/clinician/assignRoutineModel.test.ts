import { describe, expect, it } from 'vitest';
import { buildAssignedRoutine, listExercises } from '@moveguard/core';
import { ApiError, OfflineError } from '../../services/data/types';
import {
  ASSIGN_MAX_EXERCISES,
  assignProblemText,
  awaitingClinicalReview,
  estimatedMinutes,
  filterExercises,
  moveExercise,
  toggleExercise,
  validateAssignment,
} from './assignRoutineModel';

const library = listExercises();

describe('choosing exercises', () => {
  it('finds exercises by name or category, ignoring case', () => {
    const bridge = filterExercises(library, 'BRIDGE');
    expect(bridge.length).toBeGreaterThan(0);
    expect(bridge.every((ex) => /bridge/i.test(ex.name) || /bridge/i.test(ex.summary))).toBe(true);
    expect(filterExercises(library, '  ')).toHaveLength(library.length);
    expect(filterExercises(library, 'no such exercise')).toEqual([]);
    const landing = filterExercises(library, 'landing');
    expect(landing.some((ex) => ex.category === 'landing')).toBe(true);
  });

  it('keeps the order of choosing, never goes beyond 8 and can reorder', () => {
    let chosen: string[] = [];
    for (const ex of library) chosen = toggleExercise(chosen, ex.id, true);
    expect(chosen).toHaveLength(ASSIGN_MAX_EXERCISES);
    expect(chosen).toEqual(library.slice(0, ASSIGN_MAX_EXERCISES).map((ex) => ex.id));
    expect(toggleExercise(chosen, chosen[0]!, true)).toEqual(chosen);
    const fewer = toggleExercise(chosen, chosen[2]!, false);
    expect(fewer).toHaveLength(ASSIGN_MAX_EXERCISES - 1);
    expect(moveExercise(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveExercise(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });

  it('needs at least one exercise and a note of at most 500 characters', () => {
    expect(validateAssignment([], '')).toEqual({ exerciseIds: 'Choose at least one exercise.' });
    expect(validateAssignment(['glute_bridge'], 'x'.repeat(501))).toEqual({ note: 'Use at most 500 characters.' });
    // Counted like the planner: an emoji takes two of the 500.
    expect(validateAssignment(['glute_bridge'], '😀'.repeat(251)).note).toBeDefined();
    expect(validateAssignment(['glute_bridge'], `  ${'x'.repeat(500)}  `)).toEqual({});
  });

  it('estimates the length the way the planner builds the routine', () => {
    const ids = [library[0]!.id, library[1]!.id];
    expect(estimatedMinutes(ids)).toBe(Math.max(1, Math.round(buildAssignedRoutine(ids).totalSec / 60)));
    expect(estimatedMinutes([])).toBeNull();
    expect(estimatedMinutes(['not_in_this_library'])).toBeNull();
  });

  it('notices when the library still awaits clinical review', () => {
    expect(awaitingClinicalReview([{ reviewStatus: 'pending_clinical_review' }, { reviewStatus: 'approved' }])).toBe(true);
    expect(awaitingClinicalReview([{ reviewStatus: 'approved' }])).toBe(false);
  });
});

describe('when assigning fails', () => {
  it('says honestly that the server cannot build routines yet and that nothing changed', () => {
    expect(assignProblemText(new ApiError(503, 'not_configured', 'Routine planning is not available on this server yet.'))).toBe(
      "MoveGuard's server cannot build routines yet, so nothing was assigned. The athlete's current routine is unchanged.",
    );
  });

  it('points at the exercise or the note the server refused', () => {
    const unknown = new ApiError(422, 'validation_error', 'x', undefined, undefined, [{ path: 'exerciseIds.0', issue: 'Unknown exercise.' }]);
    expect(assignProblemText(unknown)).toMatch(/not in the server's exercise library\. Nothing was assigned\./);
    const note = new ApiError(422, 'validation_error', 'x', undefined, undefined, [{ path: 'note', issue: 'Must be at most 500 characters.' }]);
    expect(assignProblemText(note)).toBe('The note is too long. Use at most 500 characters. Nothing was assigned.');
  });

  it('explains access that ended and connection problems', () => {
    expect(assignProblemText(new ApiError(410, 'gone', 'x'))).toMatch(/revoked this link, or it expired.*Nothing was assigned\./);
    expect(assignProblemText(new OfflineError())).toBe('MoveGuard could not be reached. Nothing was assigned. Check your connection and try again.');
  });
});
