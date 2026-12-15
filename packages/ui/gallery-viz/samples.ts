/**
 * SAMPLE DATA FOR THE DEV GALLERY ONLY. Never exported from @moveguard/ui and never shown to users.
 * Numbers and poses are invented to exercise the components (gaps, bands, both sides, low visibility).
 */
import { LANDMARK, packLandmarks, type Landmark } from '@moveguard/core';
import type { BaselineCompareItem, TrendSeries } from '../src/charts';
import type { PoseAnnotation, PoseReplayKeyFrame } from '../src/pose';

// ───────────────────────────── Charts ─────────────────────────────

export const riskTrend: TrendSeries[] = [
  {
    id: 'score',
    label: 'Risk score',
    tone: 'primary',
    points: [
      { date: '2026-07-06', value: 58 },
      { date: '2026-07-27', value: 52 },
      { date: '2026-08-17', value: null, note: 'Retake needed' },
      { date: '2026-08-31', value: 47 },
      { date: '2026-09-21', value: 41 },
      { date: '2026-10-12', value: 44 },
      { date: '2026-11-09', value: 36 },
    ],
  },
];

export const kneeTrend: TrendSeries[] = [
  {
    id: 'left',
    label: 'Left knee',
    tone: 'left',
    marker: 'circle',
    points: [
      { date: '2026-07-06', value: 14.2 },
      { date: '2026-07-27', value: 12.8 },
      { date: '2026-08-17', value: null, note: 'Feet out of frame' },
      { date: '2026-08-31', value: 11.0 },
      { date: '2026-09-21', value: 9.6 },
      { date: '2026-10-12', value: 10.1 },
      { date: '2026-11-09', value: 8.4 },
    ],
  },
  {
    id: 'right',
    label: 'Right knee',
    tone: 'right',
    marker: 'square',
    dashed: true,
    points: [
      { date: '2026-07-06', value: 6.1 },
      { date: '2026-07-27', value: 5.8 },
      { date: '2026-08-17', value: 6.3 },
      { date: '2026-08-31', value: null },
      { date: '2026-09-21', value: 5.2 },
      { date: '2026-10-12', value: 5.5 },
      { date: '2026-11-09', value: 4.9 },
    ],
  },
];

export const emptyTrend: TrendSeries[] = [{ id: 'none', label: 'Cadence', points: [] }];

export const baselineItems: BaselineCompareItem[] = [
  { id: 'kin-l', label: 'Knee-in angle at landing', side: 'left', baseline: 14.2, current: 8.4, unit: '°', direction: 'improved' },
  { id: 'kin-r', label: 'Knee-in angle at landing', side: 'right', baseline: 6.1, current: 4.9, unit: '°', direction: 'stable' },
  { id: 'trunk', label: 'Trunk lateral lean', baseline: 5.2, current: 7.9, unit: '°', direction: 'worsened' },
  {
    id: 'stab',
    label: 'Time to stabilise',
    baseline: 0.82,
    current: 0.61,
    formatValue: (v) => `${v.toFixed(2)} s`,
    direction: 'improved',
  },
  { id: 'depth', label: 'Squat depth', baseline: null, current: 0.71, formatValue: (v) => `${v.toFixed(2)} LL` },
];

export const sparkScores = [58, 52, null, 47, 41, 44, 36];
export const sparkCadence = [158, 161, 163, 162, 166, 168];

// ───────────────────────────── Poses ─────────────────────────────

/** Deterministic PRNG so screenshots are stable. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FRONTAL_VIDEO = { width: 720, height: 960, mirrored: false };
export const SAGITTAL_VIDEO = { width: 720, height: 960, mirrored: false };

interface FrontalParams {
  /** 0 standing … 1 bottom of the squat */
  depth: number;
  /** medial knee shift in normalised x units (person's left knee appears on the image's right) */
  valgusL?: number;
  valgusR?: number;
  shift?: number;
  visibility?: (index: number) => number;
}

