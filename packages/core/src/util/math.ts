/** Small numeric helpers shared by live tracking, the quality gate and the synthetic rig. */

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Median of the finite values; NaN when there are none. Does not mutate the input. */
export function median(values: readonly number[]): number {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return Number.NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

/** Arithmetic mean of the finite values; NaN when there are none. */
export function mean(values: readonly number[]): number {
  let s = 0;
  let n = 0;
  for (const x of values) {
    if (Number.isFinite(x)) {
      s += x;
      n++;
    }
  }
  return n ? s / n : Number.NaN;
}

/** Smooth ease in/out on [0, 1] (cosine). */
export const easeInOut = (t: number): number => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1));

/** Classic smoothstep on [edge0, edge1]. */
export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 === edge0) return x < edge0 ? 0 : 1;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export const DEG2RAD = Math.PI / 180;

/**
 * Periodic cubic Hermite (Catmull-Rom style tangents) through keys `[phase, value]` with phases in [0, 1),
 * sorted ascending. Evaluated at `phase` (wrapped into [0, 1)).
 */
export function periodicSpline(keys: readonly (readonly [number, number])[], phase: number): number {
  const n = keys.length;
  if (n === 0) return 0;
  if (n === 1) return keys[0]![1];
  const u = phase - Math.floor(phase);
  const key = (i: number): [number, number] => {
    const w = Math.floor(i / n);
    const k = keys[((i % n) + n) % n]!;
    return [k[0] + w, k[1]];
  };
  let i = n - 1;
  for (let j = 0; j < n; j++) {
    if (keys[j]![0] > u) {
      i = j - 1;
      break;
    }
  }
  const p0 = key(i), p1 = key(i + 1);
  const pm = key(i - 1), pp = key(i + 2);
  let x = u;
  if (x < p0[0]) x += 1;
  const h = p1[0] - p0[0];
  const m0 = ((p1[1] - pm[1]) / (p1[0] - pm[0])) * h;
  const m1 = ((pp[1] - p0[1]) / (pp[0] - p0[0])) * h;
  const s = h > 0 ? (x - p0[0]) / h : 0;
  const s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p0[1] + (s3 - 2 * s2 + s) * m0 + (-2 * s3 + 3 * s2) * p1[1] + (s3 - s2) * m1;
}
