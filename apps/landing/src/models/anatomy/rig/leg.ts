/**
 * Kinematics of one leg in the knee frame of a RIGHT leg (centimetres; +x medial, +y up,
 * +z anterior; the knee joint line is y = 0; femoral head centre at y = 43).
 * Bones: femur, tibia (with fibula, menisci and tibial cartilage), patella, foot (talus and below).
 */
import * as THREE from 'three';
import type { BoneMatrices } from './types';

/** Joint angles in degrees. Positive values: flexion, adduction, internal rotation, valgus (knee-in), dorsiflexion. */
export interface LegPose {
  hipFlex: number;
  hipAdd: number;
  hipRot: number;
  kneeFlex: number;
  kneeValgus: number;
  ankleDorsi: number;
}

export const NEUTRAL_LEG: LegPose = { hipFlex: 0, hipAdd: 0, hipRot: 0, kneeFlex: 0, kneeValgus: 0, ankleDorsi: 0 };

/** Joint centres (knee frame). */
export const LEG_JOINTS = {
  /** Femoral head centre. */
  hip: [0.15, 43.0, 1.4],
  /** Flexion pivot: centre of the posterior femoral condyles. */
  knee: [0.1, 2.35, -0.55],
  /** Centre of the knee in the frontal plane (between the condyles, on the joint line). */
  kneeCentre: [0.15, 0.6, 0.0],
  /** Talocrural (ankle) pivot: centre of the talar dome. */
  ankle: [0.35, -38.35, -0.45],
} as const;

const COND_RY = 2.05;
const COND_RZ = 2.55;
/** Patellar tendon origin on the patella apex and insertion on the tibial tuberosity. */
export const PATELLA_APEX: readonly [number, number, number] = [0.2, 1.6, 4.37];
export const TUBEROSITY: readonly [number, number, number] = [0.55, -2.9, 2.05];
const TENDON_LENGTH = Math.hypot(PATELLA_APEX[0] - TUBEROSITY[0], PATELLA_APEX[1] - TUBEROSITY[1], PATELLA_APEX[2] - TUBEROSITY[2]);

const DEG = Math.PI / 180;
const _a = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _hip = new THREE.Matrix4();
const _knee = new THREE.Matrix4();
const _pat = new THREE.Matrix4();
const _ankle = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _r2 = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _apex = new THREE.Vector3(...PATELLA_APEX);
const _tub = new THREE.Vector3(...TUBEROSITY);

/** T(p) * R * T(-p) into `out`. */
function about(out: THREE.Matrix4, px: number, py: number, pz: number, r: THREE.Matrix4): THREE.Matrix4 {
  out.makeTranslation(px, py, pz).multiply(r);
  return out.multiply(_a.makeTranslation(-px, -py, -pz));
}

/**
 * Patellar tracking, parameterised by u (0 = extension, 1 = about 90 degrees of flexion): the centre
 * slides down and back along the trochlea (a near-straight path hugging the femur) while the patella
 * tilts into flexion (about 63 degrees at u = 1).
 */
const P0 = new THREE.Vector3(0.15, 3.95, 4.25);
const P90 = new THREE.Vector3(0.15, -0.35, 2.04);
const P_ANT = new THREE.Vector3(0, P90.z - P0.z, -(P90.y - P0.y)).normalize();
const _pc = new THREE.Vector3();
function patellaMatrix(out: THREE.Matrix4, u: number): THREE.Matrix4 {
  _pc.lerpVectors(P0, P90, u).addScaledVector(P_ANT, 0.1 * Math.sin(Math.PI * Math.min(1, Math.max(0, u))));
  out.makeTranslation(_pc.x, _pc.y, _pc.z).multiply(_b.makeRotationX(u * 1.1));
  return out.multiply(_a.makeTranslation(-P0.x, -P0.y, -P0.z));
}

