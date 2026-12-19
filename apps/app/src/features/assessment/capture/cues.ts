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

/** A squat descent (standing to deepest point) faster than this asks for a controlled movement. */
export const FAST_DESCENT_MS = 500;
/** Encouragement at most once every this many clean reps. */
export const ENCOURAGE_EVERY = 3;
/** Consistency praise: the previous rep was this far (share) from the typical rep, and this one is at least twice as close. */
export const CONSISTENCY_OFF_SHARE = 0.15;
/** Positive cues are dropped rather than queued when something is already playing. */
export const ENCOURAGEMENT_CUES: ReadonlySet<CueId> = new Set(['good_rep', 'nice_landing', 'more_consistent']);

const medianOf = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/**
 * One coaching cue per completed rep, from the live (display-only) rep data, in this order: a form cue (knees,
 * landing), a pace cue (a squat descent faster than FAST_DESCENT_MS), consistency praise (the previous rep was off the
 * typical depth or landing bend and this one is back in line), then occasional encouragement for clean reps. Only cues
 * the protocol allows are chosen. Most reps stay quiet apart from the count.
 */
export class RepCueSelector {
  private values: number[] = [];
  private cleanSinceCue = 0;

  constructor(
    private readonly type: AssessmentType,
    private readonly allowed: readonly CueId[],
  ) {}

  next(event: LiveRepEvent): CueId | null {
    if (event.kind !== 'rep_completed') return null;
    const form = formCueFor(event, this.type, this.allowed);
    const value = this.repValue(event);
    const consistent = value !== null && this.backInLine(value);
    if (value !== null) this.values.push(value);
    const pick = (cue: CueId | null): CueId | null => {
      if (!cue || !this.allowed.includes(cue)) return null;
      this.cleanSinceCue = 0;
      return cue;
    };
    if (form) return pick(form);
    if (this.fastDescent(event)) return pick('controlled_movement');
    if (consistent && this.allowed.includes('more_consistent')) return pick('more_consistent');
    this.cleanSinceCue++;
    if (this.cleanSinceCue >= ENCOURAGE_EVERY) return pick(this.type === 'jump_landing' ? 'nice_landing' : 'good_rep');
    return null;
  }

  /** Depth for squats, knee bend after landing for jumps (display-only estimates). */
  private repValue(event: LiveRepEvent): number | null {
    const v = this.type === 'jump_landing' ? event.live?.kneeFlexionExcursionDeg : event.live?.depthLL;
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }

  private fastDescent(event: LiveRepEvent): boolean {
    if (this.type !== 'squat' && this.type !== 'single_leg_squat') return false;
    const rep = event.rep;
    const bottom = rep?.events['bottomT'];
    if (!rep || typeof bottom !== 'number') return false;
    const descent = bottom - rep.startT;
    return descent > 0 && descent < FAST_DESCENT_MS;
  }

  /** The previous rep was clearly off the typical rep (median of the reps before it) and this one is much closer. */
  private backInLine(value: number): boolean {
    if (this.values.length < 3) return false;
    const typical = medianOf(this.values.slice(0, -1));
    if (!(Math.abs(typical) > 1e-6)) return false;
    const prevOff = Math.abs(this.values[this.values.length - 1]! - typical) / Math.abs(typical);
    const nowOff = Math.abs(value - typical) / Math.abs(typical);
    return prevOff > CONSISTENCY_OFF_SHARE && nowOff < prevOff / 2;
  }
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
