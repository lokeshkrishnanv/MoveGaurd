/**
 * Forward kinematics of the synthetic rig.
 *
 * Coordinate convention (shared by every rig function, tested in rig.test.ts):
 * - World landmarks are in metres with the origin at the midpoint of the two hip landmarks and **+y down**
 *   (MediaPipe convention). The body frame is fixed to the floor: **+x = the person's left**, **+z = the
 *   person's back** (the person faces −z, towards a frontal camera). Yaw rotates the body inside this frame.
 * - A frontal camera stands on −z looking at the person, so the person's LEFT hip/knee/ankle appear at a
 *   LARGER image x than the right ones. Left/right are anatomical.
 * - `rigGlobalPose` additionally returns `root`: the hip midpoint in a floor frame with the same axes, the floor
 *   at y = 0 and the neutral feet centred on x = z = 0 (so `root.y` is minus the hip height above the floor).
 *
 * Joint angle semantics (degrees, 0 = neutral standing; see RigPose in types.ts):
 * - hipFlexion: thigh forward relative to the (upright) pelvis; hipAbduction: thigh outward; hipRotation: + internal.
 * - kneeFlexion: shank backward relative to the thigh. ankleFlexion: + dorsiflexion (toes up). When ankleFlexion
 *   is undefined on an upright body the foot is kept flat on the floor (auto-flat); 0 means foot ⟂ shank.
 * - kneeValgus: the frontal-plane knee-in angle (ANALYSIS_SPEC §7 `knee_in_angle_peak` formula) produced by
 *   swivelling the knee about the hip–ankle axis. Hip and ankle positions, segment lengths and the 3D knee
 *   flexion angle are unchanged. Solved in the orthographic frontal plane, or in the image of `opts.camera` when a
 *   frontal camera is given (synthetic sessions), so the measured 2D angle matches the request. Nearly straight
 *   legs cannot reach large values (the knee is on the hip–ankle line); the closest reachable angle is used.
 * - pelvisDrop (leg lengths): used for a leg only when that leg's kneeFlexion is undefined; knee/hip flexion are
 *   then solved (squat coordination: ankle dorsiflexion ≈ 0.29 × knee flexion, foot flat) to give that drop.
 *   Otherwise the explicit angles win and the real drop follows from them.
 * - pelvisShift (hip widths, + toward the person's left): the pelvis moves sideways over planted feet (each leg
 *   chain is tilted about the forward axis through its hip so its ankle keeps its place).
 * - pelvisTilt (+ = right side drops), yaw (+ = turn to the person's left), trunkFlexion (+ forward),
 *   trunkLateral (+ = lean toward the person's left), trunkRotation (+ toward the person's left), neckFlexion
 *   (+ chin down), shoulderFlexion (+ arm forward), shoulderAbduction (+ outward), elbowFlexion (+).
 * - rootLift (m) raises the whole body off the floor; rootForward (m) moves it along its facing direction.
 * - Vertical placement: the lowest landmark (minus a per-landmark clearance radius) touches the floor, so feet
 *   stay on the ground unless `rootLift` > 0. Horizontal placement ('feet' anchor, default): each supporting foot's
 *   ankle stays where it stands in the neutral pose; 'pelvis' anchor keeps the hips above the origin (treadmill).
 */
import type { Landmark, RigPose, Side } from '../types';
import type { BodyProportions, RigCamera, RigPoseExt } from './types';
import { DEG2RAD, clamp, smoothstep } from '../util/math';
import {
  type Frame3,
  type V3,
  add3,
  cross3,
  dot3v,
  madd3,
  normalize3,
  rotate3,
  rotateFrame,
  scale3,
  sub3v,
  v3,
} from '../util/vec3';

/** Segment proportions as fractions of standing height (Winter's anthropometric tables, rounded). */
export const RIG_PROPORTIONS = {
  thigh: 0.245,
  shank: 0.246,
  ankleHeight: 0.039,
  hipJointHeight: 0.53,
  torso: 0.288,
  hipWidth: 0.11,
  shoulderWidth: 0.2,
  upperArm: 0.186,
  forearm: 0.146,
  neck: 0.107,
} as const;

