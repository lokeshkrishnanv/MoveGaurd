import type { MeshJobSpec } from '../../mesh/jobs';
import { femurDistal, patellaKnee, tibiaProximal } from './knee';
import { femurFull, fibulaFull, footBones, tibiaFull } from './limb';
import { pelvisBones } from './pelvis';

/** Assemblies are seen at roughly a quarter of the knee specimen's scale: coarser cells. */
const LONG_CELL = { high: 0.2, low: 0.36 } as const;
const FOOT_CELL = { high: 0.16, low: 0.3 } as const;
/** The pelvis only appears in the two-leg assemblies (drawn smaller still). */
const PELVIS_CELL = { high: 0.3, low: 0.55 } as const;
/**
 * Coarse cells of the "far" leg meshes used by the pelvis + two legs assemblies: their 'high' is the
 * single limb's 'low', their 'low' is coarser again (keeps the two-leg models inside the budgets).
 */
const FAR_LOW: Record<string, number> = { 'limb.femur': 0.5, 'limb.tibia': 0.5, 'limb.fibula': 0.42, 'limb.foot': 0.4 };

/** Lower limb and pelvis meshes (centimetres; leg bones in the right knee frame, pelvis in its own frame). */
export const LIMB_JOBS: Record<string, MeshJobSpec> = {
  'limb.femur': {
    sdf: femurFull,
    min: [-6.2, -0.4, -3.9],
    max: [4.7, 45.6, 4.0],
    cell: LONG_CELL,
    occluder: (x, y, z) => Math.min(tibiaProximal(x, y, z), patellaKnee(x, y, z)),
  },
  'limb.tibia': {
    sdf: tibiaFull,
    min: [-4.6, -39.2, -3.3],
    max: [4.6, 0.6, 3.0],
    cell: LONG_CELL,
    occluder: (x, y, z) => Math.min(femurDistal(x, y, z), fibulaFull(x, y, z)),
  },
  'limb.fibula': {
    sdf: fibulaFull,
    min: [-5.0, -40.6, -3.4],
    max: [-1.6, -1.0, 0.4],
    cell: LONG_CELL,
    occluder: (x, y, z) => (y > -10 ? tibiaProximal(x, y, z) : tibiaFull(x, y, z)),
  },
  'limb.foot': {
    sdf: footBones,
    min: [-3.5, -44.6, -6.1],
    max: [3.9, -36.8, 19.3],
    cell: FOOT_CELL,
    aoScale: 0.7,
    occluder: (x, y, z) => (y > -36 ? 1e3 : Math.min(tibiaFull(x, y, z), fibulaFull(x, y, z))),
  },
  pelvis: {
    sdf: pelvisBones,
    min: [-14.2, -9.0, -11.0],
    max: [14.2, 11.9, 7.0],
    cell: PELVIS_CELL,
    aoScale: 1.3,
  },
};

for (const [id, low] of Object.entries(FAR_LOW)) {
  const spec = LIMB_JOBS[id];
  LIMB_JOBS[`${id}.far`] = { ...spec, cell: { high: spec.cell.low, low } };
}

