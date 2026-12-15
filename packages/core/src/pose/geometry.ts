/** Small vector helpers shared by analysis and quality code. */
export interface P2 { x: number; y: number }
export interface P3 { x: number; y: number; z: number }

export const sub2 = (a: P2, b: P2): P2 => ({ x: a.x - b.x, y: a.y - b.y });
export const dot2 = (a: P2, b: P2): number => a.x * b.x + a.y * b.y;
export const len2 = (a: P2): number => Math.hypot(a.x, a.y);
export const mid2 = (a: P2, b: P2): P2 => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const sub3 = (a: P3, b: P3): P3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const dot3 = (a: P3, b: P3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const len3 = (a: P3): number => Math.hypot(a.x, a.y, a.z);
export const RAD2DEG = 180 / Math.PI;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Angle between two vectors in degrees (0..180). NaN if either has zero length. */
export function angleBetween2(a: P2, b: P2): number {
  const la = len2(a), lb = len2(b);
  if (la === 0 || lb === 0) return Number.NaN;
  const c = Math.max(-1, Math.min(1, dot2(a, b) / (la * lb)));
  return Math.acos(c) * RAD2DEG;
}

/** Angle between two 3D vectors in degrees (0..180). NaN if either has zero length. */
export function angleBetween3(a: P3, b: P3): number {
  const la = len3(a), lb = len3(b);
  if (la === 0 || lb === 0) return Number.NaN;
  const c = Math.max(-1, Math.min(1, dot3(a, b) / (la * lb)));
  return Math.acos(c) * RAD2DEG;
}