export const DEFAULT_BODY: BodyProportions = { heightM: 1.72 };

export interface RigDimensions {
  heightM: number;
  thighM: number;
  shankM: number;
  /** thigh + shank */
  legLengthM: number;
  torsoM: number;
  hipWidthM: number;
  shoulderWidthM: number;
  upperArmM: number;
  forearmM: number;
  ankleHeightM: number;
  /** hip joint height when standing */
  hipHeightM: number;
  /** scale of small fixed-size features (head, hands, feet) relative to a 1.72 m body */
  s: number;
}

export function rigDimensions(body?: Partial<BodyProportions>): RigDimensions {
  const H = body?.heightM && body.heightM > 0 ? body.heightM : DEFAULT_BODY.heightM;
  const p = RIG_PROPORTIONS;
  return {
    heightM: H,
    thighM: p.thigh * H,
    shankM: p.shank * H,
    legLengthM: (p.thigh + p.shank) * H,
    torsoM: p.torso * H,
    hipWidthM: p.hipWidth * H,
    shoulderWidthM: p.shoulderWidth * H,
    upperArmM: p.upperArm * H,
    forearmM: p.forearm * H,
    ankleHeightM: p.ankleHeight * H,
    hipHeightM: p.hipJointHeight * H,
    s: H / 1.72,
  };
}

// Body-frame axes.
const AX_L = v3(1, 0, 0);
const AX_D = v3(0, 1, 0);
const AX_U = v3(0, -1, 0);
const AX_F = v3(0, 0, -1);
const neg = (a: V3): V3 => scale3(a, -1);

/** Foot geometry for a 1.72 m body (scaled by s). */
const FOOT = { heelHeight: 0.018, toeHeight: 0.015, heelBack: 0.052, toeForward: 0.196, toeOutDeg: 7 };

/** Clearance radius per landmark (m at 1.72 m): how far the body surface extends below a landmark. */
const CLEARANCE: readonly number[] = [
  0.09, 0.09, 0.09, 0.09, 0.09, 0.09, 0.09, 0.09, 0.09, 0.09, 0.09,
  0.07, 0.07, 0.04, 0.04, 0.03, 0.03, 0.015, 0.015, 0.015, 0.015, 0.015, 0.015,
  0.09, 0.09, 0.05, 0.05, 0.04, 0.04, FOOT.heelHeight, FOOT.heelHeight, FOOT.toeHeight, FOOT.toeHeight,
];

/** Head landmark offsets from the head centre (m at 1.72 m): [up, forward, lateral(+left)]. */
const HEAD_OFFSETS: readonly (readonly [number, number, number])[] = [
  [-0.005, 0.105, 0],
  [0.03, 0.088, 0.016],
  [0.032, 0.082, 0.032],
  [0.031, 0.075, 0.046],
  [0.03, 0.088, -0.016],
  [0.032, 0.082, -0.032],
  [0.031, 0.075, -0.046],
  [0, 0, 0.075],
  [0, 0, -0.075],
  [-0.045, 0.088, 0.025],
  [-0.045, 0.088, -0.025],
];

const SIDE_SIGN: Record<Side, number> = { left: 1, right: -1 };
const LEG_IDX: Record<Side, { hip: number; knee: number; ankle: number; heel: number; toe: number }> = {
  left: { hip: 23, knee: 25, ankle: 27, heel: 29, toe: 31 },
  right: { hip: 24, knee: 26, ankle: 28, heel: 30, toe: 32 },
};
const ARM_IDX: Record<Side, { shoulder: number; elbow: number; wrist: number; pinky: number; index: number; thumb: number }> = {
  left: { shoulder: 11, elbow: 13, wrist: 15, pinky: 17, index: 19, thumb: 21 },
  right: { shoulder: 12, elbow: 14, wrist: 16, pinky: 18, index: 20, thumb: 22 },
};

/** Squat coordination: ankle dorsiflexion as a fraction of knee flexion (foot flat, shank leaning forward). */
export const SQUAT_ANKLE_RATIO = 0.29;