/** Knee motion (tibia relative to femur) with the condylar sliding that keeps the joint gap. */
export function kneeMatrix(out: THREE.Matrix4, flexDeg: number, valgusDeg: number): THREE.Matrix4 {
  const t = flexDeg * DEG;
  const c = Math.cos(t), s = Math.sin(t);
  const slide = Math.sqrt(COND_RY * COND_RY * c * c + COND_RZ * COND_RZ * s * s) - COND_RY;
  const [kx, ky, kz] = LEG_JOINTS.knee;
  const r = _b.makeRotationZ(-valgusDeg * DEG).multiply(_a.makeRotationX(t));
  out.makeTranslation(kx, ky - c * slide, kz - s * slide).multiply(r);
  return out.multiply(_a.makeTranslation(-kx, -ky, -kz));
}

/**
 * Patellar tracking parameter that keeps the patellar tendon length constant for a given knee matrix
 * (bisection; 0 when the tendon is slack).
 */
export function solvePatella(knee: THREE.Matrix4, maxBeta: number): number {
  const tub = _w.copy(_tub).applyMatrix4(knee);
  const f = (beta: number) => _v.copy(_apex).applyMatrix4(patellaMatrix(_pat, beta)).distanceTo(tub) - TENDON_LENGTH;
  let lo = 0, hi = Math.max(0.02, maxBeta);
  if (f(lo) <= 0) return 0;
  if (f(hi) > 0) return hi;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) * 0.5;
    if (f(mid) > 0) lo = mid;
    else hi = mid;
  }
  return (lo + hi) * 0.5;
}

/**
 * Bone matrices of one leg (rig frame = `base` * knee frame). Writes `${prefix}femur`, `tibia`,
 * `patella` and `foot` into `out` (allocating matrices only the first time).
 */
export function legMatrices(pose: LegPose, base: THREE.Matrix4, out: BoneMatrices, prefix = ''): BoneMatrices {
  const get = (name: string) => {
    let m = out.get(prefix + name);
    if (!m) {
      m = new THREE.Matrix4();
      out.set(prefix + name, m);
    }
    return m;
  };
  const [hx, hy, hz] = LEG_JOINTS.hip;
  _r.makeRotationZ(pose.hipAdd * DEG)
    .multiply(_r2.makeRotationY(pose.hipRot * DEG))
    .multiply(_r2.makeRotationX(-pose.hipFlex * DEG));
  about(_hip, hx, hy, hz, _r);
  const femur = get('femur').multiplyMatrices(base, _hip);

  kneeMatrix(_knee, pose.kneeFlex, pose.kneeValgus);
  const tibia = get('tibia').multiplyMatrices(femur, _knee);

  const beta = solvePatella(_knee, Math.min(1.45, (pose.kneeFlex / 90) * 1.25 + 0.05));
  get('patella').multiplyMatrices(femur, patellaMatrix(_pat, beta));

  const [ax, ay, az] = LEG_JOINTS.ankle;
  about(_ankle, ax, ay, az, _r.makeRotationX(-pose.ankleDorsi * DEG));
  get('foot').multiplyMatrices(tibia, _ankle);
  return out;
}

/** Linear interpolation of two poses (idle motion). */
export function mixLegPose(a: LegPose, b: LegPose, t: number, out: LegPose): LegPose {
  out.hipFlex = a.hipFlex + (b.hipFlex - a.hipFlex) * t;
  out.hipAdd = a.hipAdd + (b.hipAdd - a.hipAdd) * t;
  out.hipRot = a.hipRot + (b.hipRot - a.hipRot) * t;
  out.kneeFlex = a.kneeFlex + (b.kneeFlex - a.kneeFlex) * t;
  out.kneeValgus = a.kneeValgus + (b.kneeValgus - a.kneeValgus) * t;
  out.ankleDorsi = a.ankleDorsi + (b.ankleDorsi - a.ankleDorsi) * t;
  return out;
}
