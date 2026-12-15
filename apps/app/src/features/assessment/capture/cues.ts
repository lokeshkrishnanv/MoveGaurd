/**
 * Which catalogued cue to speak, and when (pure; unit-tested). Setup guidance follows the gate's primary issue,
 * throttled to ≥ 4 s apart; form cues follow live (display-only) rep metrics with clear-cut thresholds taken
 * halfway between the dev heuristic's concern start and full concern, so marginal reps stay quiet.
 */
import {
  repCountCueId,
  thresholdsForType,
  type AssessmentType,
  type CameraView,
  type CueId,
  type LiveRepEvent,
  type QualityCheckResult,
} from '@moveguard/core';

export const SETUP_CUE_MIN_GAP_MS = 4000;
export const SAME_CUE_MIN_GAP_MS = 8000;
export const FORM_CUE_MIN_GAP_MS = 8000;

/** Spoken fix for a failing quality check, or null when no catalogued cue fits. */
export function setupCueFor(issue: QualityCheckResult | undefined, view: CameraView): CueId | null {
  if (!issue) return null;
  const msg = issue.message.toLowerCase();
  const fix = (issue.fix ?? '').toLowerCase();
  switch (issue.id) {
    case 'person_present':
      return 'step_into_frame';
    case 'full_body':
      if (issue.edge === 'bottom' || issue.regions?.some((r) => r === 'feet' || r === 'ankles')) return 'show_feet';
      return 'step_back';
    case 'distance':
      return msg.includes('too far') ? 'come_closer' : 'step_back';
    case 'view_angle':
      if (msg.includes('camera is too')) return 'camera_hip_height';
      return view === 'sagittal' ? 'turn_side_on' : 'face_camera';
    case 'framing':
      if (msg.includes('tilted')) return 'level_camera';
      if (fix.includes('to your left')) return 'move_left';
      if (fix.includes('to your right')) return 'move_right';
      return null;
    case 'lighting':
      if (msg.includes('behind')) return 'light_behind';
      if (msg.includes('dark') || msg.includes('contrast')) return 'more_light';
      return null;
    case 'occlusion':
      return 'clear_legs';
    case 'camera_motion':
      return 'steady_camera';
    case 'stability':
      return 'hold_still';
    default:
      return null;
  }
}

/** Throttle for setup guidance: ≥ 4 s between any two cues, ≥ 8 s before repeating the same one. */
export class SetupCueThrottle {
  private lastAt = -Infinity;
  private lastCue: CueId | null = null;

  next(cue: CueId | null, nowMs: number): CueId | null {
    if (!cue) return null;
    if (nowMs - this.lastAt < SETUP_CUE_MIN_GAP_MS) return null;
    if (cue === this.lastCue && nowMs - this.lastAt < SAME_CUE_MIN_GAP_MS) return null;
    this.lastAt = nowMs;
    this.lastCue = cue;
    return cue;
  }

  reset(): void {
    this.lastAt = -Infinity;
    this.lastCue = null;
  }
}

interface FormLimits {
  kneeInDeg: number | null;
  minExcursionDeg: number | null;
}

function midpoint(type: AssessmentType, metricId: string): number | null {
  const t = thresholdsForType(type).find((x) => x.metricId === metricId);
  return t ? (t.concernStart + t.concernFull) / 2 : null;
}

export function formLimits(type: AssessmentType): FormLimits {
  return {
    kneeInDeg: type === 'running' ? null : midpoint(type, 'knee_in_angle_peak'),
    minExcursionDeg: type === 'jump_landing' ? midpoint(type, 'knee_flexion_excursion') : null,
  };
}

/** Form cue for a completed rep, from live display-only metrics. */
export function formCueFor(event: LiveRepEvent, type: AssessmentType, allowed: readonly CueId[]): CueId | null {
  if (event.kind !== 'rep_completed' || !event.live) return null;
  const limits = formLimits(type);
  const live = event.live;
  if (type === 'jump_landing' && limits.minExcursionDeg !== null && typeof live.kneeFlexionExcursionDeg === 'number') {
    if (live.kneeFlexionExcursionDeg < limits.minExcursionDeg && allowed.includes('softer_landing')) return 'softer_landing';
  }
  if (limits.kneeInDeg !== null && live.kneeInPeakDeg) {
    const peaks = [live.kneeInPeakDeg.left, live.kneeInPeakDeg.right].filter((v): v is number => typeof v === 'number');
    if (peaks.length && Math.max(...peaks) > limits.kneeInDeg && allowed.includes('knees_aligned')) return 'knees_aligned';
  }
  return null;
}

/** Cues to speak after the n-th completed rep (form cue first, then the count). Running strikes are not counted aloud. */
export function repCues(
  n: number,
  required: number,
  type: AssessmentType,
  formCue: CueId | null,
  allowed: readonly CueId[],
): CueId[] {
  if (type === 'running') return [];
  const out: CueId[] = [];
  if (formCue) out.push(formCue);
  if (n >= required) return out;
  if (type === 'single_leg_squat' && n === Math.floor(required / 2) && allowed.includes('switch_sides')) {
    out.push('switch_sides');
    return out;
  }
  out.push(n === required - 1 && allowed.includes('last_rep') ? 'last_rep' : repCountCueId(n));
  return out;
}