export interface LegAngles {
  hipFlexion: number;
  kneeFlexion: number;
  /** undefined → auto-flat foot */
  ankleFlexion: number | undefined;
}

/** Vertical hip-to-ankle distance (fraction of leg length) for sagittal leg angles with an upright pelvis. */
function legHeightLL(hipDeg: number, kneeDeg: number): number {
  const p = RIG_PROPORTIONS;
  const h = p.thigh * Math.cos(hipDeg * DEG2RAD) + p.shank * Math.cos((hipDeg - kneeDeg) * DEG2RAD);
  return h / (p.thigh + p.shank);
}

/**
 * Sagittal leg angles that lower the pelvis by `dropLL` leg lengths with the foot flat (squat coordination).
 * When `hipFlexion` is given it is kept and only the knee is solved.
 */
export function squatLegAngles(dropLL: number, hipFlexion?: number): LegAngles {
  const target = 1 - clamp(dropLL, 0, 0.85);
  if (hipFlexion !== undefined) {
    const a = hipFlexion;
    let lo = Math.max(0, a), hi = Math.min(170, a + 160);
    if (legHeightLL(a, lo) <= target) return { hipFlexion: a, kneeFlexion: lo, ankleFlexion: lo - a };
    for (let i = 0; i < 40; i++) {
      const m = (lo + hi) / 2;
      if (legHeightLL(a, m) > target) lo = m; else hi = m;
    }
    const k = (lo + hi) / 2;
    return { hipFlexion: a, kneeFlexion: k, ankleFlexion: k - a };
  }
  const r = SQUAT_ANKLE_RATIO;
  let lo = 0, hi = 160;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (legHeightLL((1 - r) * m, m) > target) lo = m; else hi = m;
  }
  const k = (lo + hi) / 2;
  return { hipFlexion: (1 - r) * k, kneeFlexion: k, ankleFlexion: r * k };
}

/** Pelvis drop (leg lengths) produced by sagittal leg angles with the foot flat and an upright pelvis. */
export function dropFromLegAngles(hipFlexion: number, kneeFlexion: number): number {
  return 1 - legHeightLL(hipFlexion, kneeFlexion);
}

/** Explicit leg angles for one side, resolving pelvisDrop-driven legs (see header). */
export function resolveLegAngles(pose: RigPose, side: Side): LegAngles {
  const L = side === 'left';
  const knee = L ? pose.kneeFlexionL : pose.kneeFlexionR;
  const hip = L ? pose.hipFlexionL : pose.hipFlexionR;
  const ankle = L ? pose.ankleFlexionL : pose.ankleFlexionR;
  if (knee === undefined && (pose.pelvisDrop ?? 0) > 0) {
    const s = squatLegAngles(pose.pelvisDrop ?? 0, hip);
    return { hipFlexion: s.hipFlexion, kneeFlexion: s.kneeFlexion, ankleFlexion: ankle };
  }
  return { hipFlexion: hip ?? 0, kneeFlexion: knee ?? 0, ankleFlexion: ankle };
}

const num = (v: number | undefined): number => (v !== undefined && Number.isFinite(v) ? v : 0);
const lm = (p: V3, visibility = 1): Landmark => ({ x: p.x, y: p.y, z: p.z, visibility });

interface LegChain {
  hip: V3;
  knee: V3;
  ankle: V3;
  heel: V3;
  toe: V3;
}

export interface RigGlobalOptions {
  /** horizontal anchoring: 'feet' (default, planted feet) or 'pelvis' (hips fixed, e.g. treadmill running) */
  anchor?: 'feet' | 'pelvis';
  /** frontal camera used to solve knee valgus in image space (synthetic sessions) */
  camera?: RigCamera;
  /** skip the valgus solve (positions of hips, feet and root are unaffected by it) */
  skipValgus?: boolean;
}

export interface RigGlobalPose {
  /** 33 world landmarks, hip-centred, body-frame axes (+x person's left, +y down, +z person's back) */
  world: Landmark[];
  /** hip midpoint in the floor frame (floor at y = 0, +y down) */
  root: V3;
}

function isUpright(pose: RigPoseExt): boolean {
  return Math.abs(num(pose.bodyPitch)) < 45 && Math.abs(num(pose.bodyRoll)) < 45;
}

