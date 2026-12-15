/** Public types of the synthetic rig (re-exported from rig/index.ts). */
import type { RecordedSession, RigPose, Side } from '../types';

export interface BodyProportions {
  /** standing height in metres (default 1.72) */
  heightM: number;
}

export interface RigCamera {
  view: 'frontal' | 'sagittal' | 'three_quarter';
  /** sagittal / three-quarter: which way the person faces in the image (default 'left') */
  facing?: 'left' | 'right';
  /** horizontal distance from the camera to the person's vertical axis, metres */
  distanceM: number;
  /** height of the camera above the floor, metres */
  heightM: number;
  /** VERTICAL field of view in degrees */
  fovDeg: number;
  /** image size in pixels */
  width: number;
  height: number;
  /** optional downward tilt of the camera in degrees (default 0, optical axis horizontal) */
  pitchDeg?: number;
  /** optional roll of the camera about its optical axis in degrees (+ = image content rotates clockwise) */
  rollDeg?: number;
  /** optional sideways camera displacement along the image x axis, metres (+ = camera moves to image right) */
  lateralOffsetM?: number;
}

/** Extra whole-body orientation fields understood by the rig (for lying or side-lying exercise demos). */
export interface RigPoseExt extends RigPose {
  /** whole-body pitch about the lateral axis, deg (+ = tips forward/face down, −90 = lying on the back) */
  bodyPitch?: number;
  /** whole-body roll about the forward axis, deg (+ = rolls onto the person's left side) */
  bodyRoll?: number;
  /**
   * Which foot anchors the body horizontally when both touch the floor: +1 = left only, −1 = right only,
   * 0 / undefined = both (by floor contact). Used by clips while a foot is being lifted.
   */
  supportBias?: number;
}

export type MotionClipId = 'squat' | 'jump_landing' | 'running' | 'single_leg_squat' | 'standing';

export interface MotionClipParams {
  /** frontal-plane knee-in amount at the critical phase, deg (+ medial) */
  kneeValgusL?: number;
  kneeValgusR?: number;
  /** jump: knee flexion excursion after contact, deg (lower = stiffer) */
  landingFlexion?: number;
  trunkLateral?: number;
  trunkFlexion?: number;
  /** lateral weight shift in hip widths */
  weightShift?: number;
  /** squat depth (0..1 of full depth) */
  depth?: number;
  /** progressive worsening across reps, 0..1 */
  fatigueDrift?: number;
  /** contact timing offset between feet, s (jump) */
  contactOffsetSec?: number;
  /** running cadence, steps/min */
  cadence?: number;
  /** running overstride, leg lengths */
  overstride?: number;
  /** running vertical oscillation of the hips, leg lengths (default 0.085) */
  verticalOscillation?: number;
  /** single-leg squat: stance side, or 'alternate' per rep (default) */
  stanceSide?: Side | 'alternate';
  /** single-leg squat: frontal-plane pelvic drop of the free side at the bottom, deg (default 3) */
  pelvicDrop?: number;
}

export interface SyntheticSessionSpec {
  type: RecordedSession['type'];
  /** squat / jump / single-leg: repetitions; running: strides (each stride has one left and one right strike) */
  reps: number;
  params?: MotionClipParams;
  camera?: Partial<RigCamera>;
  fps?: number;
  /** landmark noise, normalised image units (default 0.002) */
  noise?: number;
  /** probability per frame of a dropped detection (default 0) */
  dropoutRate?: number;
  /** probability per frame of a short low-visibility burst on one lower-limb landmark group (default = dropoutRate) */
  landmarkDropoutRate?: number;
  /** deterministic seed */
  seed: number;
  body?: Partial<BodyProportions>;
  /** timestamp jitter amplitude in ms (uniform ±, default 2) */
  jitterMs?: number;
  /** standing time before the first rep, s (default 1.5) */
  leadInSec?: number;
  /** standing time after the last rep, s (default 1.0) */
  leadOutSec?: number;
  /** ISO start time (default 2026-12-01T09:00:00.000Z, fixed for determinism) */
  startedAt?: string;
  /** VideoGeometry.mirrored (default false; landmarks are raw-frame coordinates either way) */
  mirrored?: boolean;
}
