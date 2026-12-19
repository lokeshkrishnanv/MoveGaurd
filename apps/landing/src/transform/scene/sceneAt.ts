/**
 * sceneAt(p): the whole transformation as a pure function of scroll progress p in [0, 1].
 * Returns every object's world transform, opacity and label visibility. Scrolling backwards therefore
 * reverses exactly, and the same p always gives the same frame (stills, tests, reduced motion).
 *
 * World axes: +x right, +y up, +z toward the viewer. Device-local axes: the phone's display faces +z,
 * its top is +y. During stages 1 and 2 every part lives in device space (assembled position plus an
 * exploded depth offset). From stage 3 some parts leave the device for world layout positions.
 */
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import type { LabelId } from '../content';
import { BEATS, pipelineCount, pipelineOpacityAt, stageAt, stageProgress, type StageIndex } from './stages';
import { catmullRom3, clamp, easeInOutSine, lerp, lerp3, segmentOf, smooth, smoother, window4, type Vec3 } from './math';
import { LANDMARK } from '@moveguard/core';
import { exampleSkeleton } from './skeleton';

export type Quat = readonly [number, number, number, number];

export interface Pose {
  pos: Vec3;
  quat: Quat;
  scale: Vec3;
}

export type PartId =
  | 'display'
  | 'frame'
  | 'flex'
  | 'board'
  | 'soc'
  | 'battery'
  | 'sensor'
  | 'barrel'
  | 'lens0'
  | 'lens1'
  | 'lens2'
  | 'lens3'
  | 'back';

export const PART_IDS: readonly PartId[] = ['display', 'frame', 'flex', 'board', 'soc', 'battery', 'sensor', 'barrel', 'lens0', 'lens1', 'lens2', 'lens3', 'back'];

/** Parts that turn into an interface card (the part fades out as the card fades in, in place). */
export type CardPartId = 'board' | 'battery' | 'back' | 'flex';
export const CARD_PARTS: readonly CardPartId[] = ['board', 'battery', 'back', 'flex'];

export interface PartState extends Pose {
  opacity: number;
  /** 0 = the physical part, 1 = the interface card it becomes. */
  morph: number;
}

export interface LabelState {
  opacity: number;
  anchor: Vec3;
}

export type LayoutName = 'wide' | 'compact';

export interface SceneOptions {
  /** Canvas width / height (default 1.2). Framing distance adapts so each stage fits. */
  aspect?: number;
  /** Portrait layout for narrow screens (default: aspect < 0.95). */
  compact?: boolean;
}

export interface CameraState {
  pos: Vec3;
  target: Vec3;
  fov: number;
  /** Monotonic path parameter (keyframe index + eased segment fraction). */
  s: number;
}

export interface SceneState {
  p: number;
  stage: StageIndex;
  stageT: number;
  layout: LayoutName;
  camera: CameraState;
  device: Pose;
  /** 0 assembled .. 1 fully exploded along the depth axis. */
  explode: number;
  /** explode times the layout's depth scale (device-local multiplier of each part's explode offset). */
  explodeDepth: number;
  parts: Record<PartId, PartState>;
  rays: number;
  sensorGlow: number;
  skeleton: {
    pose: Pose;
    /** Overall launch progress of the sensor points (0 on the sensor, 1 all assembled). */
    lift: number;
    /** Opacity of the points while they sit on the sensor or fly. */
    points: number;
    bones: number;
    /** Size factor of the bone particles (they shrink as the bone lines appear). */
    particles: number;
    features: number;
  };
  /** Battery card content: 0 = explanation, 1 = exercise recommendation. */
  exerciseSwap: number;
  miniFigure: number;
  labels: Record<LabelId, LabelState>;
  /** Number of active pipeline steps (0..6). */
  pipeline: number;
  pipelineOpacity: number;
  connectors: number;
}