/** Signed frontal knee-in angle (deg) of 2D points per ANALYSIS_SPEC §7; `medial` points toward the other hip. */
export function kneeInAngle2D(
  h: { x: number; y: number },
  k: { x: number; y: number },
  a: { x: number; y: number },
  medial: { x: number; y: number },
): number {
  const tx = k.x - h.x, ty = k.y - h.y;
  const ux = a.x - k.x, uy = a.y - k.y;
  const lt = Math.hypot(tx, ty), lu = Math.hypot(ux, uy);
  if (lt === 0 || lu === 0) return 0;
  const c = clamp((tx * ux + ty * uy) / (lt * lu), -1, 1);
  const theta = (Math.acos(c) * 180) / Math.PI;
  const ex = a.x - h.x, ey = a.y - h.y;
  const le2 = ex * ex + ey * ey;
  const proj = le2 > 0 ? (tx * ex + ty * ey) / le2 : 0;
  const ox = tx - proj * ex, oy = ty - proj * ey;
  const sign = Math.sign(ox * medial.x + oy * medial.y);
  return sign * theta;
}

type Projector = (p: V3) => { x: number; y: number };

/** Swivel the knee about the hip–ankle axis so the projected knee-in angle equals `targetDeg`. */
function solveValgus(chain: LegChain, otherHip: V3, targetDeg: number, project: Projector): V3 {
  const axis = normalize3(sub3v(chain.ankle, chain.hip));
  const rel = sub3v(chain.knee, chain.hip);
  const h2 = project(chain.hip), a2 = project(chain.ankle), o2 = project(otherHip);
  const mx = o2.x - h2.x, my = o2.y - h2.y;
  const ml = Math.hypot(mx, my) || 1;
  const medial = { x: mx / ml, y: my / ml };
  const kneeAt = (sDeg: number): V3 => add3(chain.hip, rotate3(rel, axis, sDeg * DEG2RAD));
  const angleAt = (sDeg: number): number => kneeInAngle2D(h2, project(kneeAt(sDeg)), a2, medial);
  const a0 = angleAt(0);
  if (Math.abs(a0 - targetDeg) < 1e-6) return chain.knee;
  // Orient the swivel so that positive s moves the knee medially.
  const dir = angleAt(10) >= angleAt(-10) ? 1 : -1;
  const want = targetDeg > a0 ? 1 : -1;
  const sMax = 60;
  let lo = 0, hi = sMax;
  const f = (s: number) => angleAt(dir * want * s);
  if ((f(hi) - targetDeg) * want < 0) return kneeAt(dir * want * hi);
  for (let i = 0; i < 28; i++) {
    const m = (lo + hi) / 2;
    if ((f(m) - targetDeg) * want < 0) lo = m; else hi = m;
  }
  return kneeAt(dir * want * ((lo + hi) / 2));
}

