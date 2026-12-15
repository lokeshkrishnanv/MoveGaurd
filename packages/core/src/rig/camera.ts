/**
 * Pinhole camera for the synthetic rig. Cameras stand on the floor frame of kinematics.ts and look
 * horizontally at the person's vertical axis (optional pitch/roll/sideways offset for quality-gate tests).
 * - frontal: camera in front of the person (person's left appears at larger image x).
 * - sagittal: camera at the person's side; `facing: 'left'` = the person faces image-left (camera on the
 *   person's left, so the right limbs are the far side), `'right'` = the opposite.
 * - three_quarter: 45° between the two (front-left for facing 'left').
 * Output landmarks are normalised to the image (x / width, y / height), `z` is MediaPipe-like relative depth
 * (hip midpoint = 0, smaller = closer, same scale as x) and `visibility` follows a simple occlusion model:
 * 0.95–0.99 for clearly visible landmarks, 0.4–0.8 for far-side limbs when the body is side-on to the camera
 * (scaled by how side-on it is), low (≤ 0.3) out of frame, 0 behind the camera.
 */
import type { Landmark, PoseFrame } from '../types';
import type { BodyProportions, RigCamera, RigPoseExt } from './types';
import { cameraBasis, inferRoot, projectPoint, rigDimensions, rigGlobalPose } from './kinematics';
import { SIDE_PAIRS } from '../pose/landmarks';
import { clamp, smoothstep } from '../util/math';
import { type V3, add3, dot3v, normalize3, sub3v } from '../util/vec3';

/** Default camera per view: 3 m away at standing hip height, 42° vertical FOV, 1280×720 landscape. */
export function defaultRigCamera(view: RigCamera['view'] = 'frontal', body?: Partial<BodyProportions>): RigCamera {
  return {
    view,
    facing: 'left',
    distanceM: 3,
    heightM: Math.round(rigDimensions(body).hipHeightM * 100) / 100,
    fovDeg: 42,
    width: 1280,
    height: 720,
  };
}

/** Fill missing camera fields from the default for its view. */
export function resolveRigCamera(camera: Partial<RigCamera> | undefined, fallbackView: RigCamera['view'], body?: Partial<BodyProportions>): RigCamera {
  const view = camera?.view ?? fallbackView;
  return { ...defaultRigCamera(view, body), ...stripUndefined(camera ?? {}), view };
}

function stripUndefined<T extends object>(o: T): Partial<T> {
  const out: Partial<T> = {};
  for (const k of Object.keys(o) as (keyof T)[]) if (o[k] !== undefined) out[k] = o[k];
  return out;
}

const BASE_VIS: readonly number[] = [
  0.985, 0.985, 0.985, 0.985, 0.985, 0.985, 0.985, 0.98, 0.98, 0.985, 0.985,
  0.99, 0.99, 0.98, 0.98, 0.97, 0.97, 0.955, 0.955, 0.955, 0.955, 0.955, 0.955,
  0.99, 0.99, 0.985, 0.985, 0.975, 0.975, 0.96, 0.96, 0.955, 0.955,
];

function farSideVisibility(j: number): number {
  if (j >= 13 && j <= 22) return 0.45;
  if (j >= 25) return 0.72;
  if (j === 11 || j === 12 || j === 23 || j === 24) return 0.8;
  return 0.6;
}

const PAIR_OF: readonly number[] = (() => {
  const p = new Array<number>(33).fill(-1);
  for (const [a, b] of SIDE_PAIRS) {
    p[a] = b;
    p[b] = a;
  }
  return p;
})();

/**
 * Pinhole projection of world landmarks to normalised image landmarks with plausible visibility.
 * @param world hip-centred world landmarks from poseFromRig (body-frame axes)
 * @param root hip midpoint in the floor frame (from rigGlobalPose); inferred from ground contact when omitted
 */
export function projectToImage(world: Landmark[], camera: RigCamera, root?: V3): Landmark[] {
  const r = root ?? inferRoot(world);
  const basis = cameraBasis(camera);
  const hipDepth = Math.max(0.05, dot3v(r, basis.z) - dot3v(basis.pos, basis.z));
  const px = world.map((p) => projectPoint(add3(p, r), basis));
  // Far-side occlusion only matters when the body is side-on to the camera (hip axis along the optical axis).
  const hl = world[23], hr = world[24];
  const axis = hl && hr ? normalize3(sub3v(hl, hr)) : null;
  const sideOn = axis ? smoothstep(0.35, 0.85, Math.abs(dot3v(axis, basis.z))) : 0;
  const out: Landmark[] = new Array(world.length);
  for (let j = 0; j < world.length; j++) {
    const q = px[j]!;
    const x = q.x / camera.width;
    const y = q.y / camera.height;
    const z = (basis.f * (Math.max(0.05, q.depth) - hipDepth)) / (hipDepth * camera.width);
    let vis = BASE_VIS[j] ?? 0.95;
    const pair = PAIR_OF[j] ?? -1;
    if (pair >= 0 && px[pair] && sideOn > 0) {
      const dz = q.depth - px[pair]!.depth;
      const t = sideOn * smoothstep(0.02, 0.15, dz);
      vis = vis - t * (vis - farSideVisibility(j));
    }
    const m = Math.max(-x, x - 1, -y, y - 1);
    if (m > 0) vis = Math.min(vis, clamp(0.3 - 6 * m, 0.02, 0.3));
    if (q.depth <= 0.05) vis = 0;
    out[j] = { x, y, z, visibility: vis };
  }
  return out;
}

/** Rotate hip-centred body-frame world landmarks into camera-aligned axes (like MediaPipe world landmarks). */
export function cameraAlignedWorld(world: Landmark[], camera: RigCamera): Landmark[] {
  const b = cameraBasis(camera);
  return world.map((p) => ({ x: dot3v(p, b.x), y: dot3v(p, b.y), z: dot3v(p, b.z), visibility: p.visibility }));
}

/**
 * Noise-free PoseFrame of a rig pose seen by `camera`: projected image landmarks plus hip-centred,
 * camera-aligned world landmarks (same visibility). Knee valgus is solved in this camera's image when frontal.
 */
export function rigPoseFrame(
  pose: RigPoseExt,
  camera: RigCamera,
  t: number,
  opts: { body?: Partial<BodyProportions>; anchor?: 'feet' | 'pelvis' } = {},
): PoseFrame {
  const g = rigGlobalPose(pose, opts.body, { camera, anchor: opts.anchor ?? 'feet' });
  const landmarks = projectToImage(g.world, camera, g.root);
  const world = cameraAlignedWorld(g.world, camera).map((w, j) => ({ ...w, visibility: landmarks[j]!.visibility }));
  return { t, landmarks, world };
}
