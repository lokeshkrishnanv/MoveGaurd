/**
 * Shared pieces of the leg assemblies (single limb, pelvis + two legs): the mesh parts, soft tissue
 * and motion-capture markers of one leg. Bone names carry a prefix ('' single limb, 'r.' / 'l.').
 * Every leg is authored in the RIGHT knee frame (cm); the left leg's bone matrices carry the mirror.
 */
import * as THREE from 'three';
import type { ModelQuality } from '../../types';
import { femurFull, fibulaFull, footBones, FOOT_FLOOR_Y } from '../bones/limb';
import { kneeLigaments, kneeMarkers } from '../knee/softTissue';
import { tiltQuaternion } from '../rig/rig';
import type { BoneMatrices, LigamentSpec, MarkerSpec, PartSpec, Vec3 } from '../rig/types';

/** Knee-specimen meshes are far finer than an assembly needs: use their coarse variant everywhere. */
const COARSE = { high: 'low', low: 'low' } as const;

export interface LegPartsOptions {
  /**
   * Two-leg assemblies: coarser bone meshes ('limb.*.far') and no knee cartilage or menisci on
   * 'low' (a few pixels wide there), to stay inside the triangle budgets.
   */
  far?: boolean;
}

export function legParts(prefix: string, { far = false }: LegPartsOptions = {}): PartSpec[] {
  const b = (name: string) => `${prefix}${name}`;
  const j = (id: string) => (far ? `${id}.far` : id);
  const detail = far ? { qualities: ['high'] as const } : {};
  return [
    { key: b('femur'), job: j('limb.femur'), bone: b('femur'), role: 'bone' },
    { key: b('tibia'), job: j('limb.tibia'), bone: b('tibia'), role: 'bone' },
    { key: b('fibula'), job: j('limb.fibula'), bone: b('tibia'), role: 'bone' },
    { key: b('foot'), job: j('limb.foot'), bone: b('foot'), role: 'bone' },
    { key: b('patella'), job: 'knee.patella', bone: b('patella'), role: 'bone', quality: COARSE },
    { key: b('cart-femur'), job: 'knee.cart.femur', bone: b('femur'), role: 'cartilage', quality: COARSE, ...detail },
    { key: b('cart-tibia'), job: 'knee.cart.tibia', bone: b('tibia'), role: 'cartilage', quality: COARSE, ...detail },
    { key: b('cart-patella'), job: 'knee.cart.patella', bone: b('patella'), role: 'cartilage', quality: COARSE, ...detail },
    { key: b('meniscus-medial'), job: 'knee.meniscus.medial', bone: b('tibia'), role: 'meniscus', quality: COARSE, ...detail },
    { key: b('meniscus-lateral'), job: 'knee.meniscus.lateral', bone: b('tibia'), role: 'meniscus', quality: COARSE, ...detail },
  ];
}

/**
 * Collateral ligaments and the patellar tendon. The cruciates sit hidden in the notch at assembly
 * scale, and a cut quadriceps tendon stump reads as a stray tab on a whole leg, so both are left out.
 */
export function legLigaments(prefix: string, _quality: ModelQuality): LigamentSpec[] {
  return kneeLigaments(prefix, { cruciates: false, quadricepsTop: false }).map((s) => ({
    ...s,
    key: `${prefix}${s.key}`,
  }));
}

/**
 * Lower-limb marker set (a reduced clinical gait model): greater trochanter, lateral epicondyle,
 * patella, tibial tuberosity, lateral malleolus, heel and second metatarsal head.
 */
export function legMarkers(prefix: string): MarkerSpec[] {
  const femur = `${prefix}femur`, tibia = `${prefix}tibia`, foot = `${prefix}foot`;
  return [
    ...kneeMarkers(prefix, 'none').map((m) => ({ ...m, key: `${prefix}${m.key}` })),
    { key: `${prefix}trochanter`, bone: femur, p: [-5.9, 41.4, -0.4], sdf: femurFull },
    { key: `${prefix}lat-malleolus`, bone: tibia, p: [-3.85, -38.3, -0.95], sdf: fibulaFull },
    { key: `${prefix}heel`, bone: foot, p: [-0.2, -42.3, -5.95], sdf: footBones },
    { key: `${prefix}toe`, bone: foot, p: [1.2, -42.55, 13.4], sdf: footBones },
  ];
}

/** Sole landmarks in the foot frame (cm): contact centre, heel and second toe tip. */
export const SOLE_CENTRE: Vec3 = [0.35, FOOT_FLOOR_Y, 5.6];
export const HEEL_BACK: Vec3 = [-0.2, FOOT_FLOOR_Y, -6.0];
export const TOE_TIP: Vec3 = [1.52, FOOT_FLOOR_Y + 0.4, 18.9];

/**
 * Ankle dorsiflexion (degrees) that keeps the foot flat on a level floor for the given hip and knee
 * flexion and the rig's forward tilt (degrees about x; positive tips the front down).
 */
export function flatFootDorsi(hipFlex: number, kneeFlex: number, tiltX = 0): number {
  return kneeFlex - hipFlex + tiltX;
}

/**
 * Hanger attachment on top of a sphere-like bone end (femoral head) or a flat top (sacrum): returns
 * the point and the canal axis in the bone frame such that the axis is vertical in the hanging,
 * tilted rest pose (so the rod drops straight in).
 */
export function verticalAttach(
  bones: BoneMatrices,
  bone: string,
  tilt: readonly [number, number],
  centre: Vec3,
  radius: number,
): { p: Vec3; axis: Vec3 } {
  const rig = new THREE.Matrix4().makeRotationFromQuaternion(tiltQuaternion(tilt)).multiply(bones.get(bone) ?? new THREE.Matrix4());
  const axis = new THREE.Vector3(0, 1, 0).transformDirection(rig.clone().invert());
  return {
    p: [centre[0] + axis.x * radius, centre[1] + axis.y * radius, centre[2] + axis.z * radius],
    axis: [axis.x, axis.y, axis.z],
  };
}