/** Full rig evaluation: hip-centred world landmarks plus the hip midpoint in the floor frame. */
export function rigGlobalPose(pose: RigPoseExt, body?: Partial<BodyProportions>, opts: RigGlobalOptions = {}): RigGlobalPose {
  const dim = rigDimensions(body);
  const s = dim.s;
  const upright = isUpright(pose);

  // Pelvis frame: tilt/roll about F, pitch about L, yaw about U (extrinsic, in that order).
  let P: Frame3 = { a: AX_L, b: AX_D, c: AX_F };
  P = rotateFrame(P, AX_F, (num(pose.pelvisTilt) - num(pose.bodyRoll)) * DEG2RAD);
  P = rotateFrame(P, AX_L, num(pose.bodyPitch) * DEG2RAD);
  const yaw = num(pose.yaw) * DEG2RAD;
  P = rotateFrame(P, AX_U, yaw);
  const Lyaw = rotate3(AX_L, AX_U, yaw);
  const Fyaw = rotate3(AX_F, AX_U, yaw);

  const out: V3[] = new Array(33);
  const origin = v3(0, 0, 0);

  // Legs.
  const chains = {} as Record<Side, LegChain>;
  for (const side of ['left', 'right'] as const) {
    const sg = SIDE_SIGN[side];
    const ang = resolveLegAngles(pose, side);
    const abd = num(side === 'left' ? pose.hipAbductionL : pose.hipAbductionR);
    const rot = num(side === 'left' ? pose.hipRotationL : pose.hipRotationR);
    const hip = madd3(origin, P.a, (sg * dim.hipWidthM) / 2);
    let leg = rotateFrame(P, P.c, sg * abd * DEG2RAD);
    leg = rotateFrame(leg, neg(P.a), ang.hipFlexion * DEG2RAD);
    leg = { a: rotate3(leg.a, leg.b, sg * rot * DEG2RAD), b: leg.b, c: rotate3(leg.c, leg.b, sg * rot * DEG2RAD) };
    const knee = madd3(hip, leg.b, dim.thighM);
    const beta = ang.kneeFlexion * DEG2RAD;
    const shank = rotate3(leg.b, leg.a, beta);
    const fShank = rotate3(leg.c, leg.a, beta);
    const ankle = madd3(knee, shank, dim.shankM);
    let footDir: V3, soleN: V3;
    if (ang.ankleFlexion === undefined && upright) {
      const horiz = v3(fShank.x, 0, fShank.z);
      const hd = Math.hypot(horiz.x, horiz.z) > 1e-6 ? normalize3(horiz) : Fyaw;
      footDir = rotate3(hd, AX_D, -sg * FOOT.toeOutDeg * DEG2RAD);
      soleN = AX_D;
    } else {
      const th = num(ang.ankleFlexion) * DEG2RAD;
      footDir = rotate3(rotate3(fShank, leg.a, -th), shank, -sg * FOOT.toeOutDeg * DEG2RAD);
      soleN = rotate3(shank, leg.a, -th);
    }
    const heel = madd3(madd3(ankle, soleN, dim.ankleHeightM - FOOT.heelHeight * s), footDir, -FOOT.heelBack * s);
    const toe = madd3(madd3(ankle, soleN, dim.ankleHeightM - FOOT.toeHeight * s), footDir, FOOT.toeForward * s);
    chains[side] = { hip, knee, ankle, heel, toe };
  }

  // Lateral pelvis shift over planted feet: tilt each leg chain about the forward axis through its hip.
  const shift = num(pose.pelvisShift) * dim.hipWidthM;
  if (shift !== 0 && upright) {
    for (const side of ['left', 'right'] as const) {
      const c = chains[side];
      const v = sub3v(c.ankle, c.hip);
      const vL = dot3v(v, Lyaw), vD = v.y;
      const R = Math.hypot(vL, vD);
      if (R < 1e-6) continue;
      const tau = Math.asin(clamp((vL - shift) / R, -1, 1)) - Math.atan2(vL, vD);
      const rotAbout = (p: V3) => add3(c.hip, rotate3(sub3v(p, c.hip), Fyaw, tau));
      chains[side] = { hip: c.hip, knee: rotAbout(c.knee), ankle: rotAbout(c.ankle), heel: rotAbout(c.heel), toe: rotAbout(c.toe) };
    }
  }

  for (const side of ['left', 'right'] as const) {
    const c = chains[side], ix = LEG_IDX[side];
    out[ix.hip] = c.hip; out[ix.knee] = c.knee; out[ix.ankle] = c.ankle; out[ix.heel] = c.heel; out[ix.toe] = c.toe;
  }

  // Trunk: flexion about lateral, lateral lean about forward, rotation about the trunk's long axis (intrinsic).
  let T: Frame3 = P;
  T = rotateFrame(T, T.a, num(pose.trunkFlexion) * DEG2RAD);
  T = rotateFrame(T, T.c, -num(pose.trunkLateral) * DEG2RAD);
  T = rotateFrame(T, neg(T.b), num(pose.trunkRotation) * DEG2RAD);
  const up = neg(T.b);
  const shoulderMid = madd3(origin, up, dim.torsoM);
  for (const side of ['left', 'right'] as const) {
    const sg = SIDE_SIGN[side], ix = ARM_IDX[side];
    const flex = num(side === 'left' ? pose.shoulderFlexionL : pose.shoulderFlexionR) * DEG2RAD;
    const abd = num(side === 'left' ? pose.shoulderAbductionL : pose.shoulderAbductionR) * DEG2RAD;
    const elbowFlex = num(side === 'left' ? pose.elbowFlexionL : pose.elbowFlexionR) * DEG2RAD;
    const shoulder = madd3(shoulderMid, T.a, (sg * dim.shoulderWidthM) / 2);
    const armDir = rotate3(rotate3(T.b, T.c, sg * abd), neg(T.a), flex);
    const armLat = rotate3(T.a, T.c, sg * abd);
    const elbow = madd3(shoulder, armDir, dim.upperArmM);
    const foreDir = rotate3(armDir, neg(armLat), elbowFlex);
    const wrist = madd3(elbow, foreDir, dim.forearmM);
    const armFwd = normalize3(cross3(foreDir, armLat));
    out[ix.shoulder] = shoulder;
    out[ix.elbow] = elbow;
    out[ix.wrist] = wrist;
    out[ix.pinky] = madd3(madd3(wrist, foreDir, 0.075 * s), armFwd, -0.018 * s);
    out[ix.index] = madd3(madd3(wrist, foreDir, 0.085 * s), armFwd, 0.012 * s);
    out[ix.thumb] = madd3(madd3(wrist, foreDir, 0.045 * s), armFwd, 0.03 * s);
  }

  // Head.
  const Hd = rotateFrame(T, T.a, num(pose.neckFlexion) * DEG2RAD);
  const hUp = neg(Hd.b);
  const headC = madd3(shoulderMid, hUp, RIG_PROPORTIONS.neck * dim.heightM);
  for (let i = 0; i < HEAD_OFFSETS.length; i++) {
    const [u, f, l] = HEAD_OFFSETS[i]!;
    out[i] = madd3(madd3(madd3(headC, hUp, u * s), Hd.c, f * s), Hd.a, l * s);
  }

  // Vertical placement: lowest landmark (minus clearance) on the floor.
  let floorY = -Infinity;
  for (let i = 0; i < 33; i++) floorY = Math.max(floorY, out[i]!.y + CLEARANCE[i]! * s);
  let rx = 0, rz = 0;
  if ((opts.anchor ?? 'feet') === 'feet') {
    const bias = clamp(num(pose.supportBias), -1, 1);
    const contact = { left: 0, right: 0 };
    for (const side of ['left', 'right'] as const) {
      const c = chains[side];
      const bottom = Math.max(c.heel.y + FOOT.heelHeight * s, c.toe.y + FOOT.toeHeight * s);
      contact[side] = 1 - smoothstep(0, 0.03 * s, floorY - bottom);
    }
    let weights = { left: contact.left * (bias < 0 ? 1 + bias : 1), right: contact.right * (bias > 0 ? 1 - bias : 1) };
    if (weights.left + weights.right < 1e-9) weights = contact;
    let wSum = 0;
    for (const side of ['left', 'right'] as const) {
      const w = weights[side];
      if (w <= 0) continue;
      const c = chains[side];
      const neutral = scale3(Lyaw, (SIDE_SIGN[side] * dim.hipWidthM) / 2);
      rx += w * (neutral.x - c.ankle.x);
      rz += w * (neutral.z - c.ankle.z);
      wSum += w;
    }
    if (wSum > 1e-9) { rx /= wSum; rz /= wSum; } else { rx = 0; rz = 0; }
  }
  const fwd = num(pose.rootForward);
  const root = v3(rx + Fyaw.x * fwd, -floorY - num(pose.rootLift), rz + Fyaw.z * fwd);

  // Knee valgus (after placement so a camera can be used).
  if (!opts.skipValgus) {
    const cam = opts.camera && opts.camera.view === 'frontal' ? opts.camera : undefined;
    const project: Projector = cam
      ? (() => {
          const basis = cameraBasis(cam);
          return (p: V3) => projectPoint(add3(p, root), basis);
        })()
      : (p: V3) => ({ x: dot3v(p, Lyaw), y: p.y });
    for (const side of ['left', 'right'] as const) {
      const target = side === 'left' ? pose.kneeValgusL : pose.kneeValgusR;
      if (target === undefined || !Number.isFinite(target)) continue;
      const other = side === 'left' ? chains.right.hip : chains.left.hip;
      out[LEG_IDX[side].knee] = solveValgus(chains[side], other, target, project);
    }
  }

  return { world: out.map((p) => lm(p)), root };
}

