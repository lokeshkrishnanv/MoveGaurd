import * as THREE from 'three';
import { RIG_CLIP_TIMING, rigClipRepDuration, type MotionClipParams } from '@moveguard/core';
import { EYELET } from '../anatomy/rig/rig';
import { centreOfMass, createBodyPoints, createHeadFrame, crownPoint, headFrame, sampleBody, translatePoints, type BodyPoints } from './body';

/**
 * Figure variations (pure: poses, hang placement and timing; no React, no WebGL).
 *
 * Every figure hangs from the crown of its skull: a steel rod ends in a swivel ball seated on the
 * crown, so the head can nod under it while the hang point stays fixed. The crown is pinned to the
 * attachment every frame (the body moves relative to it). When the centre of mass of the reference
 * pose sits clearly off the vertical through the crown (a squat), the attachment moves off-axis and
 * the shared Hanger draws an L-shaped armature, so the assembly balances under the hang point.
 */
export type FigureId = 'running' | 'fatigue-drift' | 'coaching';

export const RUN_PARAMS: MotionClipParams = { cadence: 170 };
/** The running loop plays in slow motion (analysis replay feel): clip seconds per real second. */
export const RUN_SPEED = 0.42;
export const RUN_PERIOD = rigClipRepDuration('running', RUN_PARAMS);
/** Clip time of the static running pose (reduced motion): left foot just after initial contact. */
export const RUN_STATIC_T = (RIG_CLIP_TIMING.running.strikePhase + 0.05) * RUN_PERIOD;

export const COACH_PARAMS: MotionClipParams = { kneeValgusL: 11, kneeValgusR: 11, depth: 0.85 };
/** Slow squat loop: clip seconds per real second. */
export const COACH_SPEED = 0.55;
export const COACH_PERIOD = RIG_CLIP_TIMING.squat.repSec;
export const COACH_STATIC_T = RIG_CLIP_TIMING.squat.bottom;
/** Knee-in angle (deg) above which the coaching cue shows. */
export const COACH_THRESHOLD = 6;

export const FATIGUE_BOTTOM_T = RIG_CLIP_TIMING.squat.bottom;
export const FATIGUE_REPS = 5;

/** Squat parameters of fatigue rep `i` (0-based): knee-in grows, depth shrinks (illustrative). */
export function fatigueParams(i: number): MotionClipParams {
  return { kneeValgusL: 2 + 2.6 * i, kneeValgusR: 2 + 2.6 * i, depth: 1 - 0.05 * i, fatigueDrift: 0.5 };
}

/** Ghost reps shown per quality (rep indices). */
export function fatigueReps(quality: 'high' | 'low'): number[] {
  return quality === 'high' ? [0, 1, 2, 3, 4] : [0, 2, 4];
}

export interface FigureSpec {
  id: FigureId;
  /** World units per metre. */
  scale: number;
  /** Rod length from the eyelet to the crown (world units). */
  hangerDrop: number;
  /** Below this horizontal centre-of-mass offset the rod stays straight (world units). */
  straightBelow: number;
}

export const FIGURE_SPECS: Record<FigureId, FigureSpec> = {
  running: { id: 'running', scale: 1, hangerDrop: 0.085, straightBelow: 0.1 },
  coaching: { id: 'coaching', scale: 1, hangerDrop: 0.1, straightBelow: 0.05 },
  'fatigue-drift': { id: 'fatigue-drift', scale: 1.12, hangerDrop: 0.17, straightBelow: 0.05 },
};

/** Pose of a figure variation at clip time t (hip-centred, or floor-aligned for fatigue reps). */
export function sampleFigure(id: FigureId, t: number, out: BodyPoints, rep = 0): BodyPoints {
  const s = FIGURE_SPECS[id].scale;
  if (id === 'running') return sampleBody('running', t, RUN_PARAMS, 0, { scale: s }, out);
  if (id === 'coaching') return sampleBody('squat', t, COACH_PARAMS, 0, { scale: s }, out);
  return sampleBody('squat', FATIGUE_BOTTOM_T, fatigueParams(rep), rep, { scale: s, floor: true }, out);
}

/** Clip times sampled to place the hanger (the loop, or the single static fatigue pose). */
export function referenceTimes(id: FigureId, count = 16): number[] {
  if (id === 'fatigue-drift') return [FATIGUE_BOTTOM_T];
  const period = id === 'running' ? RUN_PERIOD : COACH_PERIOD;
  return Array.from({ length: count }, (_, i) => (i / count) * period);
}

export interface FigurePlacement {
  /** Where the crown is pinned (model space, below the eyelet). */
  attach: THREE.Vector3;
}

const _head = createHeadFrame();
const _crown = new THREE.Vector3();
const _com = new THREE.Vector3();

/** Hang placement from the mean centre-of-mass offset (relative to the crown) over the reference poses. */
export function computePlacement(id: FigureId): FigurePlacement {
  const spec = FIGURE_SPECS[id];
  const pts = createBodyPoints();
  const mean = new THREE.Vector3();
  const times = referenceTimes(id);
  for (const t of times) {
    sampleFigure(id, t, pts, 0);
    crownPoint(headFrame(pts, _head), spec.scale, _crown);
    centreOfMass(pts, _com);
    mean.add(_com.sub(_crown));
  }
  mean.multiplyScalar(1 / times.length);
  const attach = new THREE.Vector3(-mean.x, -(2 * EYELET.radius + spec.hangerDrop), -mean.z);
  if (Math.hypot(attach.x, attach.z) < spec.straightBelow) attach.set(0, attach.y, 0);
  return { attach };
}

const placements = new Map<FigureId, FigurePlacement>();

export function getPlacement(id: FigureId): FigurePlacement {
  let p = placements.get(id);
  if (!p) placements.set(id, (p = computePlacement(id)));
  return p;
}

const _d = new THREE.Vector3();

/** Translate posed points so that their crown sits on the attachment; returns the translation. */
export function pinToCrown(points: BodyPoints, attach: THREE.Vector3, scale: number, out = _d): THREE.Vector3 {
  crownPoint(headFrame(points, _head), scale, _crown);
  out.subVectors(attach, _crown);
  translatePoints(points, out);
  return out;
}
