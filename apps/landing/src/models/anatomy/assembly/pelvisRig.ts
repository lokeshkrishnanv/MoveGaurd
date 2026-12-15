/**
 * Pelvis + two legs assembly, posable per leg (hip flexion, adduction and rotation, knee flexion and
 * valgus, ankle dorsiflexion). Pelvis frame (cm): origin midway between the hip joint centres, +x the
 * person's left, +y up, +z anterior. The right leg is authored in its knee frame (+x medial = +x
 * here); the left leg is the same leg mirrored in x. Hung from a rod in the top of the sacrum.
 */
import * as THREE from 'three';
import { HIP_HALF_WIDTH, SACRAL_TOP } from '../bones/pelvis';
import { LEG_JOINTS, legMatrices, NEUTRAL_LEG, type LegPose } from '../rig/leg';
import type { RigDef } from '../rig/rig';
import type { BoneMatrices, PartSpec, Vec3 } from '../rig/types';
import { flatFootDorsi, HEEL_BACK, legLigaments, legMarkers, legParts, TOE_TIP, verticalAttach } from './legParts';
import { pelvisBones } from '../bones/pelvis';

export interface PelvisPose {
  r: LegPose;
  l: LegPose;
}

const [HX, HY, HZ] = LEG_JOINTS.hip;
/** Right leg: knee frame -> pelvis frame (femoral head onto the right acetabulum). */
const BASE_R = new THREE.Matrix4().makeTranslation(-HIP_HALF_WIDTH - HX, -HY, -HZ);
/** Left leg: the right leg mirrored in x, femoral head onto the left acetabulum. */
const BASE_L = new THREE.Matrix4()
  .makeTranslation(HIP_HALF_WIDTH, 0, 0)
  .multiply(new THREE.Matrix4().makeScale(-1, 1, 1))
  .multiply(new THREE.Matrix4().makeTranslation(-HX, -HY, -HZ));

const PARTS: readonly PartSpec[] = [
  { key: 'pelvis', job: 'pelvis', bone: 'pelvis', role: 'bone' },
  ...legParts('r.', { far: true }),
  ...legParts('l.', { far: true }),
];

function posePelvis(p: PelvisPose, out: BoneMatrices): BoneMatrices {
  let m = out.get('pelvis');
  if (!m) out.set('pelvis', (m = new THREE.Matrix4()));
  m.identity();
  legMatrices(p.r, BASE_R, out, 'r.');
  legMatrices(p.l, BASE_L, out, 'l.');
  return out;
}

const clonePose = (p: PelvisPose): PelvisPose => ({ r: { ...p.r }, l: { ...p.l } });

/** Rig-frame bounds of foot-frame points of both feet in a pose (for overlay space). */
function feetBounds(rest: PelvisPose, local: readonly Vec3[], pad: Vec3): { min: Vec3; max: Vec3 } {
  const bones = posePelvis(rest, new Map());
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const v = new THREE.Vector3();
  for (const foot of ['r.foot', 'l.foot']) {
    const m = bones.get(foot);
    if (!m) continue;
    for (const p of local) {
      v.set(...p).applyMatrix4(m);
      min.min(v);
      max.max(v);
    }
  }
  return {
    min: [min.x - pad[0], min.y - pad[1], min.z - pad[2]],
    max: [max.x + pad[0], max.y + pad[1], max.z + pad[2]],
  };
}

interface PelvisRigOptions {
  key: string;
  scale: number;
  rest: PelvisPose;
  idle: (t: number, rest: PelvisPose, out: PelvisPose) => PelvisPose;
  tilt: readonly [number, number];
  overlayBounds: { min: Vec3; max: Vec3 };
  hangerDrop?: number;
}

function makePelvisDef(o: PelvisRigOptions): RigDef<PelvisPose> {
  const attach = verticalAttach(posePelvis(o.rest, new Map()), 'pelvis', o.tilt, SACRAL_TOP, 0);
  return {
    key: o.key,
    scale: o.scale,
    parts: PARTS,
    ligaments: (quality) => [...legLigaments('r.', quality), ...legLigaments('l.', quality)],
    markers: [
      ...legMarkers('r.'),
      ...legMarkers('l.'),
      { key: 'asis.l', bone: 'pelvis', p: [11.7, 6.45, 5.6], sdf: pelvisBones },
      { key: 'asis.r', bone: 'pelvis', p: [-11.7, 6.45, 5.6], sdf: pelvisBones },
      { key: 'psis.l', bone: 'pelvis', p: [5.0, 7.95, -8.9], sdf: pelvisBones },
      { key: 'psis.r', bone: 'pelvis', p: [-5.0, 7.95, -8.9], sdf: pelvisBones },
    ],
    markerRadius: 0.95,
    rest: o.rest,
    pose: posePelvis,
    idle: o.idle,
    clonePose,
    tilt: o.tilt,
    attach: { bone: 'pelvis', p: attach.p },
    attachAxis: attach.axis,
    overlayBounds: o.overlayBounds,
    hangerDrop: o.hangerDrop,
  };
}

const TAU = Math.PI * 2;

// ---- 02 Squat -------------------------------------------------------------------------------------

