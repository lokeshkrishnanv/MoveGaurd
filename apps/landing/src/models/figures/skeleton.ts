import * as THREE from 'three';
import { LANDMARK as L, POSE_CONNECTIONS } from '@moveguard/core';
import { createHeadFrame, headFrame, type BodyPoints } from './body';
import type { FigureGeometry, SegmentKey } from './geometry';

/**
 * Turns 33 posed landmarks into segment transforms (pure three.js math, no allocation per frame).
 * Long bones are placed from landmark pairs (origin, orientation, length); the skull, thorax and
 * pelvis from local frames built from several landmarks.
 */
export interface PlacedSegment {
  key: SegmentKey;
  matrix: THREE.Matrix4;
}

/** Paired long bones, in instance order [left, right]. */
export const LIMBS = ['humerus', 'forearm', 'hand', 'femur', 'tibia', 'foot'] as const;
export type LimbKey = (typeof LIMBS)[number];

/** Joint spheres: landmark and radius (m). */
export const JOINTS: readonly (readonly [number, number])[] = [
  [L.LEFT_SHOULDER, 0.032], [L.RIGHT_SHOULDER, 0.032],
  [L.LEFT_ELBOW, 0.022], [L.RIGHT_ELBOW, 0.022],
  [L.LEFT_WRIST, 0.016], [L.RIGHT_WRIST, 0.016],
  [L.LEFT_HIP, 0.033], [L.RIGHT_HIP, 0.033],
  [L.LEFT_KNEE, 0.028], [L.RIGHT_KNEE, 0.028],
  [L.LEFT_ANKLE, 0.02], [L.RIGHT_ANKLE, 0.02],
];

/**
 * Distance (m) from each landmark to the body surface: analysis markers sit on the surface facing the
 * viewer, like motion-capture markers on skin.
 */
export const MARKER_SURFACE: readonly number[] = [
  0.006, 0.004, 0.004, 0.004, 0.004, 0.004, 0.004, 0.008, 0.008, 0.006, 0.006, // face
  0.034, 0.034, 0.024, 0.024, 0.018, 0.018, // shoulders, elbows, wrists
  0.008, 0.008, 0.008, 0.008, 0.008, 0.008, // pinky, index, thumb
  0.036, 0.036, 0.031, 0.031, 0.023, 0.023, // hips, knees, ankles
  0.012, 0.012, 0.01, 0.01, // heels, foot index
];

/** Marker radius (m): face points are smaller. */
export function markerRadius(i: number): number {
  return i <= 10 ? 0.0062 : 0.0098;
}

export const CONNECTIONS: readonly (readonly [number, number])[] = POSE_CONNECTIONS;

const LIMB_PAIRS: Record<LimbKey, readonly [readonly [number, number], readonly [number, number]]> = {
  humerus: [[L.LEFT_SHOULDER, L.LEFT_ELBOW], [L.RIGHT_SHOULDER, L.RIGHT_ELBOW]],
  forearm: [[L.LEFT_ELBOW, L.LEFT_WRIST], [L.RIGHT_ELBOW, L.RIGHT_WRIST]],
  hand: [[L.LEFT_WRIST, -1], [L.RIGHT_WRIST, -2]],
  femur: [[L.LEFT_HIP, L.LEFT_KNEE], [L.RIGHT_HIP, L.RIGHT_KNEE]],
  tibia: [[L.LEFT_KNEE, L.LEFT_ANKLE], [L.RIGHT_KNEE, L.RIGHT_ANKLE]],
  foot: [[L.LEFT_HEEL, L.LEFT_FOOT_INDEX], [L.RIGHT_HEEL, L.RIGHT_FOOT_INDEX]],
};

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _ref = new THREE.Vector3();
const _hand = [new THREE.Vector3(), new THREE.Vector3()];
const _neckA = new THREE.Vector3();
const _neckB = new THREE.Vector3();
const _head = createHeadFrame();

function setBasis(m: THREE.Matrix4, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, sx: number, sy: number, sz: number, o: THREE.Vector3): void {
  m.set(x.x * sx, y.x * sy, z.x * sz, o.x, x.y * sx, y.y * sy, z.y * sz, o.y, x.z * sx, y.z * sy, z.z * sz, o.z, 0, 0, 0, 1);
}

/** Orthonormal frame with y along (b - a) and x as close as possible to `lateral`. */
function limbFrame(a: THREE.Vector3, b: THREE.Vector3, lateral: THREE.Vector3): number {
  _y.subVectors(b, a);
  const len = _y.length();
  if (len < 1e-9) _y.set(0, -1, 0);
  else _y.divideScalar(len);
  _x.copy(lateral).addScaledVector(_y, -lateral.dot(_y));
  if (_x.lengthSq() < 1e-10) {
    _x.set(_y.y, -_y.x, 0);
    if (_x.lengthSq() < 1e-10) _x.set(1, 0, 0);
  }
  _x.normalize();
  _z.crossVectors(_x, _y);
  return len;
}

