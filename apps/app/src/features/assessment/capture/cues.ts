/**
 * Which catalogued cue to speak, and when (pure; unit-tested). Setup guidance follows the gate's primary issue,
 * throttled to ≥ 4 s apart; form cues follow live (display-only) rep data with clear-cut thresholds taken about
 * halfway between the dev heuristic's concern start and full concern, so marginal reps stay quiet. At most one form
 * cue per rep (running: per window of strides), the most important first, and never the same correction again within
 * FORM_CUE_MIN_GAP_MS. The per-frame signals (trunk lean, hip tilt) come from formSignals.ts.
 */
import {
  repCountCueId,
  thresholdsForType,
  type AssessmentType,
  type CameraView,
  type CueId,
  type Landmark,
  type LiveRepEvent,
  type QualityCheckResult,
  type RepSegment,
  type Side,
  type VideoGeometry,
} from '@moveguard/core';
import { FormHistory, formSample, type FormSample, type StandingReference } from './formSignals';

export const SETUP_CUE_MIN_GAP_MS = 4000;
export const SAME_CUE_MIN_GAP_MS = 8000;
/** The same corrective cue is not chosen again within this time (session time; the coach spaces repeats by 6 s too). */
export const FORM_CUE_MIN_GAP_MS = 8000;

// ───────────── Live form-cue thresholds (display-only estimates; never stored, scored or clinically validated) ─────
// Each limit sits inside the development heuristic's concern range for the matching metric in
// packages/core/data/thresholds.json (between concern start and full concern; formCues.test.ts checks this), so only
// a clear-cut rep gets a correction. Like the quality gate's values, none is yet tuned on real phone recordings.

/**
 * Sideways trunk lean (deg, front view) that asks "Keep your chest up and your trunk steady.": the lean during the
 * descent and bottom of a rep, measured against the person's standing posture at the start of the recording segment
 * (a slightly tilted camera or a habitual posture is not counted). About halfway along the concern range of
 * trunk_lateral_lean_peak: squat 5° → 12°, single-leg squat 6° → 15°.
 */
export const TRUNK_LEAN_CUE_DEG: Readonly<Partial<Record<AssessmentType, number>>> = { squat: 9, single_leg_squat: 11 };
/**
 * Pelvic drop (deg, single-leg squat, front view) that asks "Keep your hips level.": the hip line dropping on the
 * lifted-leg side during the descent and bottom, against the standing reference. About halfway along the concern
 * range of pelvic_drop_peak (5° → 12°).
 */
export const PELVIC_DROP_CUE_DEG = 9;
/** A lean or drop counts only when it lasts: at least this many consecutive valid frames... */
export const SUSTAIN_MIN_FRAMES = 5;
/** ...spanning at least this long, so one noisy frame or a brief wobble never triggers a cue. */
export const SUSTAIN_MIN_MS = 200;
/** Samples further apart than this are not consecutive (frames were missing in between). */
export const SUSTAIN_MAX_GAP_MS = 200;
/** "The bottom of a rep" lasts until this long after the deepest point (a short pause there included). */
export const BOTTOM_HOLD_MS = 250;
/**
 * Running cadence (steps per minute, side view) that asks "Try slightly quicker, lighter steps.": halfway along the
 * concern range of cadence (165 → 145 spm, lower is worse).
 */
export const QUICKER_STEPS_BELOW_SPM = 155;
/** Cadence is judged over this many recent strides (one foot's strike to that foot's next strike)... */
export const CADENCE_WINDOW_STRIDES = 8;
/** ...and is clearly low when at least this many of them are slower than QUICKER_STEPS_BELOW_SPM. */
export const CADENCE_LOW_STRIDES = 6;
/**
 * A same-foot interval longer than this (slower than 100 spm) is a missed strike or a pause, not one stride, so it is
 * ignored: a missed strike can therefore never make the cadence look low.
 */
export const MAX_STRIDE_MS = 1200;
/** quicker_steps at most this often (a new cadence takes a while to settle), each time after a fresh stride window. */
export const QUICKER_STEPS_MIN_GAP_MS = 20_000;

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

