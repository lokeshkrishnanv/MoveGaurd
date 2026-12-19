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

const FOOT_POINTS = [29, 30, 31, 32] as const;
/** Foot landmarks sit 1.5 to 1.8 cm above the ground; about this much of the frame height at the demo distance. */
const FOOT_CLEARANCE_Y = 0.006;

/**
 * Image y (0 to 1) of the floor line for a demo: the floor under the figure's body, or lower where its feet actually
 * touch down (feet set in front of the hips sit closer to the camera, so lower in the picture). A figure standing on
 * a box or step (`rootLift`) therefore stays visibly above the line.
 */
export function exerciseDemoFloorY(demo: ExerciseDemo, camera: RigCamera = exerciseDemoCamera(demo), samples = 60): number {
  const f = camera.height / 2 / Math.tan((camera.fovDeg * Math.PI) / 360);
  const below = Math.atan2(camera.heightM, camera.distanceM) - ((camera.pitchDeg ?? 0) * Math.PI) / 180;
  const underBody = (camera.height / 2 + f * Math.tan(below)) / camera.height;
  let lowestFoot = Number.NEGATIVE_INFINITY;
  for (let i = 0; i <= samples; i++) {
    const lm = exerciseDemoFrame(demo, (demo.durationSec * i) / samples, camera).landmarks;
    if (!lm) continue;
    for (const j of FOOT_POINTS) if (lm[j] && Number.isFinite(lm[j]!.y)) lowestFoot = Math.max(lowestFoot, lm[j]!.y);
  }
  return Math.max(underBody, lowestFoot + FOOT_CLEARANCE_Y);
}

/**
 * Pose frame of an exercise demo at `timeSec` (wraps around when `demo.loop`): normalised image landmarks for
 * `camera` (default `exerciseDemoCamera(demo)`) and hip-centred world landmarks. `t` is in milliseconds.
 */
export function exerciseDemoFrame(demo: ExerciseDemo, timeSec: number, camera: RigCamera = exerciseDemoCamera(demo)): PoseFrame {
  const t = Number.isFinite(timeSec) ? timeSec : 0;
  return rigPoseFrame(sampleDemo(demo, t), camera, Math.max(0, t * 1000));
}