export const CAMERA_FOV = 30;
export const PHONE = { w: 0.74, h: 1.52, d: 0.09, r: 0.11 } as const;
export const CARD = { w: 1.3, h: 0.7, d: 0.03 } as const;
/** Natural face size of each card part (its local XY extent), used for the part-to-card morph. */
export const PART_FACE: Record<CardPartId, readonly [number, number]> = {
  board: [0.62, 0.6],
  battery: [0.6, 0.76],
  back: [PHONE.w, PHONE.h],
  flex: [0.34, 0.5],
};
/** Camera position on the phone (device-local x, y) and sensor scale-up during the close-up. */
export const CAMERA_XY = [0.2, 0.55] as const;
/** Skeleton height (standing-normalised units to device units) when shown on the phone. */
export const SKELETON_SCALE = 1.55;
/** Skeleton anchor on the device: in front of the display, feet near its lower edge. */
const SKELETON_ON_DEVICE: Vec3 = [-0.02, -0.66, 0.17];
const SKELETON_YAW = -0.32;

/** How far (device units) the flex cables drop behind their home before they leave the device. */
export const FLEX_BACK_Z = 0.22;

export interface PartDef {
  home: Vec3;
  explodeZ: number;
}

export const PARTS: Record<PartId, PartDef> = {
  display: { home: [0, 0, 0.038], explodeZ: 1.05 },
  frame: { home: [0, 0, 0], explodeZ: 0.5 },
  flex: { home: [-0.12, 0.12, 0.02], explodeZ: 0.26 },
  board: { home: [0.02, 0.36, 0], explodeZ: 0 },
  soc: { home: [-0.08, 0.36, -0.018], explodeZ: -0.04 },
  battery: { home: [0, -0.34, 0], explodeZ: -0.02 },
  sensor: { home: [CAMERA_XY[0], CAMERA_XY[1], -0.02], explodeZ: -0.36 },
  barrel: { home: [CAMERA_XY[0], CAMERA_XY[1], -0.028], explodeZ: -0.62 },
  lens0: { home: [CAMERA_XY[0], CAMERA_XY[1], -0.034], explodeZ: -0.8 },
  lens1: { home: [CAMERA_XY[0], CAMERA_XY[1], -0.036], explodeZ: -0.92 },
  lens2: { home: [CAMERA_XY[0], CAMERA_XY[1], -0.038], explodeZ: -1.04 },
  lens3: { home: [CAMERA_XY[0], CAMERA_XY[1], -0.04], explodeZ: -1.16 },
  back: { home: [0, 0, -0.042], explodeZ: -1.45 },
};

interface DeviceKey {
  p: number;
  pos: Vec3;
  rot: Vec3;
  s: number;
}

interface CameraKey {
  p: number;
  target: Vec3;
  size: readonly [number, number];
  dir: Vec3;
}

interface Layout {
  device: readonly DeviceKey[];
  explodeScale: number;
  cards: Record<CardPartId, { stage3?: Pose; stage4: Pose }>;
  camera: readonly CameraKey[];
}

const PI = Math.PI;

function yawPose(pos: Vec3, yaw: number, s = 1): Pose {
  const q = new Quaternion().setFromEuler(new Euler(0, yaw, 0));
  return { pos, quat: [q.x, q.y, q.z, q.w], scale: [s, s, s] };
}

const WIDE: Layout = {
  device: [
    { p: 0, pos: [0, 0, 0], rot: [0.1, -0.45, 0.03], s: 1 },
    { p: 0.015, pos: [0, 0, 0], rot: [0.1, -0.45, 0.03], s: 1 },
    { p: 0.15, pos: [0, 0.02, 0], rot: [0.15, PI - 0.5, 0], s: 1 },
    { p: 0.2, pos: [0, 0.02, 0], rot: [0.17, PI - 0.6, 0], s: 1 },
    { p: 0.4, pos: [0.08, 0.05, 0], rot: [0.22, PI - 1.04, 0], s: 1 },
    { p: 0.52, pos: [0.08, 0.05, 0], rot: [0.24, PI - 1.1, 0], s: 1 },
    { p: 0.645, pos: [-0.35, -0.02, -0.45], rot: [0, 0.16, 0], s: 1.38 },
    { p: 0.76, pos: [-0.35, -0.02, -0.45], rot: [0, 0.16, 0], s: 1.38 },
    { p: 0.9, pos: [0, -0.02, -0.4], rot: [0, 0, 0], s: 1.22 },
    { p: 1, pos: [0, -0.02, -0.4], rot: [0, 0, 0], s: 1.22 },
  ],
  explodeScale: 1,
  cards: {
    board: { stage3: yawPose([1.62, 0.6, 0.05], -0.22), stage4: yawPose([1.72, 0.6, 0], -0.26) },
    battery: { stage3: yawPose([1.62, -0.58, 0.05], -0.22), stage4: yawPose([1.72, -0.6, 0], -0.26) },
    back: { stage4: yawPose([-1.72, -0.6, 0], 0.26) },
    flex: { stage4: yawPose([-1.72, 0.6, 0], 0.26) },
  },
  camera: [
    { p: 0, target: [0, 0, 0], size: [1.7, 2.05], dir: [0, 0.07, 1] },
    { p: 0.18, target: [0, 0.02, 0], size: [1.7, 2.05], dir: [0.04, 0.1, 1] },
    { p: 0.42, target: [0.12, 0.08, 0], size: [3.5, 2.45], dir: [0.1, 0.16, 1] },
    { p: 0.505, target: [0, 0, 0], size: [1.55, 1.25], dir: [0.08, 0.12, 1] }, // target filled from the lens region
    { p: 0.645, target: [0.6, 0, -0.15], size: [4.15, 2.65], dir: [0, 0.06, 1] },
    { p: 0.76, target: [0.62, 0, -0.15], size: [4.15, 2.6], dir: [0, 0.05, 1] },
    { p: 0.92, target: [0, 0, -0.12], size: [4.95, 2.55], dir: [0, 0.04, 1] },
    { p: 1, target: [0, 0, -0.12], size: [4.95, 2.55], dir: [0, 0.04, 1] },
  ],
};

