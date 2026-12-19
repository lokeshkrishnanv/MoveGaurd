/**
 * Per-frame form signals for the live coaching cues (pure; unit-tested). DISPLAY ONLY: nothing here is stored or
 * scored; the offline analysis of the raw recording is authoritative.
 *
 * Signals come from the live-smoothed landmarks in pixel space (x · width, y · height, ANALYSIS_SPEC §1), the same
 * frames that drive the live rep counter. Only frames that tracking trusts are used (formFrameValid). Each recording
 * segment keeps a standing reference (the person's posture in its first valid frames, while they stand still after
 * the countdown, like the live rep counter's own calibration), so a slightly tilted camera or a habitual posture is
 * not read as movement.
 */
import { isUsableLandmark, type Landmark, type LiveTrackingState, type VideoGeometry } from '@moveguard/core';
import type { FrameVerdict } from './trackingFailure';

/** Shoulders and hips: every live form signal is built from these four landmarks. */
export const FORM_LANDMARKS: readonly number[] = [11, 12, 23, 24];
/** Frame history kept for evaluating a rep (longer than the longest valid rep, 8 s). */
export const FORM_HISTORY_MS = 10_000;
/** The standing reference is the median of this many valid frames at the start of a segment... */
export const REFERENCE_FRAMES = 10;
/** ...and needs at least this many of them before the first rep starts; otherwise trunk and hip cues stay off. */
export const REFERENCE_MIN_FRAMES = 5;

export interface FormSample {
  /** session time, ms (the rep events' clock) */
  t: number;
  /** tracking trusted this frame and both signals could be measured */
  valid: boolean;
  /** sideways trunk lean: angle of midHip → midShoulder from the image vertical, deg (+: shoulders to the image right) */
  leanDeg: number | null;
  /** hip line tilt from the image horizontal, deg (+: the person's left hip lower in the image than the right) */
  hipTiltDeg: number | null;
}

export interface StandingReference {
  leanDeg: number;
  hipTiltDeg: number;
}

/**
 * Whether the live form cues may use this recorded frame: the tracking failure tracker counted it (no glitch, no
 * visibility collapse), tracking had every required landmark usable, and none of the shoulder or hip landmarks is a
 * held (stale) value from the smoother.
 */
export function formFrameValid(
  verdict: FrameVerdict,
  tracking: Pick<LiveTrackingState, 'failure' | 'requiredUsable' | 'status'>,
  held: readonly number[],
): boolean {
  if (verdict !== 'count' || tracking.failure !== null || !tracking.requiredUsable) return false;
  if (tracking.status === 'lost' || tracking.status === 'no_person') return false;
  return !FORM_LANDMARKS.some((j) => held.includes(j));
}

const RAD2DEG = 180 / Math.PI;

function usableFormLandmarks(lms: readonly Landmark[] | null | undefined): lms is readonly Landmark[] {
  return !!lms && lms.length >= 33 && FORM_LANDMARKS.every((j) => isUsableLandmark(lms[j]));
}

/** Signed sideways trunk lean (deg) in pixel space, or null when the shoulders and hips are not all usable. */
export function trunkLeanDeg(lms: readonly Landmark[] | null | undefined, video: Pick<VideoGeometry, 'width' | 'height'>): number | null {
  if (!usableFormLandmarks(lms)) return null;
  const sx = ((lms[11]!.x + lms[12]!.x) / 2) * video.width;
  const sy = ((lms[11]!.y + lms[12]!.y) / 2) * video.height;
  const hx = ((lms[23]!.x + lms[24]!.x) / 2) * video.width;
  const hy = ((lms[23]!.y + lms[24]!.y) / 2) * video.height;
  if (!(Math.hypot(sx - hx, sy - hy) > 0)) return null;
  return Math.atan2(sx - hx, hy - sy) * RAD2DEG;
}

/** Signed hip line tilt (deg) in pixel space, or null when the shoulders and hips are not all usable. */
export function hipTiltDeg(lms: readonly Landmark[] | null | undefined, video: Pick<VideoGeometry, 'width' | 'height'>): number | null {
  if (!usableFormLandmarks(lms)) return null;
  const dx = Math.abs(lms[23]!.x - lms[24]!.x) * video.width;
  const dy = (lms[23]!.y - lms[24]!.y) * video.height;
  if (dx === 0 && dy === 0) return null;
  return Math.atan2(dy, dx) * RAD2DEG;
}

export function formSample(
  t: number,
  lms: readonly Landmark[] | null | undefined,
  video: Pick<VideoGeometry, 'width' | 'height'>,
  trusted: boolean,
): FormSample {
  const leanDeg = trunkLeanDeg(lms, video);
  const tilt = hipTiltDeg(lms, video);
  return { t, valid: trusted && leanDeg !== null && tilt !== null, leanDeg, hipTiltDeg: tilt };
}

const median = (xs: readonly number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Recent form samples of one recording segment, plus its standing reference. */
export class FormHistory {
  private samples: FormSample[] = [];
  private early: FormSample[] = [];
  /** undefined: not decided yet (decided at the segment's first completed rep, then fixed) */
  private ref: StandingReference | null | undefined;

  push(sample: FormSample): void {
    const last = this.samples[this.samples.length - 1];
    if (last && sample.t <= last.t) return;
    this.samples.push(sample);
    while (this.samples.length > 0 && sample.t - this.samples[0]!.t > FORM_HISTORY_MS) this.samples.shift();
    if (sample.valid && this.early.length < REFERENCE_FRAMES) this.early.push(sample);
  }

  /** Samples with fromT ≤ t ≤ toT, oldest first. */
  between(fromT: number, toT: number): FormSample[] {
    return this.samples.filter((s) => s.t >= fromT && s.t <= toT);
  }

  /**
   * The segment's standing reference: the median of its first valid frames that came before `firstRepStartT`.
   * Decided once, at the first completed rep. Null when too few standing frames were seen.
   */
  reference(firstRepStartT: number): StandingReference | null {
    if (this.ref !== undefined) return this.ref;
    const standing = this.early.filter((s) => s.t < firstRepStartT);
    this.ref =
      standing.length >= REFERENCE_MIN_FRAMES
        ? { leanDeg: median(standing.map((s) => s.leanDeg!)), hipTiltDeg: median(standing.map((s) => s.hipTiltDeg!)) }
        : null;
    return this.ref;
  }

  reset(): void {
    this.samples = [];
    this.early = [];
    this.ref = undefined;
  }
}