const medianOf = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Said less than `gapMs` before `now` (a clock that went back, as in a restarted take, does not count as recent). */
const saidWithin = (at: number | undefined, now: number, gapMs: number): boolean =>
  at !== undefined && Number.isFinite(at) && now >= at && now - at < gapMs;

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

/** Landing and knee corrections for a completed rep, from the live counter's display-only metrics, landing first. */
export function formIssuesFor(event: LiveRepEvent, type: AssessmentType, allowed: readonly CueId[]): CueId[] {
  if (event.kind !== 'rep_completed' || !event.live) return [];
  const limits = formLimits(type);
  const live = event.live;
  const out: CueId[] = [];
  if (type === 'jump_landing' && limits.minExcursionDeg !== null && typeof live.kneeFlexionExcursionDeg === 'number') {
    if (live.kneeFlexionExcursionDeg < limits.minExcursionDeg && allowed.includes('softer_landing')) out.push('softer_landing');
  }
  if (limits.kneeInDeg !== null && live.kneeInPeakDeg) {
    const peaks = [live.kneeInPeakDeg.left, live.kneeInPeakDeg.right].filter((v): v is number => typeof v === 'number');
    if (peaks.length && Math.max(...peaks) > limits.kneeInDeg && allowed.includes('knees_aligned')) out.push('knees_aligned');
  }
  return out;
}

/** Form cue for a completed rep, from live display-only metrics. */
export function formCueFor(event: LiveRepEvent, type: AssessmentType, allowed: readonly CueId[]): CueId | null {
  return formIssuesFor(event, type, allowed)[0] ?? null;
}

/**
 * True when `excess` stays above `limit` over at least SUSTAIN_MIN_FRAMES consecutive valid samples spanning
 * SUSTAIN_MIN_MS. Samples tracking did not trust break the run, as do gaps longer than SUSTAIN_MAX_GAP_MS.
 */
export function sustainedAbove(samples: readonly FormSample[], excess: (s: FormSample) => number, limit: number): boolean {
  let runStart: number | null = null;
  let runFrames = 0;
  let prevT: number | null = null;
  for (const s of samples) {
    if (prevT !== null && s.t - prevT > SUSTAIN_MAX_GAP_MS) {
      runStart = null;
      runFrames = 0;
    }
    prevT = s.t;
    if (!s.valid || !(excess(s) > limit)) {
      runStart = null;
      runFrames = 0;
      continue;
    }
    runStart ??= s.t;
    runFrames++;
    if (runFrames >= SUSTAIN_MIN_FRAMES && s.t - runStart >= SUSTAIN_MIN_MS) return true;
  }
  return false;
}

/** Sideways trunk lean beyond `limitDeg` from the standing reference, sustained. */
export function trunkLeanSustained(samples: readonly FormSample[], ref: StandingReference, limitDeg: number): boolean {
  return sustainedAbove(samples, (s) => Math.abs(s.leanDeg! - ref.leanDeg), limitDeg);
}

/** The hip on the lifted-leg side (the side opposite `stance`) dropping beyond `limitDeg` from the reference, sustained. */
export function pelvicDropSustained(samples: readonly FormSample[], ref: StandingReference, stance: Side, limitDeg: number): boolean {
  // hipTiltDeg is positive when the person's left hip is lower; the lifted leg is the one opposite the stance leg
  const sign = stance === 'right' ? 1 : -1;
  return sustainedAbove(samples, (s) => sign * (s.hipTiltDeg! - ref.hipTiltDeg), limitDeg);
}

/** The descent and the bottom of a squat-family rep, [start, bottom + BOTTOM_HOLD_MS], or null without a bottom. */
export function descentAndBottom(rep: RepSegment): [number, number] | null {
  const bottom = rep.events['bottomT'];
  if (typeof bottom !== 'number' || !Number.isFinite(bottom)) return null;
  return [rep.startT, Math.min(rep.endT, bottom + BOTTOM_HOLD_MS)];
}