/** Frontal view, person facing the camera. Raw (non-mirrored) frame: the person's left is at larger x. */
export function frontalPose({ depth: d, valgusL = 0, valgusR = 0, shift = 0, visibility }: FrontalParams): Landmark[] {
  const cx = 0.5 + shift;
  const headY = 0.155 + 0.115 * d;
  const shoulderY = 0.275 + 0.12 * d;
  const hipY = 0.535 + 0.13 * d;
  const kneeY = 0.715 + 0.03 * d;
  const ankleY = 0.88;
  const shoulderHalf = 0.088;
  const hipHalf = 0.058;
  const kneeHalf = 0.064;
  const ankleHalf = 0.07;
  const elbowY = 0.41 + 0.09 * d;
  const wristY = 0.535 + 0.07 * d;
  const elbowHalf = 0.112;
  const wristHalf = 0.122 + 0.004 * d;
  const p: [number, number][] = [];
  p[LANDMARK.NOSE] = [cx, headY];
  p[LANDMARK.LEFT_EYE_INNER] = [cx + 0.011, headY - 0.013];
  p[LANDMARK.LEFT_EYE] = [cx + 0.019, headY - 0.014];
  p[LANDMARK.LEFT_EYE_OUTER] = [cx + 0.027, headY - 0.013];
  p[LANDMARK.RIGHT_EYE_INNER] = [cx - 0.011, headY - 0.013];
  p[LANDMARK.RIGHT_EYE] = [cx - 0.019, headY - 0.014];
  p[LANDMARK.RIGHT_EYE_OUTER] = [cx - 0.027, headY - 0.013];
  p[LANDMARK.LEFT_EAR] = [cx + 0.04, headY - 0.006];
  p[LANDMARK.RIGHT_EAR] = [cx - 0.04, headY - 0.006];
  p[LANDMARK.MOUTH_LEFT] = [cx + 0.014, headY + 0.019];
  p[LANDMARK.MOUTH_RIGHT] = [cx - 0.014, headY + 0.019];
  p[LANDMARK.LEFT_SHOULDER] = [cx + shoulderHalf, shoulderY];
  p[LANDMARK.RIGHT_SHOULDER] = [cx - shoulderHalf, shoulderY];
  p[LANDMARK.LEFT_ELBOW] = [cx + elbowHalf, elbowY];
  p[LANDMARK.RIGHT_ELBOW] = [cx - elbowHalf, elbowY];
  p[LANDMARK.LEFT_WRIST] = [cx + wristHalf, wristY];
  p[LANDMARK.RIGHT_WRIST] = [cx - wristHalf, wristY];
  p[LANDMARK.LEFT_PINKY] = [cx + wristHalf + 0.006, wristY + 0.028];
  p[LANDMARK.RIGHT_PINKY] = [cx - wristHalf - 0.006, wristY + 0.028];
  p[LANDMARK.LEFT_INDEX] = [cx + wristHalf - 0.004, wristY + 0.033];
  p[LANDMARK.RIGHT_INDEX] = [cx - wristHalf + 0.004, wristY + 0.033];
  p[LANDMARK.LEFT_THUMB] = [cx + wristHalf - 0.01, wristY + 0.018];
  p[LANDMARK.RIGHT_THUMB] = [cx - wristHalf + 0.01, wristY + 0.018];
  p[LANDMARK.LEFT_HIP] = [cx + hipHalf, hipY];
  p[LANDMARK.RIGHT_HIP] = [cx - hipHalf, hipY];
  p[LANDMARK.LEFT_KNEE] = [cx + kneeHalf - valgusL * d, kneeY];
  p[LANDMARK.RIGHT_KNEE] = [cx - kneeHalf + valgusR * d, kneeY];
  p[LANDMARK.LEFT_ANKLE] = [cx + ankleHalf, ankleY];
  p[LANDMARK.RIGHT_ANKLE] = [cx - ankleHalf, ankleY];
  p[LANDMARK.LEFT_HEEL] = [cx + ankleHalf - 0.006, ankleY + 0.024];
  p[LANDMARK.RIGHT_HEEL] = [cx - ankleHalf + 0.006, ankleY + 0.024];
  p[LANDMARK.LEFT_FOOT_INDEX] = [cx + ankleHalf + 0.018, ankleY + 0.036];
  p[LANDMARK.RIGHT_FOOT_INDEX] = [cx - ankleHalf - 0.018, ankleY + 0.036];
  return p.map(([x, y], i) => ({ x, y, z: 0, visibility: visibility ? visibility(i) : 0.98 }));
}

