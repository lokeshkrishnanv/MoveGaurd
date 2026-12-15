import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { ModelMaterialSet } from '../../materials/ModelMaterialSet';
import { OVERLAY_PRIORITY, type RigRuntime } from '../RigModel';
import { LEG_JOINTS, type LegPose } from '../rig/leg';
import { OverlayKit, placeChevron, placeDashes, placeDot } from '../overlays/kit';
import { placeSegment } from '../overlays/primitives';
import { KNEE_AXIS_BOTTOM, KNEE_AXIS_TOP, type KneeOverlayKind } from './kneeRig';

/** Hairline radius in world units. */
const LINE = 0.0032;
/** The sagittal reading's axis hint floats this far in front of the knee (cm). */
const HINT_OFFSET = 6.4;

const KNEE_CENTRE = new THREE.Vector3(...LEG_JOINTS.kneeCentre);
const HIP = new THREE.Vector3(...LEG_JOINTS.hip);
const ANKLE = new THREE.Vector3(...LEG_JOINTS.ankle);
const PLATEAU_CENTRE = new THREE.Vector3(0.2, -0.35, -0.2);
/** Femoral and tibial mechanical axes in their bone frames. */
const FEMUR_MECH = HIP.clone().sub(KNEE_CENTRE).normalize();
const TIBIA_MECH = ANKLE.clone().sub(PLATEAU_CENTRE).normalize();

const _c = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();
const _t = new THREE.Vector3();
const _n = new THREE.Vector3();

interface KneeKit {
  kit: OverlayKit;
  update: (rt: RigRuntime<LegPose>) => void;
}

/** Lateral goniometer (flexion arc) and a faint hip-knee-ankle axis hint (sagittal reading). */
function flexionKit(set: ModelMaterialSet): KneeKit {
  const kit = new OverlayKit(set);
  const femurArm = kit.segment('accent');
  const tibiaArm = kit.segment('accent');
  const ref = kit.dashes('faint', 5);
  const arc = kit.arc('secondary');
  const wedge = kit.sector('secondaryFill');
  const pivot = kit.dot('accent');
  const ends = [kit.dot('accent'), kit.dot('accent')];
  const hkaF = kit.dashes('faint', 7);
  const hkaT = kit.dashes('faint', 7);
  const chev = [kit.segment('faint'), kit.segment('faint'), kit.segment('faint'), kit.segment('faint')];
  const update = (rt: RigRuntime<LegPose>) => {
    const F = rt.bones.get('femur'), T = rt.bones.get('tibia');
    if (!F || !T) return;
    const w = LINE * rt.cmPerWorld;
    // Goniometer centred on the flexion axis, lateral to the knee.
    _c.set(-6.9, LEG_JOINTS.knee[1], LEG_JOINTS.knee[2]).applyMatrix4(F);
    _f.set(0, 1, 0).transformDirection(F);
    _t.set(0, -1, 0).transformDirection(T);
    placeSegment(femurArm, _c, _a.copy(_c).addScaledVector(_f, 9), w);
    placeDot(ends[0], _a, w * 2.3);
    placeSegment(tibiaArm, _c, _b.copy(_c).addScaledVector(_t, 9), w);
    placeDot(ends[1], _b, w * 2.3);
    placeDot(pivot, _c, w * 3.4);
    placeDashes(ref, _a.copy(_c).addScaledVector(_f, -0.8), _b.copy(_c).addScaledVector(_f, -8.2), w * 0.8);
    _u.copy(_f).negate();
    _v.copy(_t).addScaledVector(_u, -_t.dot(_u));
    if (_v.lengthSq() < 1e-6) _v.set(0, 0, -1).transformDirection(F);
    _v.normalize();
    const angle = Math.atan2(_t.dot(_v), _t.dot(_u));
    arc.geo.update(_c, _u, _v, 6.2, 0, angle, w);
    wedge.geo.update(_c, _u, _v, 0, 6.2, 0, angle);
    // Mechanical axis hint, faint and dashed, projected in front of the knee (clear of the hanger).
    const top = _a.copy(KNEE_CENTRE).addScaledVector(FEMUR_MECH, (KNEE_AXIS_TOP - 1.4 - KNEE_CENTRE.y) / FEMUR_MECH.y);
    top.z += HINT_OFFSET;
    const kc = _b.copy(KNEE_CENTRE).setZ(KNEE_CENTRE.z + HINT_OFFSET).applyMatrix4(F);
    top.applyMatrix4(F);
    placeDashes(hkaF, kc, top, w * 0.75, 0.5);
    _n.set(1, 0, 0).transformDirection(F);
    placeChevron(chev[0], chev[1], top, _f, _n, 0.9, w * 0.75);
    const pc = _c.copy(PLATEAU_CENTRE).setZ(PLATEAU_CENTRE.z + HINT_OFFSET).applyMatrix4(T);
    const bottom = _u.copy(PLATEAU_CENTRE).addScaledVector(TIBIA_MECH, (KNEE_AXIS_BOTTOM - PLATEAU_CENTRE.y) / TIBIA_MECH.y);
    bottom.z += HINT_OFFSET;
    bottom.applyMatrix4(T);
    placeDashes(hkaT, pc, bottom, w * 0.75, 0.5);
    _v.copy(TIBIA_MECH).transformDirection(T);
    placeChevron(chev[2], chev[3], bottom, _v, _n, 0.9, w * 0.75);
  };
  return { kit, update };
}

