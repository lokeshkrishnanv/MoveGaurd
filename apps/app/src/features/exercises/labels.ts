/** Plain-language labels and formatting for exercises and routines (no JSX). */
import { getErrorTag, type ErrorTagId, type Exercise, type ExerciseCategory, type RoutineItem, type Side } from '@moveguard/core';

export const CATEGORY_LABELS: Record<ExerciseCategory, string> = {
  mobility: 'Mobility',
  activation: 'Activation',
  strength: 'Strength',
  control: 'Control',
  landing: 'Landing',
};

export const CATEGORY_ORDER: ExerciseCategory[] = ['mobility', 'activation', 'strength', 'control', 'landing'];

export const LEVEL_LABELS: Record<Exercise['level'], string> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
};

export function tagLabel(id: ErrorTagId): string {
  try {
    return getErrorTag(id).label;
  } catch {
    return id.replace(/_/g, ' ');
  }
}

export function sideLabel(side: Side | undefined): string {
  return side === 'left' ? 'left side' : side === 'right' ? 'right side' : '';
}

export function reasonLabel(reason: RoutineItem['reason']): string {
  if (reason === 'warm_up') return 'Warm-up';
  if (reason === 'general') return 'General movement quality';
  return tagLabel(reason);
}

export interface DosageLike {
  sets: number;
  reps?: number;
  holdSec?: number;
  perSide: boolean;
}

/** "2 sets × 10 reps each side", "1 set × 35 s". */
export function dosageText(d: DosageLike): string {
  const sets = `${d.sets} ${d.sets === 1 ? 'set' : 'sets'}`;
  const work = d.reps ? `${d.reps} reps` : d.holdSec ? `${d.holdSec} s` : null;
  const side = d.perSide ? ' each side' : '';
  return work ? `${sets} × ${work}${side}` : `${sets}${side}`;
}

export function restText(restSec: number): string {
  return restSec > 0 ? `${restSec} s between sets` : 'No rest between sets';
}

export function minutesText(totalSec: number): string {
  const min = Math.max(1, Math.round(totalSec / 60));
  return `About ${min} ${min === 1 ? 'minute' : 'minutes'}`;
}

export function viewLabel(view: Exercise['demo']['view']): string {
  return view === 'sagittal' ? 'Side view' : 'Front view';
}

export function formatDate(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

/** Seconds as "0:45" for countdowns. */
export function clockText(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Who assigned a clinician routine: the label the API provides, or the generic wording. */
export function assignedByText(label: string | undefined): string {
  return label?.trim() || 'Assigned by your clinician';
}

/** Heading of the note on an assigned routine, matching who assigned it ("Note from your clinician"). */
export function noteFromText(assignedByLabel: string | undefined): string {
  const m = /^Assigned by (.+)$/.exec(assignedByLabel?.trim() ?? '');
  return m ? `Note from ${m[1]}` : 'Note from your clinician';
}
