/**
 * Per-sample geometry series on the 30 Hz grid (ANALYSIS_SPEC §1, §7). Pixel space for 2D geometry, world
 * landmarks for 3D knee flexion. Every function returns NaN where an input is missing.
 */
import type { Side } from '../types';
import { SIDE_LANDMARKS } from '../pose/landmarks';
import type { AnalysisGrid } from './preprocess';
import { type Series, nanSeries } from './signal';

const RAD2DEG = 180 / Math.PI;

export const otherSide = (s: Side): Side => (s === 'left' ? 'right' : 'left');

/** Element-wise mean of two series. */
export function midSeries(a: Series, b: Series): Series {
  const out = new Float64Array(a.length);
  for (let k = 0; k < a.length; k++) out[k] = (a[k]! + b[k]!) / 2;
  return out;
}

/** Pixel mid-hip, mid-shoulder, mid-ankle and mid-ear trajectories. */
export interface MidPoints {
  hipX: Series;
  hipY: Series;
  shoulderX: Series;
  shoulderY: Series;
  ankleX: Series;
  ankleY: Series;
  earX: Series;
}

export function midPoints(g: AnalysisGrid): MidPoints {
  return {
    hipX: midSeries(g.X[23]!, g.X[24]!),
    hipY: midSeries(g.Y[23]!, g.Y[24]!),
    shoulderX: midSeries(g.X[11]!, g.X[12]!),
    shoulderY: midSeries(g.Y[11]!, g.Y[12]!),
    ankleX: midSeries(g.X[27]!, g.X[28]!),
    ankleY: midSeries(g.Y[27]!, g.Y[28]!),
    earX: midSeries(g.X[7]!, g.X[8]!),
  };
}

/**
 * Signed frontal-plane knee-in geometry for one side at sample k: the angle between thigh (K−H) and shank (A−K)
 * vectors, signed by the knee's perpendicular offset from line H→A dotted with the medial direction (this hip →
 * other hip). Also returns the signed offset / |A − H| (knee_medial_offset).
 */
export function kneeInAt(g: AnalysisGrid, side: Side, k: number): { angle: number; offset: number } {
  const s = SIDE_LANDMARKS[side];
  const o = SIDE_LANDMARKS[otherSide(side)];
  const hx = g.X[s.hip]![k]!, hy = g.Y[s.hip]![k]!;
  const kx = g.X[s.knee]![k]!, ky = g.Y[s.knee]![k]!;
  const ax = g.X[s.ankle]![k]!, ay = g.Y[s.ankle]![k]!;
  const ox = g.X[o.hip]![k]!, oy = g.Y[o.hip]![k]!;
  const tx = kx - hx, ty = ky - hy;
  const ux = ax - kx, uy = ay - ky;
  const lt = Math.hypot(tx, ty), lu = Math.hypot(ux, uy);
  const ex = ax - hx, ey = ay - hy;
  const le2 = ex * ex + ey * ey;
  if (!(lt > 0 && lu > 0 && le2 > 0) || !Number.isFinite(ox + oy)) return { angle: Number.NaN, offset: Number.NaN };
  const c = Math.max(-1, Math.min(1, (tx * ux + ty * uy) / (lt * lu)));
  const theta = Math.acos(c) * RAD2DEG;
  const proj = (tx * ex + ty * ey) / le2;
  const px = tx - proj * ex, py = ty - proj * ey;
  const sign = Math.sign(px * (ox - hx) + py * (oy - hy));
  return { angle: sign * theta, offset: (sign * Math.hypot(px, py)) / Math.sqrt(le2) };
}

export function kneeInSeries(g: AnalysisGrid, side: Side): Series {
  const out = nanSeries(g.n);
  for (let k = 0; k < g.n; k++) out[k] = kneeInAt(g, side, k).angle;
  return out;
}

/**
 * Knee flexion `180 − angle(H − K, A − K)`: world landmarks (3D) or, for the 2D fallback, pixel landmarks.
 */
export function kneeFlexionSeries(g: AnalysisGrid, side: Side, method: '3d' | '2d'): Series {
  const s = SIDE_LANDMARKS[side];
  const out = nanSeries(g.n);
  for (let k = 0; k < g.n; k++) {
    let ax: number, ay: number, az: number, bx: number, by: number, bz: number;
    if (method === '3d') {
      ax = g.WX[s.hip]![k]! - g.WX[s.knee]![k]!;
      ay = g.WY[s.hip]![k]! - g.WY[s.knee]![k]!;
      az = g.WZ[s.hip]![k]! - g.WZ[s.knee]![k]!;
      bx = g.WX[s.ankle]![k]! - g.WX[s.knee]![k]!;
      by = g.WY[s.ankle]![k]! - g.WY[s.knee]![k]!;
      bz = g.WZ[s.ankle]![k]! - g.WZ[s.knee]![k]!;
    } else {
      ax = g.X[s.hip]![k]! - g.X[s.knee]![k]!;
      ay = g.Y[s.hip]![k]! - g.Y[s.knee]![k]!;
      bx = g.X[s.ankle]![k]! - g.X[s.knee]![k]!;
      by = g.Y[s.ankle]![k]! - g.Y[s.knee]![k]!;
      az = 0;
      bz = 0;
    }
    const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz);
    if (!(la > 0 && lb > 0)) continue;
    const c = Math.max(-1, Math.min(1, (ax * bx + ay * by + az * bz) / (la * lb)));
    out[k] = 180 - Math.acos(c) * RAD2DEG;
  }
  return out;
}

/** Unsigned angle (deg) between midHip→midShoulder and the image vertical (up). */
export function trunkLeanSeries(m: MidPoints): Series {
  const out = nanSeries(m.hipX.length);
  for (let k = 0; k < out.length; k++) {
    const vx = m.shoulderX[k]! - m.hipX[k]!, vy = m.shoulderY[k]! - m.hipY[k]!;
    const len = Math.hypot(vx, vy);
    if (!(len > 0)) continue;
    out[k] = Math.acos(Math.max(-1, Math.min(1, -vy / len))) * RAD2DEG;
  }
  return out;
}

/** Trunk lean signed by the running direction: positive when the shoulders are ahead of the hips. */
export function signedForwardLeanSeries(m: MidPoints, dir: number): Series {
  const lean = trunkLeanSeries(m);
  for (let k = 0; k < lean.length; k++) lean[k] = lean[k]! * Math.sign(dir * (m.shoulderX[k]! - m.hipX[k]!));
  return lean;
}

/** Hip-line angle to horizontal (deg) for a stance side, positive when the free-side hip is lower in the image. */
export function pelvicDropSeries(g: AnalysisGrid, stance: Side): Series {
  const st = SIDE_LANDMARKS[stance].hip;
  const fr = SIDE_LANDMARKS[otherSide(stance)].hip;
  const out = nanSeries(g.n);
  for (let k = 0; k < g.n; k++) {
    const dx = Math.abs(g.X[fr]![k]! - g.X[st]![k]!);
    const dy = g.Y[fr]![k]! - g.Y[st]![k]!;
    if (!Number.isFinite(dx + dy) || (dx === 0 && dy === 0)) continue;
    out[k] = Math.atan2(dy, dx) * RAD2DEG;
  }
  return out;
}
