/**
 * Full lower-limb bones of a RIGHT leg in the knee frame (cm; +x medial, +y up, +z anterior; knee
 * joint line y = 0, femoral head centre y = 43, ankle pivot y = -37.9). The distal femur, proximal
 * tibia and fibula come from the knee specimen; this adds the hip end, the ankle end and the foot.
 */
import {
  boxDistance,
  sdCapsule,
  sdEllipsoid,
  sdRoundBox,
  sdSphere,
  sdTaperedCapsule,
  smax,
  smin,
  ssub,
} from '../../mesh/sdf';
import { femurAxisX, femurAxisZ, femurDistal, fibulaProximal, tibiaAxisX, tibiaAxisZ, tibiaProximal } from './knee';

export const FEMORAL_HEAD: readonly [number, number, number] = [0.15, 43.0, 1.4];
export const FEMORAL_HEAD_RADIUS = 2.35;

const LA0x = femurAxisX(12), LA0z = femurAxisZ(12) - 1.22;
const LA1x = femurAxisX(31), LA1z = femurAxisZ(31) - 1.28;
const FS3x = femurAxisX(37.5), FS3z = femurAxisZ(37.5);

/** Whole femur: head, neck, trochanters, bowed shaft with the linea aspera, distal femur. */
export function femurFull(x: number, y: number, z: number): number {
  let d = femurDistal(x, y, z);
  if (y > 9 && y < 34) d = smin(d, sdCapsule(x, y, z, LA0x - 0.1, 12, LA0z, LA1x + 0.1, 31, LA1z, 0.3), 0.75);
  if (y < 30) return d;
  d = smin(d, sdTaperedCapsule(x, y, z, FS3x, 37.5, FS3z, -3.6, 40.2, 0.3, 1.5, 1.72), 0.8);
  // Intertrochanteric mass, greater and lesser trochanters.
  d = smin(d, sdEllipsoid(x, y, z, -3.45, 40.0, 0.0, 1.8, 2.25, 1.55), 1.0);
  d = smin(d, sdEllipsoid(x, y, z, -4.55, 41.5, -0.4, 1.15, 1.85, 1.45), 0.8);
  d = smin(d, sdEllipsoid(x, y, z, -2.1, 36.9, -1.3, 0.6, 0.95, 0.68), 0.6);
  // Neck (anteverted) and head with the fovea.
  d = smin(d, sdTaperedCapsule(x, y, z, -3.0, 40.3, 0.65, -0.9, 42.2, 1.2, 1.5, 1.28), 0.7);
  d = smin(d, sdSphere(x, y, z, FEMORAL_HEAD[0], FEMORAL_HEAD[1], FEMORAL_HEAD[2], FEMORAL_HEAD_RADIUS), 0.4);
  d = ssub(d, sdSphere(x, y, z, 2.55, 42.7, 1.35, 0.3), 0.15);
  // Trochanteric fossa.
  d = ssub(d, sdEllipsoid(x, y, z, -3.85, 41.7, -1.25, 0.55, 0.8, 0.45), 0.3);
  return d;
}

const TS2x = tibiaAxisX(-31), TS2z = tibiaAxisZ(-31);
/** Talar dome (shared by the tibial plafond carve and the foot). */
export const TALUS_DOME: readonly [number, number, number] = [0.35, -38.35, -0.45];
const TALUS_R: readonly [number, number, number] = [1.45, 1.15, 1.75];

/** Whole tibia: proximal tibia plus the distal flare, plafond and medial malleolus. */
export function tibiaFull(x: number, y: number, z: number): number {
  let d = tibiaProximal(x, y, z);
  if (y > -29) return d;
  d = smin(d, sdTaperedCapsule(x / 1.15, y, (z + 0.05) / 0.95, TS2x / 1.15, -31, (TS2z + 0.05) / 0.95, 0.32, -35.6, 0.0, 1.15, 1.75) * 0.95, 1.4);
  d = smin(d, sdRoundBox(x, y, z, 0.3, -36.1, -0.1, 1.85, 0.75, 1.5, 0.6), 0.9);
  // Medial malleolus.
  d = smin(d, sdEllipsoid(x, y, z, 2.0, -37.45, 0.15, 0.72, 1.3, 0.92), 0.6);
  // Plafond: seat on the talar dome (with a cartilage gap), and the fibular notch.
  d = smax(d, -(sdEllipsoid(x, y, z, TALUS_DOME[0], TALUS_DOME[1], TALUS_DOME[2], TALUS_R[0] + 0.12, TALUS_R[1] + 0.12, TALUS_R[2] + 0.12)), 0.25);
  d = ssub(d, sdCapsule(x, y, z, -2.25, -33.5, -0.8, -2.55, -37.5, -0.95, 0.75), 0.35);
  return d;
}