const COMPACT: Layout = {
  device: [
    { p: 0, pos: [0, 0, 0], rot: [0.1, -0.45, 0.03], s: 1 },
    { p: 0.015, pos: [0, 0, 0], rot: [0.1, -0.45, 0.03], s: 1 },
    { p: 0.15, pos: [0, 0.02, 0], rot: [0.15, PI - 0.5, 0], s: 1 },
    { p: 0.2, pos: [0, 0.02, 0], rot: [0.2, PI - 0.6, 0.1], s: 1 },
    { p: 0.4, pos: [0, 0.05, 0], rot: [0.5, PI - 0.95, 0.42], s: 1 },
    { p: 0.52, pos: [0, 0.05, 0], rot: [0.52, PI - 1.0, 0.44], s: 1 },
    { p: 0.645, pos: [0, 0.78, -0.45], rot: [0, 0.12, 0], s: 1.02 },
    { p: 0.76, pos: [0, 0.78, -0.45], rot: [0, 0.12, 0], s: 1.02 },
    { p: 0.9, pos: [0, 0.98, -0.45], rot: [0, 0, 0], s: 0.94 },
    { p: 1, pos: [0, 0.98, -0.45], rot: [0, 0, 0], s: 0.94 },
  ],
  explodeScale: 0.8,
  cards: {
    board: { stage3: yawPose([-0.7, -0.78, 0.05], 0), stage4: yawPose([-0.7, -0.42, 0], 0) },
    battery: { stage3: yawPose([0.7, -0.78, 0.05], 0), stage4: yawPose([0.7, -0.42, 0], 0) },
    back: { stage4: yawPose([0.7, -1.38, 0], 0) },
    flex: { stage4: yawPose([-0.7, -1.38, 0], 0) },
  },
  camera: [
    { p: 0, target: [0, 0, 0], size: [1.5, 2.0], dir: [0, 0.07, 1] },
    { p: 0.18, target: [0, 0.02, 0], size: [1.5, 2.0], dir: [0.04, 0.1, 1] },
    { p: 0.42, target: [0, 0.05, 0], size: [2.4, 2.9], dir: [0.06, 0.12, 1] },
    { p: 0.505, target: [0, 0, 0], size: [1.3, 1.3], dir: [0.06, 0.1, 1] },
    { p: 0.645, target: [0, 0.02, -0.15], size: [2.9, 3.45], dir: [0, 0.05, 1] },
    { p: 0.76, target: [0, 0.02, -0.15], size: [2.9, 3.45], dir: [0, 0.05, 1] },
    { p: 0.92, target: [0, -0.2, -0.12], size: [2.85, 4.0], dir: [0, 0.04, 1] },
    { p: 1, target: [0, -0.2, -0.12], size: [2.85, 4.0], dir: [0, 0.04, 1] },
  ],
};

// ───────────────────────── transforms ─────────────────────────

