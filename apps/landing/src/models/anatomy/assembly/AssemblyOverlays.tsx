/**
 * Analysis overlays of the leg assemblies (rig frame, cm), built once and re-placed every frame after
 * the rig poses:
 * - landing: ground-contact disc, vertical load arrow with its lever arm to the knee, knee goniometer;
 * - squat: depth arc (thigh sweep from standing past parallel) and knee-over-toe tracking lines;
 * - symmetry: left/right load plates with camera-facing L/R labels and a load arrow on each.
 */
import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { ModelMaterialSet } from '../../materials/ModelMaterialSet';
import { OVERLAY_PRIORITY, type RigRuntime } from '../RigModel';
import { OverlayKit, placeDashes, placeDot, type OverlayColor, type OverlayFill } from '../overlays/kit';
import { glyphShape, placeSegment } from '../overlays/primitives';
import { LEG_JOINTS, type LegPose } from '../rig/leg';
import { SOLE_CENTRE, TOE_TIP } from './legParts';
import { CONTACT_RADIUS, LANDING_REST } from './limbRig';
import { LABEL_HEIGHT, LABEL_LATERAL, PLATE, rightLoadShare, SQUAT_GAUGE_OFFSET, type PelvisPose } from './pelvisRig';
import { FOOT_FLOOR_Y } from '../bones/limb';

/** Hairline radius in world units (assemblies are drawn at about a third of the knee's scale). */
const LINE = 0.0036;
const TAU = Math.PI * 2;

const KNEE = new THREE.Vector3(...LEG_JOINTS.knee);
const HIP = new THREE.Vector3(...LEG_JOINTS.hip);
const ANKLE = new THREE.Vector3(...LEG_JOINTS.ankle);
/** Patella front (patella frame), a little proud of the bone so the tracking line floats on it. */
const PATELLA_FRONT = new THREE.Vector3(0.2, 4.2, 6.1);

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _f = new THREE.Vector3();
const _t = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fw = new THREE.Vector3();
const _sd = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _lq = new THREE.Quaternion();
const _cq = new THREE.Quaternion();

interface Kit<P> {
  kit: OverlayKit;
  update: (rt: RigRuntime<P>, camera: THREE.Camera) => void;
}

/** World vertical expressed in the rig frame (undoes the rig's balancing tilt). */
function worldUp<P>(rt: RigRuntime<P>, out: THREE.Vector3): THREE.Vector3 {
  return out.set(0, 1, 0).applyQuaternion(_q.copy(rt.layout.quaternion).invert());
}

/** Arrow (shaft + cone head) from `base` along unit `dir`, `length` long. */
function placeArrow(shaft: THREE.Mesh, head: THREE.Mesh, base: THREE.Vector3, dir: THREE.Vector3, length: number, w: number): void {
  const headLen = Math.min(2.8, length * 0.3);
  _a.copy(base).addScaledVector(dir, length - headLen);
  placeSegment(shaft, base, _a, w);
  placeSegment(head, _a, _b.copy(base).addScaledVector(dir, length), headLen * 0.36);
}

/**
 * Arc + wedge from unit `from` toward unit `to` around `centre` (in the plane of both vectors).
 * Returns the swept angle in radians.
 */
function placeAngle(
  arc: ReturnType<OverlayKit['arc']>,
  wedge: ReturnType<OverlayKit['sector']>,
  centre: THREE.Vector3,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radius: number,
  w: number,
  fallbackNormal: THREE.Vector3,
): number {
  _u.copy(from).normalize();
  _v.copy(to).addScaledVector(_u, -to.dot(_u));
  if (_v.lengthSq() < 1e-8) _v.crossVectors(fallbackNormal, _u);
  _v.normalize();
  const angle = Math.atan2(to.dot(_v), to.dot(_u));
  arc.geo.update(centre, _u, _v, radius, 0, angle, w);
  wedge.geo.update(centre, _u, _v, 0, radius, 0, angle);
  return angle;
}

// ---- 01 Jump & Landing --------------------------------------------------------------------------

