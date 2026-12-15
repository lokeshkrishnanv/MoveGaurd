/**
 * Synthetic kinematic rig: generates MediaPipe-compatible 33-point poses from joint angles.
 * Used for exercise demonstrations, landing-page visuals, the labelled product demo and test fixtures.
 * Never used to produce user results.
 *
 * Coordinate convention (details in ./kinematics.ts): world landmarks in metres, origin between the hips,
 * +y down (MediaPipe), +x = the person's left, +z = the person's back (the person faces a frontal camera
 * standing on −z). For a frontal camera the person's LEFT hip/knee/ankle project to a LARGER image x.
 *
 * Names exported here are re-exported from the package root, so helpers carry a `rig`/`synthetic` prefix
 * to avoid clashing with analysis exports. Seeded PRNG helpers live in `../util/random` (import directly).
 */
import type { Landmark, RigPose } from '../types';
import type { BodyProportions } from './types';
import { rigGlobalPose } from './kinematics';

export type {
  BodyProportions,
  MotionClipId,
  MotionClipParams,
  RigCamera,
  RigPoseExt,
  SyntheticSessionSpec,
} from './types';

/** 33 world landmarks (metres, origin between the hips, y down like MediaPipe) for a rig pose. */
export function poseFromRig(pose: RigPose, body?: Partial<BodyProportions>): Landmark[] {
  return rigGlobalPose(pose, body).world;
}

export {
  DEFAULT_BODY as RIG_DEFAULT_BODY,
  RIG_PROPORTIONS,
  SQUAT_ANKLE_RATIO as RIG_SQUAT_ANKLE_RATIO,
  dropFromLegAngles as rigDropFromLegAngles,
  inferRoot as rigInferRoot,
  kneeInAngle2D as rigKneeInAngle2D,
  resolveLegAngles as rigLegAngles,
  rigDimensions,
  rigGlobalPose,
  squatLegAngles as rigSquatLegAngles,
} from './kinematics';
export type {
  LegAngles as RigLegAngles,
  RigDimensions,
  RigGlobalOptions,
  RigGlobalPose,
} from './kinematics';
export { cameraAlignedWorld as rigCameraAlignedWorld, defaultRigCamera, projectToImage, resolveRigCamera, rigPoseFrame } from './camera';
export { interpolateRigPose, sampleDemo } from './interpolate';
export {
  CLIP_TIMING as RIG_CLIP_TIMING,
  SINGLE_LEG_FULL_DROP_LL as RIG_SINGLE_LEG_FULL_DROP_LL,
  SQUAT_FULL_DROP_LL as RIG_SQUAT_FULL_DROP_LL,
  clipRepDuration as rigClipRepDuration,
  jumpTiming as rigJumpTiming,
  resolveClipParams as resolveRigClipParams,
  sampleClip,
  singleLegStance as rigSingleLegStance,
} from './clips';
export type { JumpTiming as RigJumpTiming, ResolvedClipParams as ResolvedRigClipParams } from './clips';
export {
  CLIP_FOR_TYPE as SYNTHETIC_CLIP_FOR_TYPE,
  DEFAULT_VIEW_FOR_TYPE as SYNTHETIC_VIEW_FOR_TYPE,
  RUN_START_PHASE as SYNTHETIC_RUN_START_PHASE,
  SYNTHETIC_PROTOCOL_VERSION,
  SYNTHETIC_START,
  synthesizeSession,
  synthesizeSessionWithTruth,
} from './synth';
export type {
  SidePair as SyntheticSidePair,
  SyntheticRepTruth,
  SyntheticSessionTruth,
  SyntheticSessionWithTruth,
} from './synth';
