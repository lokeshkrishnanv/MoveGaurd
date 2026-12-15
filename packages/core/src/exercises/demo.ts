/**
 * Exercise demonstration frames for the animated figure on the exercise pages.
 *
 * Render demos with `exerciseDemoFrame` rather than `projectToImage(poseFromRig(pose), camera)`: it places the rig
 * with its floor-frame root, so `rootLift` (standing on a box or step that the figure does not show) and
 * `supportBias` (which foot stays planted) are honoured. Without that root the projection re-grounds the lowest
 * landmark, so the figure loses the box/step height and the stance foot can skate.
 *
 * The default camera is the rig's default camera for the demo's stated view (frontal or sagittal, 1280×720
 * landscape); every library demo stays inside that frame (checked in demo.test.ts).
 */
import type { ExerciseDemo, PoseFrame } from '../types';
import { type RigCamera, defaultRigCamera, rigPoseFrame, sampleDemo } from '../rig/index';

/** Default camera for a demo: the rig camera for its stated view. */
export function exerciseDemoCamera(demo: ExerciseDemo): RigCamera {
  return defaultRigCamera(demo.view);
}

/**
 * Pose frame of an exercise demo at `timeSec` (wraps around when `demo.loop`): normalised image landmarks for
 * `camera` (default `exerciseDemoCamera(demo)`) and hip-centred world landmarks. `t` is in milliseconds.
 */
export function exerciseDemoFrame(demo: ExerciseDemo, timeSec: number, camera: RigCamera = exerciseDemoCamera(demo)): PoseFrame {
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  return rigPoseFrame(sampleDemo(demo, t), camera, Math.max(0, t * 1000));
}