/** Frontal hip-knee-ankle axis with the knee-in (valgus) angle, projected in front of the knee. */
function alignmentKit(set: ModelMaterialSet): KneeKit {
  const kit = new OverlayKit(set);
  const femLine = kit.segment('accent');
  const tibLine = kit.segment('accent');
  const ext = kit.dashes('faint', 6);
  const arc = kit.arc('secondary');
  const wedge = kit.sector('secondaryFill');
  const knee = kit.dot('accent');
  const ends = [kit.dot('accent'), kit.dot('accent')];
  const chev = [kit.segment('accent'), kit.segment('accent'), kit.segment('accent'), kit.segment('accent')];
  const OFFSET = 7.2;
  const update = (rt: RigRuntime<LegPose>) => {
    const F = rt.bones.get('femur'), T = rt.bones.get('tibia');
    if (!F || !T) return;
    const w = LINE * rt.cmPerWorld;
    const vertex = _c.copy(KNEE_CENTRE).setZ(KNEE_CENTRE.z + OFFSET).applyMatrix4(F);
    _f.copy(FEMUR_MECH).transformDirection(F);
    _t.copy(TIBIA_MECH).transformDirection(T);
    _n.set(0, 0, 1).transformDirection(F);
    const top = _a.copy(vertex).addScaledVector(_f, (KNEE_AXIS_TOP - KNEE_CENTRE.y) / _f.y);
    placeSegment(femLine, vertex, top, w);
    _v.set(1, 0, 0).transformDirection(F);
    placeChevron(chev[0], chev[1], top, _f, _v, 1.0, w);
    placeDot(ends[0], top, w * 2.2);
    const bottom = _b.copy(vertex).addScaledVector(_t, (vertex.y - KNEE_AXIS_BOTTOM) / -_t.y);
    placeSegment(tibLine, vertex, bottom, w);
    placeChevron(chev[2], chev[3], bottom, _t, _v, 1.0, w);
    placeDot(ends[1], bottom, w * 2.2);
    placeDot(knee, vertex, w * 3.6);
    placeDashes(ext, _a.copy(vertex).addScaledVector(_f, -0.9), _b.copy(vertex).addScaledVector(_f, -9.5), w * 0.8);
    // Knee-in angle measured in the frontal plane of the femur.
    _u.copy(_f).negate().addScaledVector(_n, _f.dot(_n)).normalize();
    const tp = _a.copy(_t).addScaledVector(_n, -_t.dot(_n)).normalize();
    _v.copy(tp).addScaledVector(_u, -tp.dot(_u));
    if (_v.lengthSq() < 1e-8) _v.set(-1, 0, 0).transformDirection(F);
    _v.normalize();
    const angle = Math.atan2(tp.dot(_v), tp.dot(_u));
    arc.geo.update(vertex, _u, _v, 7.6, 0, angle, w);
    wedge.geo.update(vertex, _u, _v, 0, 7.6, 0, angle);
  };
  return { kit, update };
}

export function KneeOverlays({ runtime, kind }: { runtime: RigRuntime<LegPose>; kind: KneeOverlayKind }) {
  const { set } = runtime;
  const k = useMemo(() => (kind === 'flexion' ? flexionKit(set) : alignmentKit(set)), [set, kind]);
  useEffect(() => () => k.kit.dispose(), [k]);
  // Position once immediately (static scenes) and then every frame after the rig poses.
  useMemo(() => k.update(runtime), [k, runtime]);
  useFrame(() => k.update(runtime), OVERLAY_PRIORITY);
  return <primitive object={k.kit.group} />;
}
