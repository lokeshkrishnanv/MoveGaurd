/**
 * The 33-landmark skeleton used by the transformation, posed with the synthetic rig from @moveguard/core.
 * Coordinates are "skeleton-local": scene axes (+x viewer right, +y up, +z toward the camera), feet on
 * y = 0, hips centred on x = z = 0, and the rig's standing height normalised to 1.
 * Illustration only: never used to produce results.
 */
import { LANDMARK, LANDMARK_COUNT, POSE_CONNECTIONS, poseFromRig, sampleClip, type Landmark, type MotionClipParams } from '@moveguard/core';
import { hash01 } from './math';

export const BONES: readonly (readonly [number, number])[] = POSE_CONNECTIONS;

/** Landmark side for colouring: the person's left (sky), right (purple) or centre. */
export function landmarkSideOf(i: number): 'left' | 'right' | 'centre' {
  if (i === 0) return 'centre';
  if (i >= 1 && i <= 3) return 'left';
  if (i >= 4 && i <= 6) return 'right';
  if (i === 7 || i === 9) return 'left';
  if (i === 8 || i === 10) return 'right';
  return i % 2 === 1 ? 'left' : 'right';
}

/** MediaPipe world (metres, y down, z away from a frontal camera) to scene axes. */
function toScene(lm: Landmark): [number, number, number] {
  return [lm.x, -lm.y, -lm.z];
}

let standingHeight = 0;
function referenceHeight(): number {
  if (standingHeight > 0) return standingHeight;
  const pts = poseFromRig(sampleClip('standing', 0)).map(toScene);
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) {
    lo = Math.min(lo, p[1]);
    hi = Math.max(hi, p[1]);
  }
  standingHeight = hi - lo > 0 ? hi - lo : 1.6;
  return standingHeight;
}

/** Normalises 33 landmarks into skeleton-local coordinates (writes into `out`, length 99). */
export function normaliseLandmarks(lms: readonly Landmark[], out: Float32Array): Float32Array {
  const h = referenceHeight();
  const pts = lms.map(toScene);
  let minY = Infinity;
  for (const p of pts) minY = Math.min(minY, p[1]);
  const lh = pts[LANDMARK.LEFT_HIP]!;
  const rh = pts[LANDMARK.RIGHT_HIP]!;
  const cx = (lh[0] + rh[0]) / 2;
  const cz = (lh[2] + rh[2]) / 2;
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const p = pts[i]!;
    out[i * 3] = (p[0] - cx) / h;
    out[i * 3 + 1] = (p[1] - minY) / h;
    out[i * 3 + 2] = (p[2] - cz) / h;
  }
  return out;
}

export interface SkeletonModel {
  /** 33 x 3 skeleton-local joint positions. */
  joints: Float32Array;
  /** Pose height in skeleton-local units (standing = 1). */
  height: number;
  /** Knee flexion in degrees (180 minus the hip-knee-ankle angle), measured on this pose. */
  kneeFlexion: { left: number; right: number };
}

/** The example pose: near the bottom of a bodyweight squat with the right knee drifting inward. */
export const EXAMPLE_POSE = { clip: 'squat' as const, t: 1.08, params: { kneeValgusR: 9, kneeValgusL: 2 } satisfies MotionClipParams };

function jointAngleDeg(j: Float32Array, a: number, b: number, c: number): number {
  const ux = j[a * 3]! - j[b * 3]!;
  const uy = j[a * 3 + 1]! - j[b * 3 + 1]!;
  const uz = j[a * 3 + 2]! - j[b * 3 + 2]!;
  const vx = j[c * 3]! - j[b * 3]!;
  const vy = j[c * 3 + 1]! - j[b * 3 + 1]!;
  const vz = j[c * 3 + 2]! - j[b * 3 + 2]!;
  const dot = ux * vx + uy * vy + uz * vz;
  const n = Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) || 1;
  return (Math.acos(Math.max(-1, Math.min(1, dot / n))) * 180) / Math.PI;
}

