/**
 * Knee ligaments, tendons and motion-capture markers in the knee frame of a right leg (cm), shared by
 * the knee specimen and the leg assemblies. Bone names are prefixed per leg (`''`, `r.`, `l.`).
 */
import {
  femurDistal,
  fibulaProximal,
  meniscusLateral,
  meniscusMedial,
  patellaKnee,
  tibiaProximal,
} from '../bones/knee';
import type { LigamentSpec, MarkerSpec } from '../rig/types';

export interface KneeSoftTissueOptions {
  /** Include the cruciate ligaments (hidden in the notch; dropped on small/low assemblies). */
  cruciates: boolean;
  /** Quadriceps tendon stump cut at this height (cm), or false. */
  quadricepsTop: number | false;
}

export function kneeLigaments(prefix: string, opts: KneeSoftTissueOptions): LigamentSpec[] {
  const femur = `${prefix}femur`;
  const tibia = `${prefix}tibia`;
  const patella = `${prefix}patella`;
  const list: LigamentSpec[] = [
    {
      key: 'mcl',
      material: 'ligament',
      boneA: femur,
      boneB: tibia,
      points: [
        { bone: femur, p: [4.1, 3.4, -0.55] },
        { bone: femur, p: [4.3, 1.85, -0.5] },
        { bone: tibia, p: [4.1, -0.2, -0.3] },
        { bone: tibia, p: [3.15, -2.7, 0.05] },
        { bone: tibia, p: [1.7, -5.9, 0.4] },
      ],
      width: [1.15, 1.55, 1.35],
      thickness: 0.3,
      up: [1, 0, 0],
      wrap: [
        { bone: femur, sdf: femurDistal },
        { bone: tibia, sdf: tibiaProximal, margin: 0.02 },
        { bone: tibia, sdf: meniscusMedial },
      ],
    },
    {
      key: 'lcl',
      material: 'ligament',
      boneA: femur,
      boneB: tibia,
      points: [
        { bone: femur, p: [-3.95, 3.3, -0.5] },
        { bone: femur, p: [-4.35, 1.6, -0.85] },
        { bone: tibia, p: [-4.6, -0.9, -1.45] },
        { bone: tibia, p: [-4.3, -2.8, -2.0] },
      ],
      width: [0.62, 0.52, 0.62],
      thickness: 0.44,
      up: [-1, 0, 0],
      wrap: [
        { bone: femur, sdf: femurDistal },
        { bone: tibia, sdf: tibiaProximal },
        { bone: tibia, sdf: fibulaProximal },
        { bone: tibia, sdf: meniscusLateral },
      ],
    },
    {
      key: 'patellar-tendon',
      material: 'tendon',
      boneA: patella,
      boneB: tibia,
      points: [
        { bone: patella, p: [0.2, 2.35, 4.7] },
        { bone: patella, p: [0.22, 1.55, 4.4] },
        { bone: tibia, p: [0.45, -1.1, 3.0] },
        { bone: tibia, p: [0.55, -3.05, 1.95] },
      ],
      width: [2.5, 2.1, 2.0],
      thickness: 0.56,
      up: [0, 0, 1],
      wrap: [{ bone: tibia, sdf: tibiaProximal, margin: 0.12 }],
    },
  ];
  if (opts.cruciates) {
    list.push(
      {
        key: 'acl',
        material: 'ligament',
        boneA: femur,
        boneB: tibia,
        points: [
          { bone: femur, p: [-1.1, 1.75, -2.2] },
          { bone: femur, p: [-0.75, 1.15, -1.45] },
          { bone: tibia, p: [-0.15, 0.05, 0.05] },
          { bone: tibia, p: [0.1, -0.5, 0.85] },
        ],
        width: [1.0, 0.85, 1.1],
        thickness: 0.62,
        twist: -1.1,
        up: [-1, 0, 0],
        wrap: [
          { bone: femur, sdf: femurDistal },
          { bone: tibia, sdf: tibiaProximal },
        ],
      },
      {
        key: 'pcl',
        material: 'ligament',
        boneA: femur,
        boneB: tibia,
        points: [
          { bone: femur, p: [1.15, 1.75, -0.1] },
          { bone: femur, p: [0.85, 1.0, -0.95] },
          { bone: tibia, p: [0.3, -0.25, -1.9] },
          { bone: tibia, p: [0.15, -1.2, -2.25] },
        ],
        width: [1.25, 0.95, 1.1],
        thickness: 0.7,
        twist: 0.9,
        up: [1, 0, 0],
        wrap: [
          { bone: femur, sdf: femurDistal },
          { bone: tibia, sdf: tibiaProximal },
        ],
      },
    );
  }
  if (opts.quadricepsTop !== false) {
    const top = opts.quadricepsTop;
    list.push({
      key: 'quadriceps-tendon',
      material: 'tendon',
      boneA: patella,
      boneB: femur,
      points: [
        { bone: patella, p: [0.15, 5.7, 4.35] },
        { bone: patella, p: [0.12, 6.6, 4.1] },
        { bone: femur, p: [0.06, (6.6 + top) / 2, 3.8] },
        { bone: femur, p: [0.0, top, 3.6] },
      ],
      width: [3.3, 3.15, 3.0],
      thickness: 0.95,
      up: [0, 0, 1],
      capEnd: true,
      wrap: [{ bone: femur, sdf: femurDistal, margin: 0.3 }],
    });
  }
  return list;
}

/** Markers on the lateral epicondyle, patella, tibial tuberosity and the distal lateral shank. */
export function kneeMarkers(prefix: string, shank: 'fibula-cut' | 'none'): MarkerSpec[] {
  const list: MarkerSpec[] = [
    { key: 'lat-epicondyle', bone: `${prefix}femur`, p: [-4.35, 3.8, 0.35], sdf: femurDistal },
    { key: 'patella', bone: `${prefix}patella`, p: [0.2, 4.45, 5.4], sdf: patellaKnee },
    { key: 'tibial-tuberosity', bone: `${prefix}tibia`, p: [0.8, -5.5, 1.8], sdf: tibiaProximal },
  ];
  if (shank === 'fibula-cut') list.push({ key: 'shank', bone: `${prefix}tibia`, p: [-3.8, -9.3, -1.55], sdf: fibulaProximal });
  return list;
}
