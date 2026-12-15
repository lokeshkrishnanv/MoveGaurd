/** Tracking summary and confidence (ANALYSIS_SPEC §4). */
import type { CameraView, ConfidenceLevel, TrackingSummary } from '../types';
import { LANDMARK_COUNT, LOWER_LIMB, REQUIRED_FOR_ANALYSIS } from '../pose/landmarks';
import {
  CONFIDENCE_HIGH,
  CONFIDENCE_MEDIUM,
  CONF_W_JITTER,
  CONF_W_LOWER_LIMB,
  CONF_W_REPS,
  CONF_W_VALID,
  CONF_W_VIEW,
  JITTER_FULL_PENALTY,
} from './constants';
import type { PreparedSession } from './preprocess';
import { type ViewResult, viewScoreFor } from './view';

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const N = LANDMARK_COUNT;

export function confidenceLevelFor(confidence: number): ConfidenceLevel {
  return confidence >= CONFIDENCE_HIGH ? 'high' : confidence >= CONFIDENCE_MEDIUM ? 'medium' : 'low';
}

/**
 * Longest interval without a fully usable required set: for each maximal run of frames where REQUIRED_FOR_ANALYSIS
 * is not fully usable, t(first good frame after) − t(last good frame before), using the run's own first/last frame
 * time at the session boundaries. 0 when every frame is good; the whole duration when none is.
 */
export function longestGapMs(times: ArrayLike<number>, good: ArrayLike<boolean>): number {
  const n = times.length;
  if (n === 0) return 0;
  let longest = 0;
  let i = 0;
  while (i < n) {
    if (good[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && !good[j + 1]) j++;
    const before = i > 0 ? times[i - 1]! : times[i]!;
    const after = j + 1 < n ? times[j + 1]! : times[j]!;
    longest = Math.max(longest, after - before);
    i = j + 1;
  }
  return longest;
}

/**
 * Jitter: RMS over knees and ankles (25–28) of the (resampled − smoothed) pixel residual magnitude, divided by TL.
 * null when there is no grid / torso length or no finite sample.
 */
export function jitterOf(prep: PreparedSession): number | null {
  const g = prep.grid;
  if (!g || !prep.scale) return null;
  let s = 0;
  let c = 0;
  for (const j of [25, 26, 27, 28]) {
    for (let k = 0; k < g.n; k++) {
      const dx = g.rawX[j]![k]! - g.X[j]![k]!;
      const dy = g.rawY[j]![k]! - g.Y[j]![k]!;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) continue;
      s += dx * dx + dy * dy;
      c++;
    }
  }
  return c ? Math.sqrt(s / c) / prep.scale.torsoLengthPx : null;
}

/**
 * §4 summary on raw frames (usable mask after glitch removal), jitter on the grid.
 * When jitter is not computable it is reported as 0 and contributes nothing to the confidence.
 */
export function computeTrackingSummary(
  prep: PreparedSession,
  view: ViewResult,
  requiredView: CameraView,
  validReps: number,
  requiredReps: number,
): TrackingSummary {
  const frames = prep.frames;
  const n = frames.length;
  const good: boolean[] = new Array(n);
  let goodCount = 0;
  let visSum = 0, visCount = 0, llSum = 0, llCount = 0;
  // Side-on (sagittal) the far limbs are hidden behind the body: judge tracking on the side facing the camera.
  let required: readonly number[] = REQUIRED_FOR_ANALYSIS;
  let lowerLimb: readonly number[] = LOWER_LIMB;
  if (requiredView === 'sagittal') {
    const left = [11, 23, 25, 27, 29, 31], right = [12, 24, 26, 28, 30, 32];
    let ls = 0, rs = 0;
    for (const f of frames) {
      const l = f.landmarks;
      if (!l) continue;
      for (const j of left) ls += Number.isFinite(l[j]?.visibility) ? l[j]!.visibility : 0;
      for (const j of right) rs += Number.isFinite(l[j]?.visibility) ? l[j]!.visibility : 0;
    }
    required = ls >= rs ? left : right;
    lowerLimb = required.slice(1);
  }
  for (let i = 0; i < n; i++) {
    good[i] = required.every((j) => prep.mask[i * N + j] === 1);
    if (good[i]) goodCount++;
    const lms = frames[i]!.landmarks;
    if (!lms) continue;
    for (let j = 0; j < N; j++) {
      const v = lms[j]?.visibility;
      if (v === undefined || !Number.isFinite(v)) continue;
      visSum += v;
      visCount++;
    }
    for (const j of lowerLimb) {
      const v = lms[j]?.visibility;
      if (v === undefined || !Number.isFinite(v)) continue;
      llSum += v;
      llCount++;
    }
  }
  const validFrameRatio = n ? goodCount / n : 0;
  const meanVisibility = visCount ? visSum / visCount : 0;
  const lowerLimbVisibility = llCount ? llSum / llCount : 0;
  const jitter = jitterOf(prep);
  const viewScore = viewScoreFor(view.view, requiredView);
  const a = clamp01((validFrameRatio - 0.5) / 0.45);
  const b = clamp01((lowerLimbVisibility - 0.5) / 0.4);
  const jitterScore = jitter === null ? 0 : 1 - Math.min(1, jitter / JITTER_FULL_PENALTY);
  const repCoverage = requiredReps > 0 ? Math.min(1, validReps / requiredReps) : 0;
  const confidence = clamp01(CONF_W_VALID * a + CONF_W_LOWER_LIMB * b + CONF_W_VIEW * viewScore + CONF_W_JITTER * jitterScore + CONF_W_REPS * repCoverage);
  return {
    frameCount: n,
    durationMs: n > 1 ? frames[n - 1]!.t - frames[0]!.t : 0,
    validFrameRatio,
    meanVisibility,
    lowerLimbVisibility,
    longestGapMs: longestGapMs(
      frames.map((f) => f.t),
      good,
    ),
    jitter: jitter ?? 0,
    detectedView: view.view,
    viewScore,
    validReps,
    requiredReps,
    confidence,
    confidenceLevel: confidenceLevelFor(confidence),
  };
}
