/**
 * Measurement-overlay geometry (analysis mode): thin round segments, arcs and angle wedges that are
 * updated in place every frame without allocation. Round tubes stay visible from every yaw.
 */
import * as THREE from 'three';

/** Unit cylinder along +y (radius 1, height 1, centred): scaled/rotated per segment. */
export const UNIT_CYLINDER = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
/** Unit cone along +y (base radius 1, height 1, centred). */
export const UNIT_CONE = new THREE.ConeGeometry(1, 1, 18, 1, false);
export const UNIT_SPHERE = new THREE.SphereGeometry(1, 20, 14);
/** Low-poly marker sphere for 'low' quality (markers are a few pixels wide there). */
export const UNIT_SPHERE_LOW = new THREE.SphereGeometry(1, 12, 8);

const UP = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();

/** Place a unit cylinder/cone between a and b with the given radius. */
export function placeSegment(obj: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, radius: number): void {
  _d.subVectors(b, a);
  const len = _d.length();
  obj.position.addVectors(a, b).multiplyScalar(0.5);
  if (len > 1e-9) obj.quaternion.setFromUnitVectors(UP, _d.divideScalar(len));
  obj.scale.set(radius, Math.max(len, 1e-6), radius);
}

/** A round tube along a circular arc; `update` rewrites the vertices in place. */
export class ArcTubeGeometry extends THREE.BufferGeometry {
  readonly segments: number;
  readonly radial: number;
  constructor(segments = 48, radial = 6) {
    super();
    this.segments = segments;
    this.radial = radial;
    const count = (segments + 1) * radial;
    this.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    this.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const idx: number[] = [];
    for (let i = 0; i < segments; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * radial + j, b = i * radial + ((j + 1) % radial);
        const c = a + radial, d = b + radial;
        idx.push(a, c, d, a, d, b);
      }
    }
    this.setIndex(idx);
    this.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  }

  /** Arc around `centre` in the plane (u, v) (orthonormal), from angle a0 to a1 (radians, u toward v). */
  update(centre: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, radius: number, a0: number, a1: number, tube: number): void {
    const P = this.attributes.position as THREE.BufferAttribute;
    const N = this.attributes.normal as THREE.BufferAttribute;
    const pa = P.array as Float32Array, na = N.array as Float32Array;
    const wx = u.y * v.z - u.z * v.y, wy = u.z * v.x - u.x * v.z, wz = u.x * v.y - u.y * v.x;
    for (let i = 0; i <= this.segments; i++) {
      const a = a0 + ((a1 - a0) * i) / this.segments;
      const ca = Math.cos(a), sa = Math.sin(a);
      const rx = u.x * ca + v.x * sa, ry = u.y * ca + v.y * sa, rz = u.z * ca + v.z * sa;
      for (let j = 0; j < this.radial; j++) {
        const t = (j / this.radial) * Math.PI * 2;
        const ct = Math.cos(t), st = Math.sin(t);
        const nx = rx * ct + wx * st, ny = ry * ct + wy * st, nz = rz * ct + wz * st;
        const o = (i * this.radial + j) * 3;
        pa[o] = centre.x + rx * radius + nx * tube;
        pa[o + 1] = centre.y + ry * radius + ny * tube;
        pa[o + 2] = centre.z + rz * radius + nz * tube;
        na[o] = nx;
        na[o + 1] = ny;
        na[o + 2] = nz;
      }
    }
    P.needsUpdate = true;
    N.needsUpdate = true;
  }
}

/** A flat annular sector (angle wedge fill), double-sided material expected. */
export class SectorGeometry extends THREE.BufferGeometry {
  readonly segments: number;
  constructor(segments = 40) {
    super();
    this.segments = segments;
    const count = (segments + 1) * 2;
    this.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    const idx: number[] = [];
    for (let i = 0; i < segments; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 3, a, a + 3, a + 1);
    }
    this.setIndex(idx);
    this.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  }

  update(centre: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, inner: number, outer: number, a0: number, a1: number): void {
    const P = this.attributes.position as THREE.BufferAttribute;
    const pa = P.array as Float32Array;
    for (let i = 0; i <= this.segments; i++) {
      const a = a0 + ((a1 - a0) * i) / this.segments;
      const ca = Math.cos(a), sa = Math.sin(a);
      const rx = u.x * ca + v.x * sa, ry = u.y * ca + v.y * sa, rz = u.z * ca + v.z * sa;
      const o = i * 6;
      pa[o] = centre.x + rx * inner;
      pa[o + 1] = centre.y + ry * inner;
      pa[o + 2] = centre.z + rz * inner;
      pa[o + 3] = centre.x + rx * outer;
      pa[o + 4] = centre.y + ry * outer;
      pa[o + 5] = centre.z + rz * outer;
    }
    P.needsUpdate = true;
  }
}

/**
 * Signed angle from a to b around the axis n (all unit-ish vectors), in radians.
 */
export function signedAngle(a: THREE.Vector3, b: THREE.Vector3, n: THREE.Vector3): number {
  const cx = a.y * b.z - a.z * b.y, cy = a.z * b.x - a.x * b.z, cz = a.x * b.y - a.y * b.x;
  return Math.atan2(cx * n.x + cy * n.y + cz * n.z, a.dot(b));
}

/** Flat glyph outlines (no fonts needed): 'L' and 'R' on a 1 x 1.4 em box, origin bottom-left. */
export function glyphShape(ch: 'L' | 'R', stroke = 0.22): THREE.Shape[] {
  const s = stroke;
  if (ch === 'L') {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    sh.lineTo(0.78, 0);
    sh.lineTo(0.78, s);
    sh.lineTo(s, s);
    sh.lineTo(s, 1.4);
    sh.lineTo(0, 1.4);
    sh.closePath();
    return [sh];
  }
  // R: stem, bowl (ring segment) and leg.
  const stem = new THREE.Shape();
  stem.moveTo(0, 0);
  stem.lineTo(s, 0);
  stem.lineTo(s, 1.4);
  stem.lineTo(0, 1.4);
  stem.closePath();
  const bowlTop = 1.4, bowlBottom = 0.62;
  const r = (bowlTop - bowlBottom) / 2;
  const cx = 0.86 - r, cy = bowlBottom + r;
  const bowl = new THREE.Shape();
  bowl.moveTo(s * 0.5, bowlTop);
  bowl.lineTo(cx, bowlTop);
  bowl.absarc(cx, cy, r, Math.PI / 2, -Math.PI / 2, true);
  bowl.lineTo(s * 0.5, bowlBottom);
  bowl.lineTo(s * 0.5, bowlBottom + s);
  bowl.lineTo(cx, bowlBottom + s);
  bowl.absarc(cx, cy, r - s, -Math.PI / 2, Math.PI / 2, false);
  bowl.lineTo(s * 0.5, bowlTop - s);
  bowl.closePath();
  const leg = new THREE.Shape();
  leg.moveTo(0.36, bowlBottom + 0.02);
  leg.lineTo(0.36 + s * 1.05, bowlBottom + 0.02);
  leg.lineTo(0.9, 0);
  leg.lineTo(0.9 - s * 1.1, 0);
  leg.closePath();
  return [stem, bowl, leg];
}