function landingKit(set: ModelMaterialSet): Kit<LegPose> {
  const kit = new OverlayKit(set);
  const disc = kit.sector('accentFill', 72);
  const rim = kit.arc('accent', 96);
  const ring = kit.arc('faint', 72);
  const shaft = kit.segment('secondary');
  const head = kit.cone('secondary');
  const cop = kit.dot('secondary');
  const lever = kit.dashes('faint', 7);
  const kneeDot = kit.dot('accent');
  const femurArm = kit.segment('accent');
  const tibiaArm = kit.segment('accent');
  const extension = kit.dashes('faint', 5);
  const arc = kit.arc('secondary');
  const wedge = kit.sector('secondaryFill');
  const pivot = kit.dot('accent');
  const ends = [kit.dot('accent'), kit.dot('accent')];
  const femurDir = HIP.clone().sub(KNEE).normalize();
  const tibiaDir = ANKLE.clone().sub(KNEE).normalize();
  const update = (rt: RigRuntime<LegPose>) => {
    const F = rt.bones.get('femur'), T = rt.bones.get('tibia'), Ft = rt.bones.get('foot');
    if (!F || !T || !Ft) return;
    const w = LINE * rt.cmPerWorld;
    // Floor frame from the (flat) foot.
    _up.set(0, 1, 0).transformDirection(Ft);
    _fw.set(0, 0, 1).transformDirection(Ft);
    _sd.set(1, 0, 0).transformDirection(Ft);
    _c.set(...SOLE_CENTRE).applyMatrix4(Ft).addScaledVector(_up, -0.3);
    disc.geo.update(_c, _sd, _fw, 0, CONTACT_RADIUS, 0, TAU);
    rim.geo.update(_c, _sd, _fw, CONTACT_RADIUS, 0, TAU, w);
    ring.geo.update(_c, _sd, _fw, CONTACT_RADIUS * 0.58, 0, TAU, w * 0.7);
    // Ground reaction: vertical from the centre of pressure (midfoot), growing as the knee gives.
    const base = _d.copy(_c).addScaledVector(_fw, 1.5);
    placeDot(cop, base, w * 3);
    const load = 33 + 1.8 * (rt.pose.kneeFlex - LANDING_REST.kneeFlex);
    placeArrow(shaft, head, base, _up, load, w * 1.5);
    // Lever arm: knee joint centre to the line of the load.
    const k = _t.copy(KNEE).applyMatrix4(F);
    placeDot(kneeDot, k, w * 3);
    const foot = _f.copy(base).addScaledVector(_up, _a.subVectors(k, base).dot(_up));
    placeDashes(lever, k, foot, w * 0.8);
    // Lateral goniometer at the knee (flexion angle).
    const g = _c.set(KNEE.x - 7.5, KNEE.y, KNEE.z).applyMatrix4(F);
    _f.copy(femurDir).transformDirection(F);
    _t.copy(tibiaDir).transformDirection(T);
    placeSegment(femurArm, g, _a.copy(g).addScaledVector(_f, 12), w);
    placeDot(ends[0], _a, w * 2.3);
    placeSegment(tibiaArm, g, _b.copy(g).addScaledVector(_t, 12), w);
    placeDot(ends[1], _b, w * 2.3);
    placeDot(pivot, g, w * 3.2);
    placeDashes(extension, _a.copy(g).addScaledVector(_f, -0.8), _b.copy(g).addScaledVector(_f, -9), w * 0.8);
    _sd.set(-1, 0, 0).transformDirection(F);
    placeAngle(arc, wedge, g, _a.copy(_f).negate(), _t, 5.5, w, _sd);
  };
  return { kit, update };
}

// ---- 02 Squat -----------------------------------------------------------------------------------