const _m = new Matrix4();
const _m2 = new Matrix4();
const _v = new Vector3();
const _v2 = new Vector3();
const _q = new Quaternion();
const _q2 = new Quaternion();
const _s = new Vector3();
const _e = new Euler();

function poseMatrix(pose: Pose, out: Matrix4): Matrix4 {
  return out.compose(_v.set(...pose.pos), _q.set(...pose.quat), _s.set(...pose.scale));
}

function fromMatrix(m: Matrix4): Pose {
  m.decompose(_v, _q, _s);
  return { pos: [_v.x, _v.y, _v.z], quat: [_q.x, _q.y, _q.z, _q.w], scale: [_s.x, _s.y, _s.z] };
}

/** parent * local */
export function composePose(parent: Pose, local: Pose): Pose {
  poseMatrix(parent, _m);
  poseMatrix(local, _m2);
  return fromMatrix(_m.multiply(_m2));
}

export function transformPoint(pose: Pose, local: Vec3): [number, number, number] {
  poseMatrix(pose, _m);
  _v2.set(...local).applyMatrix4(_m);
  return [_v2.x, _v2.y, _v2.z];
}

function blendPose(a: Pose, b: Pose, t: number): Pose {
  if (t <= 0) return a;
  if (t >= 1) return b;
  _q.set(...a.quat).slerp(_q2.set(...b.quat), t);
  return { pos: lerp3(a.pos, b.pos, t), quat: [_q.x, _q.y, _q.z, _q.w], scale: lerp3(a.scale, b.scale, t) };
}

const IDENTITY_Q: Quat = [0, 0, 0, 1];
const ONE: Vec3 = [1, 1, 1];

function devicePose(layout: Layout, p: number): Pose {
  const keys = layout.device;
  const { i, t } = segmentOf(keys, p);
  const a = keys[i]!;
  const b = keys[Math.min(i + 1, keys.length - 1)]!;
  const k = smoother(t, 0, 1);
  const rot = lerp3(a.rot, b.rot, k);
  _q.setFromEuler(_e.set(rot[0], rot[1], rot[2], 'XYZ'));
  const s = lerp(a.s, b.s, k);
  return { pos: lerp3(a.pos, b.pos, k), quat: [_q.x, _q.y, _q.z, _q.w], scale: [s, s, s] };
}

function explodeAt(p: number): number {
  return smoother(p, BEATS.explode[0], BEATS.explode[1]) * (1 - smoother(p, BEATS.reassemble[0], BEATS.reassemble[1]));
}

/** Sensor scale-up during the camera-input close-up, so its pixel grid reads. */
export function sensorBoost(p: number): number {
  return 1 + 1.7 * window4(p, 0.44, 0.5, 0.57, 0.64);
}

function localPartPose(id: PartId, explode: number, layout: Layout, p: number, leaveExplode = 0): Pose {
  const def = PARTS[id];
  const z = def.home[2] + (def.explodeZ * Math.max(explode, leaveExplode)) * layout.explodeScale;
  const s = id === 'sensor' ? sensorBoost(p) : 1;
  return { pos: [def.home[0], def.home[1], z], quat: IDENTITY_Q, scale: [s, s, s] };
}

// ───────────────────────── camera ─────────────────────────

function fitDistance(size: readonly [number, number], aspect: number, fovDeg: number): number {
  const t = Math.tan(((fovDeg / 2) * PI) / 180);
  return Math.max(size[1] / 2 / t, size[0] / 2 / (t * Math.max(0.2, aspect))) * 1.04;
}

const lensFocusCache = new Map<LayoutName, Vec3>();
function lensFocus(name: LayoutName, layout: Layout): Vec3 {
  const hit = lensFocusCache.get(name);
  if (hit) return hit;
  const p = 0.505;
  const dev = devicePose(layout, p);
  const e = explodeAt(p) * layout.explodeScale;
  const mid = (PARTS.sensor.explodeZ + PARTS.lens1.explodeZ) / 2;
  const v = transformPoint(dev, [CAMERA_XY[0], CAMERA_XY[1], -0.03 + mid * e]);
  lensFocusCache.set(name, v);
  return v;
}

