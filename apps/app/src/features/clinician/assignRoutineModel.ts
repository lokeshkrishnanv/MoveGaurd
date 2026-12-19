/**
 * Assigning a routine to a shared athlete (clinician, cloud mode): choosing 1 to 8 library exercises, an optional note,
 * a time estimate and plain-language outcomes. Pure functions; AssignRoutineSection.tsx renders them. The limits are
 * the API's (docs/API.md "Shared access", `POST /v1/clinician/athletes/{grantId}/routine`).
 */
import { MAX_ASSIGNED_EXERCISES, MAX_ASSIGNED_NOTE_CHARS, buildAssignedRoutine, type Exercise } from '@moveguard/core';
import { ApiError } from '../../services/data/types';
import { CATEGORY_LABELS } from '../exercises/labels';
import { clinicianErrorText } from './clinicianAssessmentModel';

/** `exerciseIds`: 1 to 8 distinct library ids. */
export const ASSIGN_MAX_EXERCISES = MAX_ASSIGNED_EXERCISES;
/** `note`: optional plain text, at most 500 characters (counted like the planner, in UTF-16 units). */
export const ASSIGN_NOTE_MAX = MAX_ASSIGNED_NOTE_CHARS;

/** Exercises whose name, summary or category contains the search text (case and accents ignored). */
export function filterExercises(library: readonly Exercise[], query: string): Exercise[] {
  const fold = (text: string) =>
    text
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const wanted = fold(query.trim());
  if (!wanted) return [...library];
  return library.filter((ex) => [ex.name, ex.summary ?? '', CATEGORY_LABELS[ex.category] ?? ex.category].some((text) => fold(text).includes(wanted)));
}

/** Ticks or unticks one exercise, keeping the order they were chosen in and never going beyond 8. */
export function toggleExercise(selected: readonly string[], id: string, on: boolean): string[] {
  if (on) return selected.includes(id) || selected.length >= ASSIGN_MAX_EXERCISES ? [...selected] : [...selected, id];
  return selected.filter((x) => x !== id);
}

/** Moves a chosen exercise one place up (-1) or down (+1) in the routine. */
export function moveExercise(selected: readonly string[], id: string, step: -1 | 1): string[] {
  const from = selected.indexOf(id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= selected.length) return [...selected];
  const next = [...selected];
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

export interface AssignErrors {
  exerciseIds?: string;
  note?: string;
}

export function validateAssignment(selected: readonly string[], note: string): AssignErrors {
  const errors: AssignErrors = {};
  if (selected.length === 0) errors.exerciseIds = 'Choose at least one exercise.';
  else if (selected.length > ASSIGN_MAX_EXERCISES) errors.exerciseIds = `Choose at most ${ASSIGN_MAX_EXERCISES} exercises.`;
  if (note.trim().length > ASSIGN_NOTE_MAX) errors.note = `Use at most ${ASSIGN_NOTE_MAX} characters.`;
  return errors;
}

export const hasAssignErrors = (errors: AssignErrors): boolean => Object.values(errors).some(Boolean);

/**
 * Estimated length of the routine in whole minutes, from the library's dosage (the server builds the routine with
 * the same rules). Null when an exercise is not in this app's copy of the library.
 */
export function estimatedMinutes(selected: readonly string[]): number | null {
  if (selected.length === 0) return null;
  try {
    return Math.max(1, Math.round(buildAssignedRoutine([...selected]).totalSec / 60));
  } catch {
    return null;
  }
}

/** True when any listed exercise is still awaiting review by a qualified physiotherapist (from the library data). */
export function awaitingClinicalReview(library: readonly Pick<Exercise, 'reviewStatus'>[]): boolean {
  return library.some((ex) => ex.reviewStatus === 'pending_clinical_review');
}

/** Why the routine was not assigned, in plain words. Every text says that nothing changed. */
export function assignProblemText(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'not_configured') {
      return "MoveGuard's server cannot build routines yet, so nothing was assigned. The athlete's current routine is unchanged.";
    }
    if (err.code === 'validation_error') {
      const path = err.details?.[0]?.path ?? '';
      if (path.startsWith('exerciseIds')) {
        return "One of the chosen exercises is not in the server's exercise library. Nothing was assigned. Choose again and try once more.";
      }
      if (path === 'note') return `The note is too long. Use at most ${ASSIGN_NOTE_MAX} characters. Nothing was assigned.`;
    }
  }
  return clinicianErrorText(err, 'Nothing was assigned.');
}
