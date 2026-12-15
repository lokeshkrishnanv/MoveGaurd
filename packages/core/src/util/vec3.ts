/** Minimal immutable 3D vector helpers (rig kinematics and projection). */
export interface V3 {
  x: number;
  y: number;
  z: number;
}

export const v3 = (x: number, y: number, z: number): V3 => ({ x, y, z });
export const add3 = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub3v = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale3 = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot3v = (a: V3, b: V3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross3 = (a: V3, b: V3): V3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export const norm3 = (a: V3): number => Math.hypot(a.x, a.y, a.z);
export function normalize3(a: V3): V3 {
  const n = norm3(a);
  return n > 0 ? scale3(a, 1 / n) : { x: 0, y: 0, z: 0 };
}
/** a + b·s */
export const madd3 = (a: V3, b: V3, s: number): V3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dist3 = (a: V3, b: V3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Rotate `v` about the unit `axis` by `angleRad` (Rodrigues, right-hand rule). */
export function rotate3(v: V3, axis: V3, angleRad: number): V3 {
  if (angleRad === 0) return v;
  const c = Math.cos(angleRad);
  const s = Math.sin(angleRad);
  const k = axis;
  const kxv = cross3(k, v);
  const kdv = dot3v(k, v) * (1 - c);
  return {
    x: v.x * c + kxv.x * s + k.x * kdv,
    y: v.y * c + kxv.y * s + k.y * kdv,
    z: v.z * c + kxv.z * s + k.z * kdv,
  };
}

/** An orthonormal frame (three unit axes). */
export interface Frame3 {
  a: V3;
  b: V3;
  c: V3;
}

/** Rotate every axis of a frame about `axis`. */
export const rotateFrame = (f: Frame3, axis: V3, angleRad: number): Frame3 => ({
  a: rotate3(f.a, axis, angleRad),
  b: rotate3(f.b, axis, angleRad),
  c: rotate3(f.c, axis, angleRad),
});