function cameraAt(name: LayoutName, layout: Layout, p: number, aspect: number): CameraState {
  const keys = layout.camera;
  const n = keys.length;
  const focus = lensFocus(name, layout);
  const targetOf = (k: CameraKey, i: number): Vec3 => (i === 3 ? focus : k.target);
  const posOf = (i: number): Vec3 => {
    const k = keys[Math.max(0, Math.min(n - 1, i))]!;
    const tgt = targetOf(k, Math.max(0, Math.min(n - 1, i)));
    const d = fitDistance(k.size, aspect, CAMERA_FOV);
    const l = Math.hypot(k.dir[0], k.dir[1], k.dir[2]) || 1;
    return [tgt[0] + (k.dir[0] / l) * d, tgt[1] + (k.dir[1] / l) * d, tgt[2] + (k.dir[2] / l) * d];
  };
  const tgtOf = (i: number): Vec3 => {
    const j = Math.max(0, Math.min(n - 1, i));
    return targetOf(keys[j]!, j);
  };
  const { i, t } = segmentOf(keys, p);
  const e = easeInOutSine(t);
  return {
    pos: catmullRom3(posOf(i - 1), posOf(i), posOf(i + 1), posOf(i + 2), e),
    target: catmullRom3(tgtOf(i - 1), tgtOf(i), tgtOf(i + 1), tgtOf(i + 2), e),
    fov: CAMERA_FOV,
    s: i + e,
  };
}

// ───────────────────────── labels ─────────────────────────

const LABEL_ANCHORS: Record<'lens' | 'assembly' | 'sensor' | 'processing' | 'casing' | 'electronics', { part: PartId; local: Vec3 }> = {
  lens: { part: 'lens1', local: [0, 0.06, 0] },
  assembly: { part: 'barrel', local: [0, -0.09, 0] },
  sensor: { part: 'sensor', local: [0, 0.07, 0] },
  processing: { part: 'soc', local: [0, 0, -0.02] },
  casing: { part: 'frame', local: [PHONE.w / 2, PHONE.h / 2 - 0.25, 0] },
  electronics: { part: 'flex', local: [0, -0.2, 0] },
};
const STAGE2_LABEL_ORDER = ['lens', 'assembly', 'sensor', 'processing', 'casing', 'electronics'] as const;

// ───────────────────────── main ─────────────────────────

function finite(p: number): number {
  return clamp(Number.isFinite(p) ? p : 0);
}

export function layoutFor(opts: SceneOptions = {}): LayoutName {
  const aspect = opts.aspect ?? 1.2;
  return (opts.compact ?? aspect < 0.95) ? 'compact' : 'wide';
}