/**
 * Running cadence from the live counter's foot strikes, judged per stride (one foot's strike to that foot's next).
 * Strides are unaffected by how early or late each foot's strike is detected, an extra detection only shortens
 * strides, and a missed strike gives an interval above MAX_STRIDE_MS that is ignored: errors can only hide a low
 * cadence, never invent one.
 */
export class CadenceWatch {
  private lastStrike: Partial<Record<Side, number>> = {};
  private strides: number[] = [];

  push(t: number, side: Side | undefined): void {
    if (side !== 'left' && side !== 'right') return;
    const prev = this.lastStrike[side];
    this.lastStrike[side] = t;
    if (prev === undefined) return;
    const stride = t - prev;
    if (!(stride > 0) || stride > MAX_STRIDE_MS) return;
    this.strides.push(stride);
    if (this.strides.length > CADENCE_WINDOW_STRIDES) this.strides.shift();
  }

  /** A full window in which most strides were slower than QUICKER_STEPS_BELOW_SPM. */
  clearlyLow(): boolean {
    if (this.strides.length < CADENCE_WINDOW_STRIDES) return false;
    const slowStrideMs = 120_000 / QUICKER_STEPS_BELOW_SPM; // a stride is two steps
    return this.strides.filter((ms) => ms > slowStrideMs).length >= CADENCE_LOW_STRIDES;
  }

  /** Cadence over the current window (median stride), steps per minute; null before the window is full. */
  cadenceSpm(): number | null {
    return this.strides.length < CADENCE_WINDOW_STRIDES ? null : 120_000 / medianOf(this.strides);
  }

  /** Judge only strides that follow (after a cue). */
  restartWindow(): void {
    this.strides = [];
  }

  reset(): void {
    this.lastStrike = {};
    this.strides = [];
  }
}

/** A squat descent (standing to deepest point) faster than this asks for a controlled movement. */
export const FAST_DESCENT_MS = 500;
/** Encouragement at most once every this many clean reps. */
export const ENCOURAGE_EVERY = 3;
/** Consistency praise: the previous rep was this far (share) from the typical rep, and this one is at least twice as close. */
export const CONSISTENCY_OFF_SHARE = 0.15;
/** Positive cues are dropped rather than queued when something is already playing. */
export const ENCOURAGEMENT_CUES: ReadonlySet<CueId> = new Set(['good_rep', 'nice_landing', 'more_consistent']);

/**
 * One coaching cue per completed rep, from the live (display-only) rep data. Corrections come first, most important
 * first: a softer landing and knee alignment (they matter most for the knee), then hips level, then trunk steady (the
 * order of the heuristic's weights), then a pace cue (a squat descent faster than FAST_DESCENT_MS). A correction said
 * less than FORM_CUE_MIN_GAP_MS ago is not repeated: the next one that applies is said instead, or nothing. A rep
 * that needed a correction is never praised. Clean reps may get consistency praise (the previous rep was off the
 * typical depth or landing bend and this one is back in line) and, now and then, encouragement. Running gets
 * quicker_steps from the cadence of the detected foot strikes. Only cues the protocol allows are chosen; safety and
 * system cues (tracking lost, paused) are spoken by the controller and interrupt these. Most reps stay quiet apart
 * from the count.
 */
export class RepCueSelector {
  private values: number[] = [];
  private cleanSinceCue = 0;
  private readonly history = new FormHistory();
  private readonly cadence = new CadenceWatch();
  private readonly lastSaid = new Map<CueId, number>();
  private lastQuickerAt = -Infinity;

  constructor(
    private readonly type: AssessmentType,
    private readonly allowed: readonly CueId[],
    /** the protocol's camera view: lean and pelvic drop need the front view, cadence cues the side view */
    private readonly view: CameraView = type === 'running' ? 'sagittal' : 'frontal',
  ) {}

