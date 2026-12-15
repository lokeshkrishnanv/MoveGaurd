import type { MeshJobSpec } from '../../mesh/jobs';
import {
  CANAL_DEPTH,
  FEMUR_CANAL_RADIUS,
  KNEE_FEMUR_TOP,
  KNEE_FIBULA_BOTTOM,
  KNEE_TIBIA_BOTTOM,
  TIBIA_CANAL_RADIUS,
  femoralCartilage,
  femurCanalAxis,
  femurDistal,
  femurKnee,
  fibulaKnee,
  fibulaProximal,
  meniscusLateral,
  meniscusMedial,
  patellaKnee,
  patellarCartilageKnee,
  tibiaAxisX,
  tibiaAxisZ,
  tibiaKnee,
  tibiaProximal,
  tibialCartilage,
} from './knee';

const menisci = (x: number, y: number, z: number) => Math.min(meniscusMedial(x, y, z), meniscusLateral(x, y, z));
/** Occluders (neutral pose): the opposite joint surfaces darken the contact zones. */
const OCC_FEMUR = (x: number, y: number, z: number) => Math.min(tibiaProximal(x, y, z), patellaKnee(x, y, z), menisci(x, y, z));
const OCC_TIBIA = (x: number, y: number, z: number) => Math.min(femurDistal(x, y, z), fibulaProximal(x, y, z), menisci(x, y, z));
const OCC_JOINT = (x: number, y: number, z: number) => Math.min(femurDistal(x, y, z), tibiaProximal(x, y, z));

const BONE_CELL = { high: 0.105, low: 0.21 } as const;
const THIN_CELL = { high: 0.08, low: 0.15 } as const;

/** Knee specimen meshes (centimetres, knee frame). */
export const KNEE_JOBS: Record<string, MeshJobSpec> = {
  'knee.femur': {
    sdf: femurKnee,
    min: [-4.8, -0.2, -3.7],
    max: [4.8, 12.8, 3.2],
    cell: BONE_CELL,
    cuts: [{ point: femurCanalAxis(KNEE_FEMUR_TOP), normal: [0, 1, 0], canalRadius: FEMUR_CANAL_RADIUS, canalDepth: CANAL_DEPTH }],
    occluder: OCC_FEMUR,
  },
  'knee.tibia': {
    sdf: tibiaKnee,
    min: [-4.4, -11.4, -3.2],
    max: [4.5, 0.5, 2.9],
    cell: BONE_CELL,
    cuts: [
      {
        point: [tibiaAxisX(KNEE_TIBIA_BOTTOM), KNEE_TIBIA_BOTTOM, tibiaAxisZ(KNEE_TIBIA_BOTTOM)],
        normal: [0, -1, 0],
        canalRadius: TIBIA_CANAL_RADIUS,
        canalDepth: CANAL_DEPTH,
      },
    ],
    occluder: OCC_TIBIA,
  },
  'knee.fibula': {
    sdf: fibulaKnee,
    min: [-5.0, -11.4, -3.4],
    max: [-1.9, -1.0, -0.3],
    cell: BONE_CELL,
    cuts: [{ point: [-3.3, KNEE_FIBULA_BOTTOM, -1.7], normal: [0, -1, 0] }],
    occluder: tibiaProximal,
  },
  'knee.patella': {
    sdf: patellaKnee,
    min: [-2.4, 1.1, 2.9],
    max: [2.7, 6.7, 5.6],
    cell: BONE_CELL,
    occluder: femurDistal,
  },
  'knee.cart.femur': {
    sdf: (x, y, z) => femoralCartilage(x, y, z),
    min: [-4.0, -0.3, -4.0],
    max: [4.0, 6.0, 3.4],
    cell: THIN_CELL,
    occluder: (x, y, z) => Math.min(tibiaProximal(x, y, z), menisci(x, y, z), patellaKnee(x, y, z)),
  },
  'knee.cart.tibia': {
    sdf: (x, y, z) => tibialCartilage(x, y, z),
    min: [-3.9, -1.1, -3.0],
    max: [4.1, 0.3, 2.4],
    cell: THIN_CELL,
    occluder: (x, y, z) => Math.min(femurDistal(x, y, z), menisci(x, y, z)),
  },
  'knee.cart.patella': {
    sdf: patellarCartilageKnee,
    min: [-2.4, 1.8, 2.4],
    max: [2.7, 6.6, 4.4],
    cell: THIN_CELL,
    occluder: femurDistal,
  },
  'knee.meniscus.medial': {
    sdf: meniscusMedial,
    min: [-0.4, -0.35, -3.2],
    max: [4.3, 0.65, 2.4],
    cell: THIN_CELL,
    occluder: OCC_JOINT,
  },
  'knee.meniscus.lateral': {
    sdf: meniscusLateral,
    min: [-4.1, -0.35, -2.7],
    max: [0.4, 0.65, 2.3],
    cell: THIN_CELL,
    occluder: OCC_JOINT,
  },
};