/** Side view facing image-right; the near side is the person's left, the far side is faint. */
export function sagittalPose(depth: number): Landmark[] {
  const W = SAGITTAL_VIDEO.width;
  const H = SAGITTAL_VIDEO.height;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const shankTilt = rad(34 * depth);
  const kneeFlex = rad(104 * depth);
  const thighFromVertical = kneeFlex - shankTilt;
  const trunkLean = rad(8 + 30 * depth);
  const shoulderFlex = rad(18 + 52 * depth);
  const A: [number, number] = [330, 842];
  const K: [number, number] = [A[0] + 212 * Math.sin(shankTilt), A[1] - 212 * Math.cos(shankTilt)];
  const Hp: [number, number] = [K[0] - 222 * Math.sin(thighFromVertical), K[1] - 222 * Math.cos(thighFromVertical)];
  const S: [number, number] = [Hp[0] + 286 * Math.sin(trunkLean), Hp[1] - 286 * Math.cos(trunkLean)];
  const E: [number, number] = [S[0] + 72 * Math.sin(trunkLean) + 8, S[1] - 72 * Math.cos(trunkLean)];
  const N: [number, number] = [E[0] + 30, E[1] + 8];
  const El: [number, number] = [S[0] + 150 * Math.sin(shoulderFlex), S[1] + 150 * Math.cos(shoulderFlex)];
  const Wr: [number, number] = [El[0] + 138 * Math.sin(shoulderFlex + rad(12)), El[1] + 138 * Math.cos(shoulderFlex + rad(12))];
  const near: Record<string, [number, number]> = {
    shoulder: S,
    elbow: El,
    wrist: Wr,
    hip: Hp,
    knee: K,
    ankle: A,
    heel: [A[0] - 26, A[1] + 22],
    toe: [A[0] + 72, A[1] + 30],
  };
  const far = (pt: [number, number]): [number, number] => [pt[0] - 10, pt[1] - 5];
  const p: [number, number, number][] = [];
  const set = (i: number, pt: [number, number], v: number) => {
    p[i] = [pt[0] / W, pt[1] / H, v];
  };
  set(LANDMARK.NOSE, N, 0.97);
  set(LANDMARK.LEFT_EYE_INNER, [N[0] - 10, N[1] - 14], 0.95);
  set(LANDMARK.LEFT_EYE, [N[0] - 14, N[1] - 15], 0.95);
  set(LANDMARK.LEFT_EYE_OUTER, [N[0] - 19, N[1] - 14], 0.94);
  set(LANDMARK.RIGHT_EYE_INNER, [N[0] - 6, N[1] - 15], 0.4);
  set(LANDMARK.RIGHT_EYE, [N[0] - 9, N[1] - 16], 0.38);
  set(LANDMARK.RIGHT_EYE_OUTER, [N[0] - 12, N[1] - 15], 0.36);
  set(LANDMARK.LEFT_EAR, E, 0.95);
  set(LANDMARK.RIGHT_EAR, far(E), 0.3);
  set(LANDMARK.MOUTH_LEFT, [N[0] - 10, N[1] + 16], 0.94);
  set(LANDMARK.MOUTH_RIGHT, [N[0] - 4, N[1] + 15], 0.42);
  const sides: [Record<string, number>, (pt: [number, number]) => [number, number], number][] = [
    [
      { shoulder: 11, elbow: 13, wrist: 15, hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31, pinky: 17, index: 19, thumb: 21 },
      (pt) => pt,
      0.97,
    ],
    [
      { shoulder: 12, elbow: 14, wrist: 16, hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32, pinky: 18, index: 20, thumb: 22 },
      far,
      0.34,
    ],
  ];
  for (const [ids, place, v] of sides) {
    for (const key of ['shoulder', 'elbow', 'wrist', 'hip', 'knee', 'ankle', 'heel', 'toe'] as const) {
      set(ids[key], place(near[key]), key === 'shoulder' || key === 'hip' ? Math.max(v, 0.62) : v);
    }
    const wr = place(Wr);
    set(ids.pinky, [wr[0] + 14, wr[1] + 18], v * 0.9);
    set(ids.index, [wr[0] + 20, wr[1] + 12], v * 0.9);
    set(ids.thumb, [wr[0] + 12, wr[1] + 4], v * 0.9);
  }
  return p.map(([x, y, visibility]) => ({ x, y, z: 0, visibility }));
}

/** Signed 2D knee-in angle in degrees (docs/ANALYSIS_SPEC.md definition), computed in pixel space. */
export function kneeInAngle(lms: readonly Landmark[], side: 'left' | 'right', video = FRONTAL_VIDEO): number {
  const ids = side === 'left' ? [23, 25, 27] : [24, 26, 28];
  const other = side === 'left' ? 24 : 23;
  const px = (i: number) => [lms[i].x * video.width, lms[i].y * video.height] as const;
  const [H, K, A] = ids.map(px);
  const O = px(other);
  const u = [K[0] - H[0], K[1] - H[1]];
  const w = [A[0] - K[0], A[1] - K[1]];
  const cos = (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(u[0], u[1]) * Math.hypot(w[0], w[1]));
  const theta = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  // offset of the knee from line H→A, dotted with the medial direction (toward the other hip)
  const ha = [A[0] - H[0], A[1] - H[1]];
  const t = ((K[0] - H[0]) * ha[0] + (K[1] - H[1]) * ha[1]) / (ha[0] * ha[0] + ha[1] * ha[1]);
  const foot = [H[0] + ha[0] * t, H[1] + ha[1] * t];
  const medial = [O[0] - H[0], O[1] - H[1]];
  const sign = Math.sign((K[0] - foot[0]) * medial[0] + (K[1] - foot[1]) * medial[1]) || 1;
  return theta * sign;
}