/** Whole fibula: head, shaft and lateral malleolus. */
export function fibulaFull(x: number, y: number, z: number): number {
  let d = fibulaProximal(x, y, z);
  if (y > -31) return d;
  d = smin(d, sdEllipsoid(x, y, z, -2.95, -38.3, -0.95, 0.72, 1.85, 0.95), 0.9);
  // Malleolar fossa (posterior-medial dimple).
  d = ssub(d, sdEllipsoid(x, y, z, -2.5, -38.9, -1.75, 0.35, 0.6, 0.4), 0.2);
  return d;
}

// ---- Foot -----------------------------------------------------------------------------------------

type P3 = readonly [number, number, number];

interface Ray {
  base: P3;
  head: P3;
  rBase: number;
  rShaft: number;
  rHead: number;
  phalanges: readonly { a: P3; b: P3; r0: number; r1: number }[];
}

/** Metatarsal rays (base to head) and phalanges, medial (hallux) to lateral. */
const RAYS: readonly Ray[] = [
  {
    base: [2.2, -40.55, 6.4],
    head: [2.6, -43.15, 12.6],
    rBase: 0.95,
    rShaft: 0.6,
    rHead: 0.92,
    phalanges: [
      { a: [2.75, -43.4, 13.85], b: [2.95, -43.55, 16.2], r0: 0.6, r1: 0.48 },
      { a: [3.0, -43.6, 16.75], b: [3.05, -43.75, 18.2], r0: 0.5, r1: 0.36 },
    ],
  },
  {
    base: [1.0, -40.35, 6.3],
    head: [1.2, -43.35, 13.4],
    rBase: 0.6,
    rShaft: 0.4,
    rHead: 0.6,
    phalanges: [
      { a: [1.28, -43.45, 14.25], b: [1.38, -43.4, 16.35], r0: 0.38, r1: 0.3 },
      { a: [1.42, -43.42, 16.75], b: [1.48, -43.55, 17.75], r0: 0.29, r1: 0.25 },
      { a: [1.5, -43.68, 18.1], b: [1.52, -43.85, 18.75], r0: 0.25, r1: 0.2 },
    ],
  },
  {
    base: [-0.05, -40.55, 6.2],
    head: [-0.2, -43.45, 12.9],
    rBase: 0.58,
    rShaft: 0.38,
    rHead: 0.58,
    phalanges: [
      { a: [-0.24, -43.55, 13.75], b: [-0.28, -43.5, 15.6], r0: 0.36, r1: 0.28 },
      { a: [-0.3, -43.52, 16.0], b: [-0.32, -43.62, 16.9], r0: 0.27, r1: 0.23 },
      { a: [-0.33, -43.75, 17.25], b: [-0.34, -43.9, 17.85], r0: 0.23, r1: 0.19 },
    ],
  },
  {
    base: [-0.95, -40.95, 5.9],
    head: [-1.45, -43.55, 12.25],
    rBase: 0.56,
    rShaft: 0.37,
    rHead: 0.56,
    phalanges: [
      { a: [-1.52, -43.62, 13.05], b: [-1.62, -43.6, 14.65], r0: 0.34, r1: 0.27 },
      { a: [-1.66, -43.62, 15.05], b: [-1.7, -43.7, 15.85], r0: 0.26, r1: 0.22 },
      { a: [-1.72, -43.82, 16.2], b: [-1.74, -43.95, 16.75], r0: 0.22, r1: 0.18 },
    ],
  },
  {
    base: [-1.85, -41.55, 5.0],
    head: [-2.6, -43.65, 11.35],
    rBase: 0.58,
    rShaft: 0.38,
    rHead: 0.55,
    phalanges: [
      { a: [-2.7, -43.7, 12.15], b: [-2.85, -43.7, 13.55], r0: 0.33, r1: 0.26 },
      { a: [-2.9, -43.72, 13.95], b: [-2.94, -43.8, 14.6], r0: 0.25, r1: 0.21 },
      { a: [-2.96, -43.92, 14.95], b: [-2.98, -44.02, 15.4], r0: 0.21, r1: 0.17 },
    ],
  },
];