function squatKit(set: ModelMaterialSet): Kit<PelvisPose> {
  const kit = new OverlayKit(set);
  const legs = (['r.', 'l.'] as const).map((prefix) => ({
    prefix,
    track: kit.segment('accent'),
    plumb: kit.dashes('faint', 8),
    knee: kit.dot('accent'),
    toe: kit.dot('accent'),
  }));
  const thigh = kit.segment('accent');
  const parallel = kit.dashes('faint', 6);
  const standing = kit.dashes('faint', 4);
  const arc = kit.arc('secondary', 64);
  const wedge = kit.sector('secondaryFill', 56);
  const gaugeEnds = [kit.dot('accent'), kit.dot('accent')];
  const update = (rt: RigRuntime<PelvisPose>) => {
    const w = LINE * rt.cmPerWorld;
    worldUp(rt, _up);
    for (const leg of legs) {
      const P = rt.bones.get(`${leg.prefix}patella`), Ft = rt.bones.get(`${leg.prefix}foot`);
      if (!P || !Ft) continue;
      const k = _a.copy(PATELLA_FRONT).applyMatrix4(P);
      const toe = _b.set(...TOE_TIP).applyMatrix4(Ft);
      placeSegment(leg.track, k, toe, w);
      placeDot(leg.knee, k, w * 3);
      placeDot(leg.toe, toe, w * 2.6);
      // Plumb line from the knee to the floor: where the knee sits relative to the toes.
      const floor = _c.copy(k).addScaledVector(_up, -_d.subVectors(k, toe).dot(_up));
      placeDashes(leg.plumb, k, floor, w * 0.75);
    }
    // Depth gauge lateral to the right knee: thigh sweep from standing (vertical) past parallel.
    const F = rt.bones.get('r.femur');
    if (!F) return;
    const g = _c.set(KNEE.x - SQUAT_GAUGE_OFFSET, KNEE.y, KNEE.z).applyMatrix4(F);
    const h = _d.set(HIP.x - SQUAT_GAUGE_OFFSET, HIP.y, HIP.z).applyMatrix4(F);
    placeSegment(thigh, g, h, w);
    placeDot(gaugeEnds[0], g, w * 3.2);
    placeDot(gaugeEnds[1], h, w * 2.4);
    _t.subVectors(h, g);
    const len = _t.length();
    _t.divideScalar(len);
    // Horizontal "parallel" reference toward the hip side, and the standing (vertical) reference.
    _fw.copy(_t).addScaledVector(_up, -_t.dot(_up));
    if (_fw.lengthSq() < 1e-8) _fw.set(0, 0, -1);
    _fw.normalize();
    placeDashes(parallel, _a.copy(g).addScaledVector(_fw, 1), _b.copy(g).addScaledVector(_fw, len * 0.8), w * 0.8);
    placeDashes(standing, _a.copy(g).addScaledVector(_up, 1), _b.copy(g).addScaledVector(_up, len * 0.42), w * 0.8);
    _sd.set(1, 0, 0);
    placeAngle(arc, wedge, g, _up, _t, len * 0.36, w, _sd);
  };
  return { kit, update };
}

// ---- 05 Symmetry --------------------------------------------------------------------------------

interface PlateSide {
  prefix: 'r.' | 'l.';
  plate: THREE.Mesh;
  outline: THREE.Mesh[];
  label: THREE.Group;
  shaft: THREE.Mesh;
  head: THREE.Mesh;
  cop: THREE.Mesh;
}

const PLATE_TOP = FOOT_FLOOR_Y - PLATE.gap;
const PLATE_CENTRE = new THREE.Vector3(PLATE.centre[0], PLATE_TOP - PLATE.half[1], PLATE.centre[2]);
const PLATE_LOCAL = new THREE.Matrix4().makeTranslation(PLATE_CENTRE.x, PLATE_CENTRE.y, PLATE_CENTRE.z);
const PLATE_CORNERS = [
  [1, 1],
  [1, -1],
  [-1, -1],
  [-1, 1],
].map(([sx, sz]) => new THREE.Vector3(PLATE.centre[0] + sx * PLATE.half[0], PLATE_TOP, PLATE.centre[2] + sz * PLATE.half[2]));
/** Beside the plate on the lateral side (-x in the right-leg frame; the mirror handles the left). */
const LABEL_ANCHOR = new THREE.Vector3(PLATE.centre[0] - LABEL_LATERAL, PLATE_TOP + LABEL_HEIGHT * 0.5 - 0.6, PLATE.centre[2] + 3);
const PLATE_COP = new THREE.Vector3(PLATE.centre[0], PLATE_TOP + 0.05, PLATE.centre[2] - 0.6);