export interface SampleReplay {
  fps: number;
  t: number[];
  landmarks: (number[] | null)[];
  keyFrames: PoseReplayKeyFrame[];
  video: typeof FRONTAL_VIDEO;
}

/** Three squat reps with fatigue drift on the left knee and a short tracking dropout. */
export function sampleSquatReplay(): SampleReplay {
  const fps = 30;
  const rand = mulberry32(7);
  const repSec = 1.5;
  const pauseSec = 0.45;
  const reps = 3;
  const total = Math.round((reps * (repSec + pauseSec) + pauseSec) * fps);
  const t: number[] = [];
  const landmarks: (number[] | null)[] = [];
  const keyFrames: PoseReplayKeyFrame[] = [];
  const valgusByRep = [0.008, 0.012, 0.017];
  for (let i = 0; i < total; i++) {
    const time = i / fps;
    t.push(Math.round(time * 1000));
    const cycle = time - pauseSec;
    const rep = Math.floor(cycle / (repSec + pauseSec));
    const inRep = cycle - rep * (repSec + pauseSec);
    let depth = 0;
    if (rep >= 0 && rep < reps && inRep >= 0 && inRep <= repSec) depth = Math.sin((Math.PI * inRep) / repSec) ** 2;
    if (rep >= 0 && rep < reps && Math.abs(inRep - repSec / 2) < 0.5 / fps) {
      keyFrames.push({ t: t[i], label: `Bottom, rep ${rep + 1}`, kind: 'bottom' });
      if (rep === reps - 1) keyFrames.push({ t: t[i], label: 'Peak knee-in', kind: 'peak_knee_in', side: 'left' });
    }
    // Simulated tracking dropout (person briefly occluded).
    if (i >= 71 && i <= 76) {
      landmarks.push(null);
      continue;
    }
    const wristDip = i > 95 && i < 120;
    const pose = frontalPose({
      depth,
      valgusL: valgusByRep[Math.max(0, Math.min(reps - 1, rep))],
      valgusR: 0.003,
      visibility: (idx) => (wristDip && (idx === 16 || idx === 18 || idx === 20 || idx === 22) ? 0.3 : 0.97),
    }).map((l) => ({ ...l, x: l.x + (rand() - 0.5) * 0.003, y: l.y + (rand() - 0.5) * 0.003 }));
    landmarks.push(packLandmarks(pose));
  }
  return { fps, t, landmarks, keyFrames, video: FRONTAL_VIDEO };
}

function unpack(frame: readonly number[]): Landmark[] {
  const out: Landmark[] = [];
  for (let i = 0; i < 33; i++) out.push({ x: frame[i * 4], y: frame[i * 4 + 1], z: frame[i * 4 + 2], visibility: frame[i * 4 + 3] });
  return out;
}

/** Frontal annotations: hip-to-ankle axis lines, knee-in readouts, orange ring past 8°. */
export function annotateFrontal(lms: readonly Landmark[] | readonly number[] | null): PoseAnnotation[] {
  if (!lms) return [];
  const pose = typeof lms[0] === 'number' ? unpack(lms as readonly number[]) : (lms as readonly Landmark[]);
  const left = kneeInAngle(pose, 'left');
  const right = kneeInAngle(pose, 'right');
  const flagged = left > 8;
  const list: PoseAnnotation[] = [
    // Hip-to-ankle axis: the knee's distance from this line shows the knee-in movement.
    { kind: 'line', points: [23, 27], extend: 14, tone: flagged ? 'highlight' : 'muted' },
    { kind: 'line', points: [24, 28], extend: 14, tone: right > 8 ? 'highlight' : 'muted' },
    { kind: 'label', landmark: 25, text: `L ${Math.round(left)}° in` },
    { kind: 'label', landmark: 26, text: `R ${Math.round(right)}° in` },
  ];
  if (flagged) list.push({ kind: 'highlight', landmarks: [25] });
  return list;
}