// ───────────────────────── Camera helpers (shared with camera.ts) ─────────────────────────

export interface CameraBasis {
  pos: V3;
  /** image right, image down, optical axis (unit vectors in the floor frame) */
  x: V3;
  y: V3;
  z: V3;
  f: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

/** Camera azimuth around the person (rad): 0 = in front, + toward the person's left. */
export function cameraAzimuth(camera: Pick<RigCamera, 'view' | 'facing'>): number {
  const facingLeft = (camera.facing ?? 'left') === 'left';
  if (camera.view === 'frontal') return 0;
  if (camera.view === 'sagittal') return (facingLeft ? 90 : -90) * DEG2RAD;
  return (facingLeft ? 45 : -45) * DEG2RAD;
}

export function cameraBasis(camera: RigCamera): CameraBasis {
  const az = cameraAzimuth(camera);
  const sa = Math.sin(az), ca = Math.cos(az);
  let z = v3(-sa, 0, ca);
  let y = AX_D;
  let x = v3(ca, 0, sa);
  const pitch = num(camera.pitchDeg) * DEG2RAD;
  if (pitch) {
    // Tilt down (+): the optical axis rotates toward +y (down) about the camera x axis.
    z = rotate3(z, x, -pitch);
    y = rotate3(y, x, -pitch);
  }
  const roll = num(camera.rollDeg) * DEG2RAD;
  if (roll) {
    x = rotate3(x, z, -roll);
    y = rotate3(y, z, -roll);
  }
  const pos = madd3(v3(camera.distanceM * sa, -camera.heightM, -camera.distanceM * ca), x, num(camera.lateralOffsetM));
  const f = camera.height / 2 / Math.tan((camera.fovDeg * DEG2RAD) / 2);
  return { pos, x, y, z, f, cx: camera.width / 2, cy: camera.height / 2, width: camera.width, height: camera.height };
}

/** Pixel coordinates of a floor-frame point (depth clamped to ≥ 5 cm). */
export function projectPoint(p: V3, b: CameraBasis): { x: number; y: number; depth: number } {
  const d = sub3v(p, b.pos);
  const Z = Math.max(0.05, dot3v(d, b.z));
  return { x: b.cx + (b.f * dot3v(d, b.x)) / Z, y: b.cy + (b.f * dot3v(d, b.y)) / Z, depth: dot3v(d, b.z) };
}

/** Lowest-landmark ground contact for hip-centred landmarks (used when no root is supplied). */
export function inferRoot(world: readonly Landmark[], body?: Partial<BodyProportions>): V3 {
  const s = rigDimensions(body).s;
  let floorY = -Infinity;
  for (let i = 0; i < 33; i++) {
    const p = world[i];
    if (p && Number.isFinite(p.y)) floorY = Math.max(floorY, p.y + CLEARANCE[i]! * s);
  }
  let rx = 0, rz = 0, wSum = 0;
  for (const side of ['left', 'right'] as const) {
    const ix = LEG_IDX[side];
    const heel = world[ix.heel], toe = world[ix.toe], ankle = world[ix.ankle], hip = world[ix.hip];
    if (!heel || !toe || !ankle || !hip) continue;
    const bottom = Math.max(heel.y + FOOT.heelHeight * s, toe.y + FOOT.toeHeight * s);
    const w = 1 - smoothstep(0, 0.03 * s, floorY - bottom);
    if (w <= 0) continue;
    rx += w * (hip.x - ankle.x);
    rz += w * (hip.z - ankle.z);
    wSum += w;
  }
  if (wSum > 1e-9) { rx /= wSum; rz /= wSum; } else { rx = 0; rz = 0; }
  return v3(rx, Number.isFinite(floorY) ? -floorY : 0, rz);
}