export function sceneAt(pIn: number, opts: SceneOptions = {}): SceneState {
  const p = finite(pIn);
  const aspect = opts.aspect && opts.aspect > 0 ? opts.aspect : 1.2;
  const name = layoutFor(opts);
  const layout = name === 'compact' ? COMPACT : WIDE;

  const device = devicePose(layout, p);
  const explode = explodeAt(p);

  // Skeleton sits in front of the device display (it is only visible from stage 3 on).
  const skel = exampleSkeleton();
  const yawQ = new Quaternion().setFromEuler(new Euler(0, SKELETON_YAW, 0));
  const skeletonPose = composePose(device, {
    pos: SKELETON_ON_DEVICE,
    quat: [yawQ.x, yawQ.y, yawQ.z, yawQ.w],
    scale: [SKELETON_SCALE, SKELETON_SCALE, SKELETON_SCALE],
  });

  const parts = {} as Record<PartId, PartState>;
  for (const id of PART_IDS) {
    // The back glass keeps its exploded spacing while it slides out in stage 4. The flex cables lie just
    // under the display, so they first drop behind the device (never across the screen) before leaving.
    const leave = id === 'back' ? smooth(p, BEATS.cardsOut[0], BEATS.cardsOut[0] + 0.05) * 0.35 : 0;
    let local = localPartPose(id, explode, layout, p, leave);
    if (id === 'flex') {
      const back = FLEX_BACK_Z * smooth(p, BEATS.flexBack[0], BEATS.flexBack[1]);
      local = { ...local, pos: [local.pos[0], local.pos[1], local.pos[2] - back] };
    }
    parts[id] = { ...composePose(device, local), opacity: 1, morph: 0 };
  }

  // Board -> risk card (stage 3, settles in stage 4).
  {
    const c = layout.cards.board;
    const w = smoother(p, BEATS.boardOut[0], BEATS.boardOut[1]);
    const settle = smoother(p, BEATS.settle[0], BEATS.settle[1]);
    const target = blendPose(c.stage3!, c.stage4, settle);
    parts.board = { ...blendPose(parts.board, target, w), opacity: 1, morph: smooth(p, BEATS.boardMorph[0], BEATS.boardMorph[1]) };
  }
  // Battery -> explanation card (stage 3) -> exercise recommendation (stage 4).
  {
    const c = layout.cards.battery;
    const w = smoother(p, BEATS.batteryOut[0], BEATS.batteryOut[1]);
    const settle = smoother(p, BEATS.settle[0], BEATS.settle[1]);
    const target = blendPose(c.stage3!, c.stage4, settle);
    parts.battery = { ...blendPose(parts.battery, target, w), opacity: 1, morph: smooth(p, BEATS.batteryMorph[0], BEATS.batteryMorph[1]) };
  }
  // Back glass -> Risk Passport preview, flex cables -> progress chart (stage 4). Both leave from behind
  // the display: they move out first and come forward to the card plane only in the second half of the
  // move, once clear of the phone's outline.
  for (const id of ['back', 'flex'] as const) {
    const w = id === 'flex' ? smoother(p, BEATS.flexOut[0], BEATS.flexOut[1]) : smoother(p, BEATS.cardsOut[0], BEATS.cardsOut[1]);
    const from = parts[id];
    const to = layout.cards[id].stage4;
    const pose = blendPose(from, to, w);
    const pos: Vec3 = w > 0 && w < 1 ? [pose.pos[0], pose.pos[1], lerp(from.pos[2], to.pos[2], smooth(w, 0.5, 1))] : pose.pos;
    parts[id] = { ...pose, pos, opacity: 1, morph: smooth(p, BEATS.cardsMorph[0], BEATS.cardsMorph[1]) };
  }
  // Processing module: flies to the right knee and becomes the movement features.
  {
    const knee = LANDMARK.RIGHT_KNEE;
    const kneeLocal: Vec3 = [skel.joints[knee * 3]!, skel.joints[knee * 3 + 1]!, skel.joints[knee * 3 + 2]! + 0.04];
    const kneeWorld = transformPoint(skeletonPose, kneeLocal);
    const w = smoother(p, BEATS.socFly[0], BEATS.socFly[1]);
    const shrink = 1 - 0.85 * smooth(p, BEATS.socFly[0] + 0.02, BEATS.socFly[1]);
    const base = parts.soc;
    const tgt: Pose = { pos: kneeWorld, quat: device.quat, scale: [shrink * device.scale[0], shrink * device.scale[0], shrink * device.scale[0]] };
    const blended = blendPose(base, tgt, w);
    parts.soc = { ...blended, scale: lerp3(base.scale, tgt.scale, w), opacity: 1 - smooth(p, BEATS.features[0], BEATS.features[1] - 0.01), morph: 0 };
  }

  // Labels
  const labels = {} as Record<LabelId, LabelState>;
  STAGE2_LABEL_ORDER.forEach((id, i) => {
    const a = LABEL_ANCHORS[id];
    const [l0, l1, l2, l3] = BEATS.labels;
    const d = i * 0.012;
    labels[id] = { opacity: window4(p, l0 + d, l1 + d, l2, l3), anchor: transformPoint(parts[a.part], a.local) };
  });
  const j = skel.joints;
  const nose = LANDMARK.NOSE;
  labels.landmarks = {
    opacity: window4(p, ...BEATS.landmarksLabel),
    anchor: transformPoint(skeletonPose, [j[nose * 3]!, j[nose * 3 + 1]! + 0.04, j[nose * 3 + 2]!]),
  };
  const lk = LANDMARK.LEFT_KNEE;
  const rk = LANDMARK.RIGHT_KNEE;
  const readouts = window4(p, ...BEATS.readouts);
  labels.kneeL = { opacity: readouts, anchor: transformPoint(skeletonPose, [j[lk * 3]!, j[lk * 3 + 1]!, j[lk * 3 + 2]!]) };
  labels.kneeR = { opacity: readouts, anchor: transformPoint(skeletonPose, [j[rk * 3]!, j[rk * 3 + 1]!, j[rk * 3 + 2]!]) };
  // Stage 4 keeps one readable measurement, anchored at the knee it describes.
  labels.measures = { opacity: smooth(p, BEATS.measures[0], BEATS.measures[1]), anchor: labels.kneeR.anchor };

  return {
    p,
    stage: stageAt(p),
    stageT: stageProgress(p),
    layout: name,
    camera: cameraAt(name, layout, p, aspect),
    device,
    explode,
    explodeDepth: explode * layout.explodeScale,
    parts,
    rays: window4(p, ...BEATS.rays),
    sensorGlow: window4(p, ...BEATS.sensorGlow),
    skeleton: {
      pose: skeletonPose,
      lift: ramp01(p, BEATS.lift[0], BEATS.lift[1]),
      points: smooth(p, BEATS.sensorGlow[0], BEATS.sensorGlow[1]),
      bones: smooth(p, BEATS.bones[0], BEATS.bones[1]),
      particles: 1 - smooth(p, BEATS.bones[0] + 0.01, BEATS.bones[1] + 0.01),
      features: smooth(p, BEATS.features[0], BEATS.features[1]),
    },
    exerciseSwap: smooth(p, BEATS.exerciseSwap[0], BEATS.exerciseSwap[1]),
    miniFigure: smooth(p, BEATS.exerciseSwap[0] + 0.02, BEATS.exerciseSwap[1] + 0.02),
    labels,
    pipeline: pipelineCount(p),
    pipelineOpacity: pipelineOpacityAt(p),
    connectors: smooth(p, BEATS.connectors[0], BEATS.connectors[1]),
  };
}

