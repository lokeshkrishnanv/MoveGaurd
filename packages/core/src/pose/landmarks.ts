/**
 * BlazePose / MediaPipe Pose Landmarker 33-point topology.
 * Indices match the order of `PoseLandmarkerResult.landmarks[i]`.
 * Left/right are anatomical (the person's left), as labelled by the model on a raw (non-mirrored) frame.
 */
import type { Side } from '../types';

export const LANDMARK_COUNT = 33 as const;

export const LANDMARK = {
  NOSE: 0,
  LEFT_EYE_INNER: 1,
  LEFT_EYE: 2,
  LEFT_EYE_OUTER: 3,
  RIGHT_EYE_INNER: 4,
  RIGHT_EYE: 5,
  RIGHT_EYE_OUTER: 6,
  LEFT_EAR: 7,
  RIGHT_EAR: 8,
  MOUTH_LEFT: 9,
  MOUTH_RIGHT: 10,
  LEFT_SHOULDER: 11,
  RIGHT_SHOULDER: 12,
  LEFT_ELBOW: 13,
  RIGHT_ELBOW: 14,
  LEFT_WRIST: 15,
  RIGHT_WRIST: 16,
  LEFT_PINKY: 17,
  RIGHT_PINKY: 18,
  LEFT_INDEX: 19,
  RIGHT_INDEX: 20,
  LEFT_THUMB: 21,
  RIGHT_THUMB: 22,
  LEFT_HIP: 23,
  RIGHT_HIP: 24,
  LEFT_KNEE: 25,
  RIGHT_KNEE: 26,
  LEFT_ANKLE: 27,
  RIGHT_ANKLE: 28,
  LEFT_HEEL: 29,
  RIGHT_HEEL: 30,
  LEFT_FOOT_INDEX: 31,
  RIGHT_FOOT_INDEX: 32,
} as const;

export type LandmarkName = keyof typeof LANDMARK;

export const LANDMARK_NAMES: readonly string[] = [
  'nose',
  'left_eye_inner',
  'left_eye',
  'left_eye_outer',
  'right_eye_inner',
  'right_eye',
  'right_eye_outer',
  'left_ear',
  'right_ear',
  'mouth_left',
  'mouth_right',
  'left_shoulder',
  'right_shoulder',
  'left_elbow',
  'right_elbow',
  'left_wrist',
  'right_wrist',
  'left_pinky',
  'right_pinky',
  'left_index',
  'right_index',
  'left_thumb',
  'right_thumb',
  'left_hip',
  'right_hip',
  'left_knee',
  'right_knee',
  'left_ankle',
  'right_ankle',
  'left_heel',
  'right_heel',
  'left_foot_index',
  'right_foot_index',
];

/** Human-readable labels for UI */
export const LANDMARK_LABELS: readonly string[] = LANDMARK_NAMES.map((n) =>
  n
    .split('_')
    .map((w, i) => (i === 0 ? w[0]!.toUpperCase() + w.slice(1) : w))
    .join(' '),
);

/** Skeleton edges (same set as MediaPipe POSE_CONNECTIONS) */
export const POSE_CONNECTIONS: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10],
  [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [24, 26], [25, 27], [26, 28], [27, 29], [28, 30], [29, 31], [30, 32], [27, 31], [28, 32],
];

/** Neighbour lists derived from POSE_CONNECTIONS (used by glitch detection) */
export const LANDMARK_NEIGHBOURS: readonly (readonly number[])[] = (() => {
  const n: number[][] = Array.from({ length: LANDMARK_COUNT }, () => []);
  for (const [a, b] of POSE_CONNECTIONS) {
    n[a]!.push(b);
    n[b]!.push(a);
  }
  return n;
})();

export const LOWER_LIMB: readonly number[] = [23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
export const TRUNK: readonly number[] = [11, 12, 23, 24];
export const REQUIRED_FOR_ANALYSIS: readonly number[] = [11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
export const FULL_BODY_GATE: readonly number[] = [0, 11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];

export const BODY_REGIONS = {
  head: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
  shoulders: [11, 12],
  arms: [13, 14, 15, 16, 17, 18, 19, 20, 21, 22],
  hips: [23, 24],
  knees: [25, 26],
  ankles: [27, 28],
  feet: [29, 30, 31, 32],
} as const;

/** Per-side joint indices for the lower limb and arm chains */
export const SIDE_LANDMARKS: Readonly<
  Record<Side, { shoulder: number; elbow: number; wrist: number; hip: number; knee: number; ankle: number; heel: number; footIndex: number; ear: number }>
> = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, footIndex: 31, ear: 7 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, footIndex: 32, ear: 8 },
};

/** Pairs of mirrored landmarks (left index, right index) */
export const SIDE_PAIRS: readonly (readonly [number, number])[] = [
  [1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22],
  [23, 24], [25, 26], [27, 28], [29, 30], [31, 32],
];

/** Which side a landmark belongs to, or null for midline landmarks (nose) */
export function landmarkSide(index: number): Side | null {
  if (index === 0) return null;
  const name = LANDMARK_NAMES[index];
  if (!name) return null;
  if (name.startsWith('left') || name === 'mouth_left') return 'left';
  if (name.startsWith('right') || name === 'mouth_right') return 'right';
  return null;
}

/** Flatten 33 landmarks to 132 numbers (x, y, z, visibility) */
export function packLandmarks(lms: readonly { x: number; y: number; z: number; visibility: number }[]): number[] {
  const out = new Array<number>(LANDMARK_COUNT * 4);
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    const l = lms[i]!;
    out[i * 4] = l.x;
    out[i * 4 + 1] = l.y;
    out[i * 4 + 2] = l.z;
    out[i * 4 + 3] = l.visibility;
  }
  return out;
}

/** Inverse of packLandmarks */
export function unpackLandmarks(flat: readonly number[]): { x: number; y: number; z: number; visibility: number }[] {
  const out: { x: number; y: number; z: number; visibility: number }[] = [];
  for (let i = 0; i < LANDMARK_COUNT; i++) {
    out.push({ x: flat[i * 4]!, y: flat[i * 4 + 1]!, z: flat[i * 4 + 2]!, visibility: flat[i * 4 + 3]! });
  }
  return out;
}