/** Frame with y along `up` (orthogonalised against x = `lateral`), z = x × y. */
function trunkFrame(lateral: THREE.Vector3, up: THREE.Vector3): void {
  _x.copy(lateral).normalize();
  _y.copy(up).addScaledVector(_x, -up.dot(_x));
  if (_y.lengthSq() < 1e-10) _y.set(0, 1, 0);
  _y.normalize();
  _z.crossVectors(_x, _y);
}

export interface SkeletonPose {
  skull: THREE.Matrix4;
  neck: THREE.Matrix4;
  thorax: THREE.Matrix4;
  pelvis: THREE.Matrix4;
  limbs: Record<LimbKey, [THREE.Matrix4, THREE.Matrix4]>;
  joints: THREE.Matrix4[];
}

export function createSkeletonPose(): SkeletonPose {
  const m = () => new THREE.Matrix4();
  return {
    skull: m(),
    neck: m(),
    thorax: m(),
    pelvis: m(),
    limbs: { humerus: [m(), m()], forearm: [m(), m()], hand: [m(), m()], femur: [m(), m()], tibia: [m(), m()], foot: [m(), m()] },
    joints: JOINTS.map(() => m()),
  };
}

const _shoulderMid = new THREE.Vector3();
const _hipMid = new THREE.Vector3();
const _up = new THREE.Vector3();
const _shoulderAxis = new THREE.Vector3();
const _hipAxis = new THREE.Vector3();
const _palm = new THREE.Vector3();

/** Compute every segment transform for posed points at figure scale `s` (world units per metre). */
export function poseSkeleton(p: BodyPoints, s: number, out: SkeletonPose): SkeletonPose {
  _shoulderMid.addVectors(p[L.LEFT_SHOULDER], p[L.RIGHT_SHOULDER]).multiplyScalar(0.5);
  _hipMid.addVectors(p[L.LEFT_HIP], p[L.RIGHT_HIP]).multiplyScalar(0.5);
  _up.subVectors(_shoulderMid, _hipMid);
  _shoulderAxis.subVectors(p[L.LEFT_SHOULDER], p[L.RIGHT_SHOULDER]);
  _hipAxis.subVectors(p[L.LEFT_HIP], p[L.RIGHT_HIP]);

  // Skull.
  headFrame(p, _head);
  setBasis(out.skull, _head.x, _head.y, _head.z, s, s, s, _head.centre);

  // Thorax and pelvis.
  trunkFrame(_shoulderAxis, _up);
  setBasis(out.thorax, _x, _y, _z, s, s, s, _shoulderMid);
  // Neck: from the top of the spine (thorax frame) to the skull base (head frame).
  _neckA.copy(_shoulderMid).addScaledVector(_y, 0.02 * s).addScaledVector(_z, -0.052 * s);
  _neckB.copy(_head.centre).addScaledVector(_head.y, -0.03 * s).addScaledVector(_head.z, -0.03 * s);
  _ref.copy(_x);
  trunkFrame(_hipAxis, _up);
  setBasis(out.pelvis, _x, _y, _z, s, s, s, _hipMid);
  const neckLen = limbFrame(_neckA, _neckB, _ref);
  setBasis(out.neck, _x, _y, _z, s, neckLen, s, _neckA);

  // Hands end between the index and pinky landmarks.
  _hand[0].addVectors(p[L.LEFT_INDEX], p[L.LEFT_PINKY]).multiplyScalar(0.5);
  _hand[1].addVectors(p[L.RIGHT_INDEX], p[L.RIGHT_PINKY]).multiplyScalar(0.5);

  for (const key of LIMBS) {
    const pairs = LIMB_PAIRS[key];
    for (let side = 0; side < 2; side++) {
      const [ia, ib] = pairs[side];
      _a.copy(p[ia]);
      _b.copy(ib < 0 ? _hand[-ib - 1] : p[ib]);
      let lateral: THREE.Vector3 = key === 'humerus' || key === 'forearm' ? _shoulderAxis : _hipAxis;
      if (key === 'hand') {
        _palm.subVectors(side === 0 ? p[L.LEFT_INDEX] : p[L.RIGHT_INDEX], side === 0 ? p[L.LEFT_PINKY] : p[L.RIGHT_PINKY]);
        lateral = _palm;
      }
      const len = limbFrame(_a, _b, lateral);
      setBasis(out.limbs[key][side], _x, _y, _z, s, len, s, _a);
    }
  }

  for (let j = 0; j < JOINTS.length; j++) {
    const [i, r] = JOINTS[j];
    out.joints[j].makeScale(r * s, r * s, r * s).setPosition(p[i]);
  }
  return out;
}

/**
 * Visit every vertex of a posed mannequin in model space (tests and measurements only).
 */
export function forEachFigureVertex(geo: FigureGeometry, pose: SkeletonPose, visit: (v: THREE.Vector3) => void): void {
  const v = new THREE.Vector3();
  const run = (g: THREE.BufferGeometry, m: THREE.Matrix4) => {
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) visit(v.fromBufferAttribute(pos, i).applyMatrix4(m));
  };
  run(geo.skull, pose.skull);
  run(geo.neck, pose.neck);
  run(geo.thorax, pose.thorax);
  run(geo.pelvis, pose.pelvis);
  for (const key of LIMBS) for (const m of pose.limbs[key]) run(geo[key], m);
  for (const m of pose.joints) run(geo.joint, m);
}