  /**
   * Feed every recorded frame, in order, in session time (the rep events' clock), with the live-smoothed landmarks.
   * `trusted` comes from formFrameValid: frames tracking did not trust are kept only as gaps and never measured.
   */
  observe(t: number, landmarks: readonly Landmark[] | null, video: Pick<VideoGeometry, 'width' | 'height'>, trusted: boolean): void {
    if (!this.watchesPosture()) return;
    this.history.push(formSample(t, landmarks, video, trusted));
  }

  /**
   * A recording segment starts (first start, or resuming after a pause): no measurement spans the gap. A resumed run
   * is a new take whose clock starts again, so its cadence cue starts afresh too.
   */
  newSegment(): void {
    this.history.reset();
    this.cadence.reset();
    this.lastQuickerAt = -Infinity;
  }

  next(event: LiveRepEvent): CueId | null {
    if (event.kind === 'strike') return this.strikeCue(event);
    if (event.kind !== 'rep_completed') return null;
    const corrections = this.corrections(event);
    const value = this.repValue(event);
    const consistent = value !== null && this.backInLine(value);
    if (value !== null) this.values.push(value);
    if (corrections.length > 0) {
      this.cleanSinceCue = 0;
      const cue = corrections.find((c) => !saidWithin(this.lastSaid.get(c), event.t, FORM_CUE_MIN_GAP_MS)) ?? null;
      if (cue) this.lastSaid.set(cue, event.t);
      return cue;
    }
    if (consistent && this.allowed.includes('more_consistent')) return this.praise('more_consistent');
    this.cleanSinceCue++;
    if (this.cleanSinceCue >= ENCOURAGE_EVERY) return this.praise(this.type === 'jump_landing' ? 'nice_landing' : 'good_rep');
    return null;
  }

  private praise(cue: CueId): CueId | null {
    if (!this.allowed.includes(cue)) return null;
    this.cleanSinceCue = 0;
    return cue;
  }

  /** Corrections that apply to this rep and that the protocol allows, most important first. */
  private corrections(event: LiveRepEvent): CueId[] {
    const out = formIssuesFor(event, this.type, this.allowed);
    out.push(...this.postureIssues(event));
    if (this.fastDescent(event) && this.allowed.includes('controlled_movement')) out.push('controlled_movement');
    return out;
  }

  private watchesPosture(): boolean {
    return this.view === 'frontal' && (this.type === 'squat' || this.type === 'single_leg_squat');
  }

  /** Pelvic drop (single-leg squat) and trunk lean, sustained during the descent or bottom of the rep. */
  private postureIssues(event: LiveRepEvent): CueId[] {
    if (!this.watchesPosture() || !event.rep) return [];
    const window = descentAndBottom(event.rep);
    const ref = window ? this.history.reference(event.rep.startT) : null;
    if (!window || !ref) return [];
    const samples = this.history.between(window[0], window[1]);
    const out: CueId[] = [];
    const stance = event.live?.stanceSide;
    if (this.type === 'single_leg_squat' && stance && this.allowed.includes('hips_level') && pelvicDropSustained(samples, ref, stance, PELVIC_DROP_CUE_DEG)) {
      out.push('hips_level');
    }
    const leanLimit = TRUNK_LEAN_CUE_DEG[this.type];
    if (leanLimit !== undefined && this.allowed.includes('trunk_steady') && trunkLeanSustained(samples, ref, leanLimit)) out.push('trunk_steady');
    return out;
  }

  /** Running, side view: quicker_steps once the stride window shows a clearly low cadence (then a fresh window). */
  private strikeCue(event: LiveRepEvent): CueId | null {
    if (this.type !== 'running' || this.view !== 'sagittal' || !this.allowed.includes('quicker_steps')) return null;
    this.cadence.push(event.t, event.side);
    if (!this.cadence.clearlyLow() || saidWithin(this.lastQuickerAt, event.t, QUICKER_STEPS_MIN_GAP_MS)) return null;
    this.lastQuickerAt = event.t;
    this.cadence.restartWindow();
    return 'quicker_steps';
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
