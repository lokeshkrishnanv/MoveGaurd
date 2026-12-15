import * as THREE from 'three';
import {
  LANDMARK,
  rigGlobalPose,
  rigKneeInAngle2D,
  sampleClip,
  type Landmark,
  type MotionClipId,
  type MotionClipParams,
} from '@moveguard/core';

/**
 * Pose sampling for the figure models (pure, no React, no WebGL).
 *
 * The shared rig (`@moveguard/core`) returns 33 MediaPipe-style world landmarks in metres, hip-centred,
 * with +y down and +z toward the person's back. Model space (three.js) is +y up, +z toward the viewer
 * (the figure faces the camera at yaw 0) and +x the person's left: a 180 degree turn about x.
 */
export type BodyPoints = THREE.Vector3[];

export const POINT_COUNT = 33;

export function createBodyPoints(): BodyPoints {
  return Array.from({ length: POINT_COUNT }, () => new THREE.Vector3());
}

/** A mutable pose shared by a variation (writer) and its mannequins (readers). */
export interface PoseSource {
  points: BodyPoints;
  /** Incremented by the writer after every change. */
  version: number;
}

export function createPoseSource(): PoseSource {
  return { points: createBodyPoints(), version: 0 };
}

export function copyPoints(from: BodyPoints, to: BodyPoints): void {
  for (let i = 0; i < POINT_COUNT; i++) to[i].copy(from[i]);
}

/** Rig landmarks (core axes) to model space. `root` places the body on a floor at y = 0. */
export function toModelSpace(world: readonly Landmark[], root: { x: number; y: number; z: number } | null, scale: number, out: BodyPoints): BodyPoints {
  const rx = root ? root.x : 0;
  const ry = root ? root.y : 0;
  const rz = root ? root.z : 0;
  for (let i = 0; i < POINT_COUNT; i++) {
    const p = world[i];
    out[i].set((p.x + rx) * scale, -(p.y + ry) * scale, -(p.z + rz) * scale);
  }
  return out;
}

export interface SampleOptions {
  /** World units per metre. */
  scale: number;
  /** true: feet on a floor at y = 0 (rig floor frame); false: hip-centred. */
  floor?: boolean;
}

/** Sample a rig clip into model-space points. */
export function sampleBody(clip: MotionClipId, t: number, params: MotionClipParams, rep: number, opts: SampleOptions, out: BodyPoints): BodyPoints {
  const g = rigGlobalPose(sampleClip(clip, t, params, rep));
  return toModelSpace(g.world, opts.floor ? g.root : null, opts.scale, out);
}

// ---------------------------------------------------------------------------------------------
// Derived landmarks

/** Head frame: origin between the ears, x = toward the left ear, z = toward the nose, y = up. */
export interface HeadFrame {
  centre: THREE.Vector3;
  x: THREE.Vector3;
  y: THREE.Vector3;
  z: THREE.Vector3;
}

export function createHeadFrame(): HeadFrame {
  return { centre: new THREE.Vector3(), x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
}

const _f = new THREE.Vector3();

export function headFrame(p: BodyPoints, out: HeadFrame): HeadFrame {
  out.centre.addVectors(p[LANDMARK.LEFT_EAR], p[LANDMARK.RIGHT_EAR]).multiplyScalar(0.5);
  out.x.subVectors(p[LANDMARK.LEFT_EAR], p[LANDMARK.RIGHT_EAR]);
  if (out.x.lengthSq() < 1e-12) out.x.set(1, 0, 0);
  out.x.normalize();
  _f.subVectors(p[LANDMARK.NOSE], out.centre);
  out.z.copy(_f).addScaledVector(out.x, -_f.dot(out.x));
  if (out.z.lengthSq() < 1e-12) out.z.set(0, 0, 1);
  out.z.normalize();
  out.y.crossVectors(out.z, out.x).normalize();
  return out;
}

/** Height of the crown above the ear line (metres; rig default body, 1.72 m). */
export const CROWN_ABOVE_EARS_M = 0.128;

/** Top of the skull (the hang point of the figures), in model space. */
export function crownPoint(frame: HeadFrame, scale: number, out: THREE.Vector3): THREE.Vector3 {
  return out.copy(frame.centre).addScaledVector(frame.y, CROWN_ABOVE_EARS_M * scale);
}

const SEGMENT_MASS: readonly (readonly [number, number, number])[] = [
  // [landmark a, landmark b, mass fraction] (Winter's segment fractions, midpoints of landmark pairs)
  [LANDMARK.LEFT_EAR, LANDMARK.RIGHT_EAR, 0.081],
  [LANDMARK.LEFT_SHOULDER, LANDMARK.RIGHT_HIP, 0.2485],
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.LEFT_HIP, 0.2485],
  [LANDMARK.LEFT_SHOULDER, LANDMARK.LEFT_ELBOW, 0.028],
  [LANDMARK.RIGHT_SHOULDER, LANDMARK.RIGHT_ELBOW, 0.028],
  [LANDMARK.LEFT_ELBOW, LANDMARK.LEFT_WRIST, 0.016],
  [LANDMARK.RIGHT_ELBOW, LANDMARK.RIGHT_WRIST, 0.016],
  [LANDMARK.LEFT_WRIST, LANDMARK.LEFT_INDEX, 0.006],
  [LANDMARK.RIGHT_WRIST, LANDMARK.RIGHT_INDEX, 0.006],
  [LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, 0.1],
  [LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, 0.1],
  [LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, 0.0465],
  [LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, 0.0465],
  [LANDMARK.LEFT_HEEL, LANDMARK.LEFT_FOOT_INDEX, 0.0145],
  [LANDMARK.RIGHT_HEEL, LANDMARK.RIGHT_FOOT_INDEX, 0.0145],
];

/** Approximate centre of mass from segment midpoints. */
export function centreOfMass(p: BodyPoints, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, 0, 0);
  let total = 0;
  for (const [a, b, m] of SEGMENT_MASS) {
    out.x += (p[a].x + p[b].x) * 0.5 * m;
    out.y += (p[a].y + p[b].y) * 0.5 * m;
    out.z += (p[a].z + p[b].z) * 0.5 * m;
    total += m;
  }
  return out.multiplyScalar(1 / total);
}

/**
 * Frontal-plane knee-in angles (deg, + = knee toward the midline) of the points as seen from the front
 * (orthographic, the figure facing +z), using the analysis definition from `@moveguard/core`.
 */
export function kneeInAngles(p: BodyPoints): { left: number; right: number } {
  const xy = (i: number) => ({ x: p[i].x, y: p[i].y });
  const side = (hip: number, knee: number, ankle: number, otherHip: number) => {
    const h = xy(hip);
    const o = xy(otherHip);
    const mx = o.x - h.x, my = o.y - h.y;
    const ml = Math.hypot(mx, my) || 1;
    return rigKneeInAngle2D(h, xy(knee), xy(ankle), { x: mx / ml, y: my / ml });
  };
  return {
    left: side(LANDMARK.LEFT_HIP, LANDMARK.LEFT_KNEE, LANDMARK.LEFT_ANKLE, LANDMARK.RIGHT_HIP),
    right: side(LANDMARK.RIGHT_HIP, LANDMARK.RIGHT_KNEE, LANDMARK.RIGHT_ANKLE, LANDMARK.LEFT_HIP),
  };
}

/** Translate every point by `d`. */
export function translatePoints(p: BodyPoints, d: THREE.Vector3): void {
  for (let i = 0; i < POINT_COUNT; i++) p[i].add(d);
}