/** Forward (anterior) tilt of the pelvis in the squat, degrees about x. */
const SQUAT_TILT: readonly [number, number] = [18, 0];
const SQUAT_HIP = 113;
const SQUAT_KNEE = 123;
const squatLeg: LegPose = {
  ...NEUTRAL_LEG,
  hipFlex: SQUAT_HIP,
  hipAdd: -4,
  hipRot: -10,
  kneeFlex: SQUAT_KNEE,
  ankleDorsi: flatFootDorsi(SQUAT_HIP, SQUAT_KNEE, SQUAT_TILT[0]),
};
export const SQUAT_REST: PelvisPose = { r: { ...squatLeg }, l: { ...squatLeg } };
/** Lateral offset (cm) of the depth gauge from the right knee. */
export const SQUAT_GAUGE_OFFSET = 9;

/** Rig-frame space of the depth gauge (lateral to the right knee, reaching back to the hip). */
function squatGaugeBounds(): { min: Vec3; max: Vec3 } {
  const F = posePelvis(SQUAT_REST, new Map()).get('r.femur') ?? new THREE.Matrix4();
  const [kx, ky, kz] = LEG_JOINTS.knee;
  const g = new THREE.Vector3(kx - SQUAT_GAUGE_OFFSET, ky, kz).applyMatrix4(F);
  const h = new THREE.Vector3(HX - SQUAT_GAUGE_OFFSET, HY, HZ).applyMatrix4(F);
  const min = g.clone().min(h).subScalar(2);
  const max = g.clone().max(h).addScalar(2);
  return { min: [min.x, min.y, min.z], max: [max.x, max.y, max.z] };
}

/** Deep squat, thighs just below parallel, knees tracking over the turned-out feet (variation 02). */
export const SQUAT_DEF = makePelvisDef({
  key: 'squat',
  // A deep squat is about as deep as it is tall: the largest scale whose width at the default yaw
  // (a near-side view) stays under the 1.6 cap; a longer armature rod keeps the 1.6 minimum height.
  scale: 0.0261,
  rest: SQUAT_REST,
  // A slow, shallow bob at the bottom of the squat; the feet stay flat.
  idle: (t, r, out) => {
    const s = Math.sin((t * TAU) / 5.6);
    for (const side of ['r', 'l'] as const) {
      const o = out[side], b = r[side];
      Object.assign(o, b);
      o.hipFlex = b.hipFlex - 3 * s;
      o.kneeFlex = b.kneeFlex - 4 * s;
      o.ankleDorsi = flatFootDorsi(o.hipFlex, o.kneeFlex, SQUAT_TILT[0]);
    }
    return out;
  },
  tilt: SQUAT_TILT,
  overlayBounds: squatGaugeBounds(),
  hangerDrop: 0.28,
});

// ---- 05 Symmetry ----------------------------------------------------------------------------------

const STAND_HIP = 1.5;
const STAND_KNEE = 3;
const standLeg: LegPose = {
  ...NEUTRAL_LEG,
  hipFlex: STAND_HIP,
  hipAdd: -1.5,
  hipRot: -5,
  kneeFlex: STAND_KNEE,
  ankleDorsi: flatFootDorsi(STAND_HIP, STAND_KNEE),
};
export const SYMMETRY_REST: PelvisPose = { r: { ...standLeg }, l: { ...standLeg } };
/** Hip adduction swing (degrees) of the idle weight shift. */
export const WEIGHT_SHIFT_DEG = 1.4;

/** Load plate under each foot, in the foot frame (cm): centre, half sizes, top surface. */
export const PLATE = { centre: [0.3, 0, 6.2] as Vec3, half: [5.6, 0.55, 15.2] as Vec3, gap: 0.35 };
export const LABEL_HEIGHT = 5.6;
/** Label centre beside each plate, on its lateral (outer) side, in the foot frame (cm). */
export const LABEL_LATERAL = PLATE.half[0] + 4.2;

/** Standing on two load plates, weight shifting gently from side to side (variation 05). */
export const SYMMETRY_DEF = makePelvisDef({
  key: 'symmetry',
  scale: 0.0205,
  rest: SYMMETRY_REST,
  idle: (t, r, out) => {
    const s = Math.sin((t * TAU) / 6.4);
    Object.assign(out.r, r.r);
    Object.assign(out.l, r.l);
    // Both hips swing the same way in the pelvis frame: the pelvis drifts over one foot, then the other.
    out.r.hipAdd = r.r.hipAdd + WEIGHT_SHIFT_DEG * s;
    out.l.hipAdd = r.l.hipAdd - WEIGHT_SHIFT_DEG * s;
    out.r.kneeFlex = r.r.kneeFlex + 0.8 * Math.max(0, -s);
    out.l.kneeFlex = r.l.kneeFlex + 0.8 * Math.max(0, s);
    return out;
  },
  tilt: [0, 0],
  overlayBounds: feetBounds(SYMMETRY_REST, [HEEL_BACK, TOE_TIP], [LABEL_LATERAL + 3, 2.2, 3]),
});

/**
 * Share of the body weight on the right foot implied by a symmetry pose (0.5 = even). Derived from
 * the idle weight shift so the load arrows move with the skeleton; illustrative, not a measurement.
 */
export function rightLoadShare(p: PelvisPose): number {
  const shift = (p.r.hipAdd - SYMMETRY_REST.r.hipAdd - (p.l.hipAdd - SYMMETRY_REST.l.hipAdd)) / (2 * WEIGHT_SHIFT_DEG);
  return 0.5 + 0.08 * Math.max(-1, Math.min(1, shift));
}