let cached: SkeletonModel | null = null;
export function exampleSkeleton(): SkeletonModel {
  if (cached) return cached;
  const joints = normaliseLandmarks(poseFromRig(sampleClip(EXAMPLE_POSE.clip, EXAMPLE_POSE.t, EXAMPLE_POSE.params)), new Float32Array(LANDMARK_COUNT * 3));
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    lo = Math.min(lo, joints[i * 3 + 1]!);
    hi = Math.max(hi, joints[i * 3 + 1]!);
  }
  const L = LANDMARK;
  cached = {
    joints,
    height: hi - lo,
    kneeFlexion: {
      left: Math.round(180 - jointAngleDeg(joints, L.LEFT_HIP, L.LEFT_KNEE, L.LEFT_ANKLE)),
      right: Math.round(180 - jointAngleDeg(joints, L.RIGHT_HIP, L.RIGHT_KNEE, L.RIGHT_ANKLE)),
    },
  };
  return cached;
}

/** Looping demonstration squat (good form) for the exercise card; writes skeleton-local joints. */
export function demoSquatJoints(timeSec: number, out: Float32Array): Float32Array {
  const rep = 2.4;
  const t = ((timeSec % rep) + rep) % rep;
  return normaliseLandmarks(poseFromRig(sampleClip('squat', t)), out);
}

/** Number of particles laid along each bone (in addition to the 33 landmarks). */
export function particlesPerBone(quality: 'high' | 'low'): number {
  return quality === 'high' ? 4 : 2;
}

export interface PointLayout {
  count: number;
  /** Skeleton-local target of each point. */
  targets: Float32Array;
  /** Sensor-local start of each point, in [-0.5, 0.5]^2 of the active area. */
  pixels: Float32Array;
  /** Base size: 1 for landmarks, smaller for bone particles. */
  size: Float32Array;
  /** 1 when the point is one of the 33 landmarks. */
  isLandmark: Uint8Array;
  /** Launch order in [0, 1]: the figure builds from the feet up. */
  order: Float32Array;
  /** Landmark index (or the bone's first landmark for particles), for colouring. */
  source: Uint8Array;
}

/** Points that travel from sensor pixels to the skeleton: 33 landmarks first, then bone particles. */
export function buildPointLayout(model: SkeletonModel, perBone: number): PointLayout {
  const count = LANDMARK_COUNT + BONES.length * perBone;
  const targets = new Float32Array(count * 3);
  const pixels = new Float32Array(count * 2);
  const size = new Float32Array(count);
  const isLandmark = new Uint8Array(count);
  const order = new Float32Array(count);
  const source = new Uint8Array(count);
  const j = model.joints;
  let k = 0;
  for (let i = 0; i < LANDMARK_COUNT; i++, k++) {
    targets.set([j[i * 3]!, j[i * 3 + 1]!, j[i * 3 + 2]!], k * 3);
    size[k] = 1;
    isLandmark[k] = 1;
    source[k] = i;
  }
  for (const [a, b] of BONES) {
    for (let s = 1; s <= perBone; s++, k++) {
      const f = s / (perBone + 1);
      targets[k * 3] = j[a * 3]! + (j[b * 3]! - j[a * 3]!) * f;
      targets[k * 3 + 1] = j[a * 3 + 1]! + (j[b * 3 + 1]! - j[a * 3 + 1]!) * f;
      targets[k * 3 + 2] = j[a * 3 + 2]! + (j[b * 3 + 2]! - j[a * 3 + 2]!) * f;
      size[k] = 0.5;
      source[k] = a;
    }
  }
  // Sensor pixel assignment: a deterministic shuffle over a square grid big enough for every point.
  const grid = Math.ceil(Math.sqrt(count * 1.6));
  const cells = Array.from({ length: grid * grid }, (_, i) => i).sort((x, y) => hash01(x * 7 + 3) - hash01(y * 7 + 3));
  for (let i = 0; i < count; i++) {
    const cell = cells[i]!;
    pixels[i * 2] = ((cell % grid) + 0.5) / grid - 0.5;
    pixels[i * 2 + 1] = (Math.floor(cell / grid) + 0.5) / grid - 0.5;
  }
  let maxY = 0;
  for (let i = 0; i < count; i++) maxY = Math.max(maxY, targets[i * 3 + 1]!);
  for (let i = 0; i < count; i++) order[i] = Math.min(1, (targets[i * 3 + 1]! / (maxY || 1)) * 0.8 + hash01(i + 101) * 0.2);
  return { count, targets, pixels, size, isLandmark, order, source };
}