function talus(x: number, y: number, z: number): number {
  let d = sdEllipsoid(x, y, z, TALUS_DOME[0], TALUS_DOME[1], TALUS_DOME[2], TALUS_R[0], TALUS_R[1], TALUS_R[2]);
  d = smin(d, sdTaperedCapsule(x, y, z, 0.6, -38.65, 0.75, 1.1, -39.1, 2.3, 0.85, 0.92), 0.5);
  d = smin(d, sdEllipsoid(x, y, z, 1.2, -39.15, 2.6, 1.02, 0.92, 0.88), 0.4);
  return d;
}

function calcaneus(x: number, y: number, z: number): number {
  let d = sdEllipsoid(x, y, z, -0.15, -41.0, -1.9, 1.42, 1.5, 3.1);
  d = smin(d, sdEllipsoid(x, y, z, -0.2, -42.35, -4.45, 1.38, 1.72, 1.3), 0.9);
  d = smin(d, sdEllipsoid(x, y, z, -0.78, -40.95, 1.05, 0.88, 0.78, 0.9), 0.6);
  d = smin(d, sdEllipsoid(x, y, z, 1.45, -39.95, -0.6, 0.62, 0.36, 0.92), 0.45);
  // Keep a joint space under the talus.
  return smax(d, -(talus(x, y, z) - 0.2), 0.2);
}

function midfoot(x: number, y: number, z: number): number {
  const nav = sdEllipsoid(x, y, z, 1.55, -39.45, 3.95, 1.32, 0.98, 0.62);
  const cub = sdRoundBox(x, y, z, -1.05, -41.15, 3.35, 0.92, 0.82, 1.1, 0.34);
  const c1 = sdRoundBox(x, y, z, 2.15, -40.35, 5.25, 0.55, 1.0, 0.78, 0.28);
  const c2 = sdRoundBox(x, y, z, 0.95, -39.95, 5.15, 0.5, 0.72, 0.62, 0.26);
  const c3 = sdRoundBox(x, y, z, -0.12, -40.25, 5.1, 0.5, 0.78, 0.66, 0.26);
  return Math.min(nav, cub, c1, c2, c3);
}

function rays(x: number, y: number, z: number): number {
  let d = Infinity;
  for (const r of RAYS) {
    let m = sdTaperedCapsule(x, y, z, r.base[0], r.base[1], r.base[2], r.head[0], r.head[1], r.head[2], r.rShaft * 1.15, r.rShaft);
    m = smin(m, sdSphere(x, y, z, r.base[0], r.base[1], r.base[2], r.rBase), 0.5);
    m = smin(m, sdSphere(x, y, z, r.head[0], r.head[1], r.head[2], r.rHead), 0.45);
    d = Math.min(d, m);
    for (const ph of r.phalanges) {
      let p = sdTaperedCapsule(x, y, z, ph.a[0], ph.a[1], ph.a[2], ph.b[0], ph.b[1], ph.b[2], ph.r0, ph.r1);
      p = smin(p, sdSphere(x, y, z, ph.a[0], ph.a[1], ph.a[2], ph.r0 * 1.12), 0.2);
      d = Math.min(d, p);
    }
  }
  // Fifth metatarsal tuberosity and the hallux sesamoids.
  d = Math.min(d, smin(d, sdEllipsoid(x, y, z, -2.3, -41.85, 4.55, 0.55, 0.45, 0.6), 0.4));
  d = Math.min(d, sdEllipsoid(x, y, z, 2.32, -43.95, 12.35, 0.34, 0.3, 0.42), sdEllipsoid(x, y, z, 2.95, -43.95, 12.45, 0.32, 0.28, 0.4));
  return d;
}

/** Simplified anatomical foot (talus, calcaneus, tarsals, metatarsals, phalanges, sesamoids). */
export function footBones(x: number, y: number, z: number): number {
  const far = boxDistance(x, y, z, -3.4, -44.6, -6.0, 3.8, -37.0, 19.0);
  if (far > 0.8) return far;
  let d = Math.min(talus(x, y, z), calcaneus(x, y, z));
  if (z > 1.5) d = Math.min(d, midfoot(x, y, z));
  if (z > 3.0) d = Math.min(d, rays(x, y, z));
  return d;
}

/** Lowest point of the foot bones in the neutral pose (the floor for standing postures). */
export const FOOT_FLOOR_Y = -44.25;
