/** Small, allocation-light numeric helpers for the scroll-driven scene. Pure functions only. */

export type Vec3 = readonly [number, number, number];
export type Vec2 = readonly [number, number];

export const clamp = (v: number, lo = 0, hi = 1): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** 0 before `a`, 1 after `b`, linear in between (a < b). */
export const ramp = (p: number, a: number, b: number): number => clamp((p - a) / (b - a));

/** Hermite smoothstep of a ramp: C1 continuous, zero velocity at both ends. */
export const smooth = (p: number, a: number, b: number): number => {
  const t = ramp(p, a, b);
  return t * t * (3 - 2 * t);
};

/** Smoother (C2) variant used for longer moves. */
export const smoother = (p: number, a: number, b: number): number => {
  const t = ramp(p, a, b);
  return t * t * t * (t * (t * 6 - 15) + 10);
};

export const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * clamp(t)) - 1) / 2;

/** Fades in over [a, b] and out over [c, d] (a <= b <= c <= d). */
export const window4 = (p: number, a: number, b: number, c: number, d: number): number =>
  Math.min(smooth(p, a, b), 1 - smooth(p, c, d));

export const lerp3 = (a: Vec3, b: Vec3, t: number): [number, number, number] => [
  lerp(a[0], b[0], t),
  lerp(a[1], b[1], t),
  lerp(a[2], b[2], t),
];

export const add3 = (a: Vec3, b: Vec3): [number, number, number] => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub3 = (a: Vec3, b: Vec3): [number, number, number] => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale3 = (a: Vec3, s: number): [number, number, number] => [a[0] * s, a[1] * s, a[2] * s];
export const len3 = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
export const dist3 = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const norm3 = (a: Vec3): [number, number, number] => {
  const l = len3(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Uniform Catmull-Rom interpolation between p1 and p2 (t in [0, 1]); passes through every control point. */
export function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

export function catmullRom3(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, t: number): [number, number, number] {
  return [
    catmullRom(p0[0], p1[0], p2[0], p3[0], t),
    catmullRom(p0[1], p1[1], p2[1], p3[1], t),
    catmullRom(p0[2], p1[2], p2[2], p3[2], t),
  ];
}

/** Deterministic hash in [0, 1) for an integer (no Math.random: the scene must be a pure function). */
export function hash01(i: number): number {
  let x = (i | 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

/** Index of the keyframe segment containing p (keys sorted ascending by `p`). */
export function segmentOf(keys: readonly { p: number }[], p: number): { i: number; t: number } {
  const n = keys.length;
  if (n < 2 || p <= keys[0]!.p) return { i: 0, t: 0 };
  if (p >= keys[n - 1]!.p) return { i: Math.max(0, n - 2), t: 1 };
  let i = 0;
  while (i < n - 2 && p > keys[i + 1]!.p) i++;
  const a = keys[i]!.p;
  const b = keys[i + 1]!.p;
  return { i, t: b > a ? (p - a) / (b - a) : 1 };
}
