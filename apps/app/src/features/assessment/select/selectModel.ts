/** Display helpers for assessment selection and protocol pages (no JSX). */
import { ASSESSMENT_TYPES, type AssessmentProtocol, type AssessmentType, type SessionCheckpoint } from '@moveguard/core';

export function isAssessmentType(value: string | undefined): value is AssessmentType {
  return !!value && (ASSESSMENT_TYPES as readonly string[]).includes(value);
}

export function viewLabel(view: AssessmentProtocol['cameraSetup']['view']): string {
  return view === 'frontal' ? 'Front view' : 'Side view';
}

/** e.g. "Directly in front of you, 2.5 to 3.5 m away, about hip height" */
export function cameraLine(p: AssessmentProtocol): string {
  const [near, far] = p.cameraSetup.distanceMeters;
  const where = p.cameraSetup.view === 'frontal' ? 'Directly in front of you' : 'Side-on to you';
  const height = p.cameraSetup.heightLabel.charAt(0).toLowerCase() + p.cameraSetup.heightLabel.slice(1);
  return `${where}, ${near} to ${far} m away, ${height}`;
}

export function durationLine(p: AssessmentProtocol): string {
  const reps =
    p.type === 'running'
      ? 'treadmill run'
      : p.type === 'jump_landing'
        ? `${p.requiredReps} landings`
        : p.type === 'single_leg_squat'
          ? `${p.requiredReps} reps, ${Math.ceil(p.requiredReps / 2)} per leg`
          : `${p.requiredReps} reps`;
  return `About ${p.approxDurationMin} min · ${reps}`;
}

export const ADDITIONAL_TYPES: ReadonlySet<AssessmentType> = new Set(['single_leg_squat']);

const RESUMABLE = new Set<SessionCheckpoint['status']>(['setup', 'ready', 'recording', 'paused', 'interrupted']);

/** Splits unfinished sessions into ones waiting for analysis and ones that can be resumed. */
export function splitUnfinished(sessions: readonly SessionCheckpoint[]): { waiting: SessionCheckpoint[]; resumable: SessionCheckpoint[] } {
  return {
    waiting: sessions.filter((s) => s.status === 'processing'),
    resumable: sessions.filter((s) => RESUMABLE.has(s.status)),
  };
}