function glyphGeometry(ch: 'L' | 'R'): THREE.ShapeGeometry {
  const g = new THREE.ShapeGeometry(glyphShape(ch, 0.24), 6);
  g.translate(-0.45, -0.7, 0);
  return g;
}

function symmetryKit(set: ModelMaterialSet): Kit<PelvisPose> {
  const kit = new OverlayKit(set);
  // The person's left plate is labelled in the accent (sky), the right in the secondary (lavender).
  const make = (prefix: 'r.' | 'l.', color: OverlayColor, fill: OverlayFill, ch: 'L' | 'R'): PlateSide => {
    const plate = kit.custom(new THREE.BoxGeometry(PLATE.half[0] * 2, PLATE.half[1] * 2, PLATE.half[2] * 2), set.overlays[fill], 3);
    plate.matrixAutoUpdate = false;
    const glyph = kit.custom(glyphGeometry(ch), set.overlays[color], 5);
    glyph.scale.setScalar(LABEL_HEIGHT / 1.4);
    const label = new THREE.Group();
    label.add(glyph);
    kit.group.add(label);
    return {
      prefix,
      plate,
      outline: [kit.segment(color), kit.segment(color), kit.segment(color), kit.segment(color)],
      label,
      shaft: kit.segment(color),
      head: kit.cone(color),
      cop: kit.dot(color),
    };
  };
  const sides = [make('l.', 'accent', 'accentFill', 'L'), make('r.', 'secondary', 'secondaryFill', 'R')];
  const update = (rt: RigRuntime<PelvisPose>, camera: THREE.Camera) => {
    const w = LINE * rt.cmPerWorld;
    const right = rightLoadShare(rt.pose);
    // Labels face the camera: undo the parent's world rotation, then apply the camera's.
    kit.group.getWorldQuaternion(_lq).invert().multiply(camera.getWorldQuaternion(_cq));
    worldUp(rt, _up);
    for (const s of sides) {
      const Ft = rt.bones.get(`${s.prefix}foot`);
      if (!Ft) continue;
      s.plate.matrix.multiplyMatrices(Ft, PLATE_LOCAL);
      s.plate.matrixWorldNeedsUpdate = true;
      for (let i = 0; i < 4; i++) {
        _a.copy(PLATE_CORNERS[i]).applyMatrix4(Ft);
        _b.copy(PLATE_CORNERS[(i + 1) % 4]).applyMatrix4(Ft);
        placeSegment(s.outline[i], _a, _b, w);
      }
      s.label.position.copy(LABEL_ANCHOR).applyMatrix4(Ft);
      s.label.quaternion.copy(_lq);
      const base = _c.copy(PLATE_COP).applyMatrix4(Ft);
      placeDot(s.cop, base, w * 3);
      const share = s.prefix === 'r.' ? right : 1 - right;
      placeArrow(s.shaft, s.head, base, _up, 60 * share, w * 1.5);
    }
  };
  return { kit, update };
}

// ---- Component ----------------------------------------------------------------------------------

export type AssemblyOverlayKind = 'landing' | 'squat' | 'symmetry';

function useKit<P>(runtime: RigRuntime<P>, factory: (set: ModelMaterialSet) => Kit<P>) {
  const camera = useThree((s) => s.camera);
  const k = useMemo(() => factory(runtime.set), [factory, runtime.set]);
  useEffect(() => () => k.kit.dispose(), [k]);
  // Position once immediately (static scenes), then every frame after the rig poses.
  useMemo(() => k.update(runtime, camera), [k, runtime, camera]);
  useFrame((state) => k.update(runtime, state.camera), OVERLAY_PRIORITY);
  return k;
}

export function LandingOverlays({ runtime }: { runtime: RigRuntime<LegPose> }) {
  const k = useKit(runtime, landingKit);
  return <primitive object={k.kit.group} />;
}

export function SquatOverlays({ runtime }: { runtime: RigRuntime<PelvisPose> }) {
  const k = useKit(runtime, squatKit);
  return <primitive object={k.kit.group} />;
}

export function SymmetryOverlays({ runtime }: { runtime: RigRuntime<PelvisPose> }) {
  const k = useKit(runtime, symmetryKit);
  return <primitive object={k.kit.group} />;
}