function ramp01(p: number, a: number, b: number): number {
  return clamp((p - a) / (b - a));
}

// ───────────────────────── points (sensor pixels -> skeleton) ─────────────────────────

/** Half size of the sensor's active pixel area in sensor-local units (matches the sensor mesh). */
export const SENSOR_ACTIVE_HALF = 0.046;
/** Sensor-local z of the active face (it faces the back of the phone, -z). */
export const SENSOR_FACE_Z = -0.0125;

const _ps = new Matrix4();
const _pk = new Matrix4();
const _a = new Vector3();
const _b = new Vector3();

/**
 * World position and size factor of every travelling point for a scene state. Pure: writes into the
 * given arrays only. Points launch from the feet up, follow a gentle arc and land on the skeleton.
 */
export function writePoints(
  state: SceneState,
  layout: { count: number; targets: Float32Array; pixels: Float32Array; size: Float32Array; isLandmark: Uint8Array; order: Float32Array },
  outPos: Float32Array,
  outSize: Float32Array,
): void {
  poseMatrix(state.parts.sensor, _ps);
  poseMatrix(state.skeleton.pose, _pk);
  const { lift, points, particles } = state.skeleton;
  const span = 0.55;
  for (let i = 0; i < layout.count; i++) {
    const startT = layout.order[i]! * (1 - span);
    const t = clamp((lift - startT) / span);
    const k = t * t * (3 - 2 * t);
    _a.set(layout.pixels[i * 2]! * 2 * SENSOR_ACTIVE_HALF, layout.pixels[i * 2 + 1]! * 2 * SENSOR_ACTIVE_HALF, SENSOR_FACE_Z - 0.004).applyMatrix4(_ps);
    _b.set(layout.targets[i * 3]!, layout.targets[i * 3 + 1]!, layout.targets[i * 3 + 2]!).applyMatrix4(_pk);
    // Quadratic arc: lift toward the viewer and up, proportional to the distance travelled.
    const d = _a.distanceTo(_b);
    const mx = (_a.x + _b.x) / 2;
    const my = (_a.y + _b.y) / 2 + d * 0.22;
    const mz = (_a.z + _b.z) / 2 + d * 0.3;
    const u = 1 - k;
    outPos[i * 3] = u * u * _a.x + 2 * u * k * mx + k * k * _b.x;
    outPos[i * 3 + 1] = u * u * _a.y + 2 * u * k * my + k * k * _b.y;
    outPos[i * 3 + 2] = u * u * _a.z + 2 * u * k * mz + k * k * _b.z;
    const onSensor = 0.42 + 0.58 * k;
    // Bone particles hand over to the bone lines: they shrink only once landed (continuous in k).
    const fade = layout.isLandmark[i] ? 1 : 1 - k * (1 - particles);
    outSize[i] = layout.size[i]! * onSensor * points * fade;
  }
}
