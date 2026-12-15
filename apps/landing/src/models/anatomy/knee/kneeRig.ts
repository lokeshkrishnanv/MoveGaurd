/**
 * Knee joint specimen rigs (right knee): truncated femur, tibia and fibula with polished cuts,
 * patella, cartilage, menisci, cruciate and collateral ligaments, patellar and quadriceps tendons and
 * four motion-capture markers. Posed by knee flexion and valgus about the anatomical pivots.
 */
import * as THREE from 'three';
import { KNEE_FEMUR_TOP, femurAxisX, femurAxisZ } from '../bones/knee';
import { legMatrices, NEUTRAL_LEG, type LegPose } from '../rig/leg';
import type { RigDef } from '../rig/rig';
import type { PartSpec } from '../rig/types';
import { kneeLigaments, kneeMarkers } from './softTissue';

export const KNEE_PARTS: readonly PartSpec[] = [
  { key: 'femur', job: 'knee.femur', bone: 'femur', role: 'bone' },
  { key: 'tibia', job: 'knee.tibia', bone: 'tibia', role: 'bone' },
  { key: 'fibula', job: 'knee.fibula', bone: 'tibia', role: 'bone' },
  { key: 'patella', job: 'knee.patella', bone: 'patella', role: 'bone' },
  { key: 'cart-femur', job: 'knee.cart.femur', bone: 'femur', role: 'cartilage' },
  { key: 'cart-tibia', job: 'knee.cart.tibia', bone: 'tibia', role: 'cartilage' },
  { key: 'cart-patella', job: 'knee.cart.patella', bone: 'patella', role: 'cartilage' },
  { key: 'meniscus-medial', job: 'knee.meniscus.medial', bone: 'tibia', role: 'meniscus' },
  { key: 'meniscus-lateral', job: 'knee.meniscus.lateral', bone: 'tibia', role: 'meniscus' },
];

const IDENTITY = new THREE.Matrix4();
const TOP = KNEE_FEMUR_TOP;
const AXIS = new THREE.Vector3(femurAxisX(TOP + 0.5) - femurAxisX(TOP - 0.5), 1, femurAxisZ(TOP + 0.5) - femurAxisZ(TOP - 0.5)).normalize();

/** Knee specimen scale: world units per centimetre. */
export const KNEE_SCALE = 0.074;
/** Overlay extents (cm): axis hints run a little beyond the cut shafts. */
export const KNEE_AXIS_TOP = 14.8;
export const KNEE_AXIS_BOTTOM = -13.6;

export type KneeOverlayKind = 'flexion' | 'alignment';

export interface KneeRigOptions {
  key: string;
  rest: LegPose;
  idle: (t: number, rest: LegPose, out: LegPose) => LegPose;
  tilt: readonly [number, number];
  overlay: KneeOverlayKind;
}

function makeKneeDef(o: KneeRigOptions): RigDef<LegPose> & { overlayKind: KneeOverlayKind } {
  const ligaments = kneeLigaments('', { cruciates: true, quadricepsTop: 8.4 });
  return {
    key: o.key,
    overlayKind: o.overlay,
    scale: KNEE_SCALE,
    parts: KNEE_PARTS,
    ligaments: () => ligaments,
    markers: kneeMarkers('', 'fibula-cut'),
    markerRadius: 0.62,
    rest: o.rest,
    pose: (p, out) => legMatrices(p, IDENTITY, out),
    idle: o.idle,
    clonePose: (p) => ({ ...p }),
    tilt: o.tilt,
    attach: { bone: 'femur', p: [femurAxisX(TOP), TOP, femurAxisZ(TOP)] },
    attachAxis: [AXIS.x, AXIS.y, AXIS.z],
    overlayBounds:
      o.overlay === 'flexion'
        ? { min: [-7.4, KNEE_AXIS_BOTTOM, -5], max: [5, KNEE_AXIS_TOP, 6.5] }
        : { min: [-5.5, KNEE_AXIS_BOTTOM, -4], max: [6, KNEE_AXIS_TOP, 7.8] },
  };
}

const TAU = Math.PI * 2;

/** The hero's default object: a knee in slight flexion with a lateral goniometer overlay. */
export const KNEE_SPECIMEN_DEF = makeKneeDef({
  key: 'knee-specimen',
  rest: { ...NEUTRAL_LEG, kneeFlex: 16 },
  idle: (t, r, out) => {
    Object.assign(out, r);
    out.kneeFlex = r.kneeFlex + 3.2 * Math.sin((t * TAU) / 6.4);
    return out;
  },
  tilt: [-5, 0],
  overlay: 'flexion',
});

/** Knee Alignment: frontal view, mild dynamic valgus (knee-in) breathing around 6 degrees. */
export const KNEE_ALIGNMENT_DEF = makeKneeDef({
  key: 'knee-alignment',
  rest: { ...NEUTRAL_LEG, kneeFlex: 6, kneeValgus: 6 },
  idle: (t, r, out) => {
    Object.assign(out, r);
    out.kneeValgus = r.kneeValgus + 1.8 * Math.sin((t * TAU) / 5.6);
    out.kneeFlex = r.kneeFlex + 1.2 * Math.sin((t * TAU) / 5.6 + 0.6);
    return out;
  },
  tilt: [-1.5, 2.6],
  overlay: 'alignment',
});
