/**
 * Lower limb assembly (right leg: femur, patella, tibia, fibula, foot, knee cartilage, menisci,
 * collateral ligaments and tendons) posable by hip and knee flexion and ankle dorsiflexion.
 * Jump & Landing: the limb at ground contact of a landing, knee about 45 degrees flexed, ankle
 * dorsiflexed, the foot flat on the floor. Hung from a rod in the top of the femoral head.
 */
import * as THREE from 'three';
import { FEMORAL_HEAD, FEMORAL_HEAD_RADIUS } from '../bones/limb';
import { legMatrices, NEUTRAL_LEG, type LegPose } from '../rig/leg';
import type { RigDef } from '../rig/rig';
import { flatFootDorsi, legLigaments, legMarkers, legParts, SOLE_CENTRE, verticalAttach } from './legParts';

const IDENTITY = new THREE.Matrix4();
const TAU = Math.PI * 2;

/** World units per centimetre (about 85 cm of limb hangs about 2 world units tall). */
export const LIMB_SCALE = 0.0218;
/** Forward tilt of the hanging limb (degrees about x), a partial balance of the bent leg. */
const TILT: readonly [number, number] = [6, 0];
/** Ground-contact disc radius (cm) around the sole centre. */
export const CONTACT_RADIUS = 10.5;

const HIP = 28;
const KNEE = 46;

export const LANDING_REST: LegPose = {
  ...NEUTRAL_LEG,
  hipFlex: HIP,
  kneeFlex: KNEE,
  ankleDorsi: flatFootDorsi(HIP, KNEE, TILT[0]),
};

const restBones = legMatrices(LANDING_REST, IDENTITY, new Map());
const attach = verticalAttach(restBones, 'femur', TILT, FEMORAL_HEAD, FEMORAL_HEAD_RADIUS);
const sole = new THREE.Vector3(...SOLE_CENTRE).applyMatrix4(restBones.get('foot') ?? IDENTITY);

/** Single right limb in the landing posture (variation 01, Jump & Landing). */
export const JUMP_LANDING_DEF: RigDef<LegPose> = {
  key: 'jump-landing',
  scale: LIMB_SCALE,
  parts: legParts(''),
  ligaments: (quality) => legLigaments('', quality),
  markers: legMarkers(''),
  markerRadius: 0.95,
  rest: LANDING_REST,
  pose: (p, out) => legMatrices(p, IDENTITY, out),
  // Load absorption: the knee and hip give a little and recover, the foot stays flat.
  idle: (t, r, out) => {
    const s = Math.sin((t * TAU) / 5.2);
    Object.assign(out, r);
    out.kneeFlex = r.kneeFlex + 3.5 * s;
    out.hipFlex = r.hipFlex + 2 * s;
    out.ankleDorsi = flatFootDorsi(out.hipFlex, out.kneeFlex, TILT[0]);
    return out;
  },
  clonePose: (p) => ({ ...p }),
  tilt: TILT,
  attach: { bone: 'femur', p: attach.p },
  attachAxis: attach.axis,
  // Contact disc on the floor and the lateral goniometer at the knee.
  overlayBounds: {
    min: [Math.min(sole.x - CONTACT_RADIUS, -13), sole.y - 0.6, sole.z - CONTACT_RADIUS],
    max: [sole.x + CONTACT_RADIUS, sole.y + 0.6, sole.z + CONTACT_RADIUS],
  },
};
