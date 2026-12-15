/**
 * Procedural motion clips for the synthetic rig. Each returns explicit joint angles (no pelvisDrop-driven legs),
 * so the truth values used by tests are exactly what the rig renders. Timing per rep (seconds):
 * - standing: quiet stance with millimetre sway (any t).
 * - squat (2.4 s): stand 0.2 → descent 1.0 → bottom at 1.2 (single smooth turning point) → ascent 1.0 → stand.
 *   depth 1 = 0.38 LL pelvis drop (≈ 97° knee flexion); valgus and trunk lean scale with depth; fatigue drift
 *   grows with `rep` (full at rep index 7): +6° valgus, −25% depth, +6° trunk flexion.
 * - single_leg_squat (3.0 s): weight shift 0.2–0.6 (pelvis 0.45 HW over the stance foot), free leg lifted 0.35–0.6
 *   and held forward about 12 cm off the floor, descent to the bottom at 1.6 (depth 1 = 0.28 LL), ascent to 2.5, free
 *   foot down by 2.8. Stance side alternates per rep (left first) unless `stanceSide` is set. Free-side pelvic drop
 *   `pelvicDrop` (deg). `supportBias` keeps the stance foot as the horizontal anchor while the other foot lifts.
 * - jump_landing (3.4 s): stand 0.5 → countermovement (0.22 LL) to 0.85 → propulsion and heel rise → takeoff 1.1 →
 *   flight 0.4 s (hip parabola) → toe contact at 1.5 with the foot 6° toes-down and a 40 ms heel drop → flexion by
 *   `landingFlexion` over ≈0.3 s (contact flexion ≈ 0.42 × landingFlexion) → 0.1 s hold → rise → sway decaying over
 *   ≈1 s. `contactOffsetSec` (+ = right foot later): the later foot is tucked just enough to stay clear and touches
 *   down exactly at contact + offset; from then on it shares the first leg's angles (so it lands more flexed, with a
 *   smaller excursion; truth reports per-side values). Valgus, trunk lean and weight shift peak with the flexion.
 * - running (one stride = 120 / cadence s): in-place treadmill gait; φ = 0 left initial contact, φ = 0.07 left foot
 *   flat (lowest ankle = the analysis "strike"), stance until 0.36, right leg half a stride later. `overstride`
 *   sets the ankle's forward offset from the hip at the strike (LL); `verticalOscillation` the hip range (LL).
 */
import type { RigPose, Side } from '../types';
import type { BodyProportions, MotionClipId, MotionClipParams } from './types';
import { RIG_PROPORTIONS, SQUAT_ANKLE_RATIO, rigDimensions, squatLegAngles } from './kinematics';
import { DEG2RAD, clamp, easeInOut, lerp, periodicSpline, smoothstep } from '../util/math';

export interface ResolvedClipParams {
  kneeValgusL: number;
  kneeValgusR: number;
  landingFlexion: number;
  trunkLateral: number;
  trunkFlexion: number;
  weightShift: number;
  depth: number;
  fatigueDrift: number;
  contactOffsetSec: number;
  cadence: number;
  overstride: number;
  verticalOscillation: number;
  stanceSide: Side | 'alternate';
  pelvicDrop: number;
}

const DEFAULT_TRUNK_FLEXION: Record<MotionClipId, number> = {
  standing: 0,
  squat: 25,
  single_leg_squat: 20,
  jump_landing: 15,
  running: 7,
};

const fin = (v: number | undefined, d: number): number => (v !== undefined && Number.isFinite(v) ? v : d);

/** Clip parameters with every default filled in (these are what the clip actually uses). */
export function resolveClipParams(clip: MotionClipId, params: MotionClipParams = {}): ResolvedClipParams {
  return {
    kneeValgusL: fin(params.kneeValgusL, 0),
    kneeValgusR: fin(params.kneeValgusR, 0),
    landingFlexion: clamp(fin(params.landingFlexion, 62), 5, 110),
    trunkLateral: fin(params.trunkLateral, 0),
    trunkFlexion: fin(params.trunkFlexion, DEFAULT_TRUNK_FLEXION[clip]),
    weightShift: fin(params.weightShift, 0),
    depth: clamp(fin(params.depth, 1), 0, 1.3),
    fatigueDrift: clamp(fin(params.fatigueDrift, 0), 0, 1),
    contactOffsetSec: clamp(fin(params.contactOffsetSec, 0), -0.2, 0.2),
    cadence: clamp(fin(params.cadence, 170), 120, 220),
    overstride: clamp(fin(params.overstride, 0.12), 0, 0.45),
    verticalOscillation: clamp(fin(params.verticalOscillation, 0.085), 0.03, 0.2),
    stanceSide: params.stanceSide ?? 'alternate',
    pelvicDrop: fin(params.pelvicDrop, 3),
  };
}

export const SQUAT_FULL_DROP_LL = 0.38;
export const SINGLE_LEG_FULL_DROP_LL = 0.28;

export const CLIP_TIMING = {
  squat: { repSec: 2.4, descentStart: 0.2, bottom: 1.2, ascentEnd: 2.2 },
  single_leg_squat: { repSec: 3.0, shiftStart: 0.2, liftStart: 0.35, liftEnd: 0.6, bottom: 1.6, ascentEnd: 2.5, lowerEnd: 2.8 },
  jump_landing: { repSec: 3.4, cmStart: 0.5, cmBottom: 0.85, extendEnd: 1.05, takeoff: 1.1, flightSec: 0.4, contact: 1.5 },
  running: { contactPhase: 0, strikePhase: 0.07, toeOffPhase: 0.36 },
} as const;

/** Rep (or stride) duration in seconds. */
export function clipRepDuration(clip: MotionClipId, params?: MotionClipParams): number {
  switch (clip) {
    case 'squat': return CLIP_TIMING.squat.repSec;
    case 'single_leg_squat': return CLIP_TIMING.single_leg_squat.repSec;
    case 'jump_landing': return CLIP_TIMING.jump_landing.repSec;
    case 'running': return 120 / resolveClipParams('running', params).cadence;
    default: return 2;
  }
}

/** Fatigue drift level 0..1 for a rep index (full effect from rep index 7). */
export function driftLevel(p: ResolvedClipParams, rep = 0): number {
  return p.fatigueDrift * clamp(rep / 7, 0, 1);
}

/** Stance side of a single-leg squat rep. */
export function singleLegStance(p: ResolvedClipParams, rep = 0): Side {
  if (p.stanceSide === 'left' || p.stanceSide === 'right') return p.stanceSide;
  return rep % 2 === 0 ? 'left' : 'right';
}

const sym = (pose: RigPose, key: 'hipFlexion' | 'kneeFlexion' | 'ankleFlexion' | 'shoulderFlexion' | 'shoulderAbduction' | 'elbowFlexion', v: number): void => {
  (pose as Record<string, number>)[`${key}L`] = v;
  (pose as Record<string, number>)[`${key}R`] = v;
};

function standingPose(t: number, p: ResolvedClipParams): RigPose {
  const pose: RigPose = {
    pelvisShift: 0.012 * Math.sin(2 * Math.PI * 0.23 * t),
    trunkLateral: 0.4 * Math.sin(2 * Math.PI * 0.17 * t + 0.6),
    trunkFlexion: p.trunkFlexion,
  };
  sym(pose, 'hipFlexion', 0);
  sym(pose, 'kneeFlexion', 0);
  sym(pose, 'ankleFlexion', 0);
  sym(pose, 'shoulderAbduction', 6);
  sym(pose, 'elbowFlexion', 10);
  return pose;
}

/** Squat depth fraction 0..1 at rep time t. */
export function squatPhase(t: number): number {
  const T = CLIP_TIMING.squat;
  if (t <= T.descentStart || t >= T.ascentEnd) return 0;
  if (t <= T.bottom) return easeInOut((t - T.descentStart) / (T.bottom - T.descentStart));
  return easeInOut((T.ascentEnd - t) / (T.ascentEnd - T.bottom));
}

/** Pelvis drop (LL) at the bottom of a squat rep. */
export function squatBottomDrop(p: ResolvedClipParams, rep = 0): number {
  return SQUAT_FULL_DROP_LL * p.depth * (1 - 0.25 * driftLevel(p, rep));
}

function squatPose(t: number, p: ResolvedClipParams, rep: number): RigPose {
  const ph = squatPhase(t);
  const drift = driftLevel(p, rep);
  const drop = squatBottomDrop(p, rep) * ph;
  const legs = squatLegAngles(drop);
  const vw = Math.pow(ph, 1.5);
  const trunkFlexion = (p.trunkFlexion + 6 * drift) * ph;
  const pose: RigPose = {
    pelvisDrop: drop,
    pelvisShift: p.weightShift * ph,
    trunkFlexion,
    trunkLateral: p.trunkLateral * ph,
    neckFlexion: -0.5 * trunkFlexion,
    kneeValgusL: (p.kneeValgusL + 6 * drift) * vw,
    kneeValgusR: (p.kneeValgusR + 6 * drift) * vw,
  };
  sym(pose, 'hipFlexion', legs.hipFlexion);
  sym(pose, 'kneeFlexion', legs.kneeFlexion);
  sym(pose, 'ankleFlexion', legs.ankleFlexion ?? 0);
  sym(pose, 'shoulderFlexion', 10 + 70 * ph);
  sym(pose, 'shoulderAbduction', 6);
  sym(pose, 'elbowFlexion', 12 + 8 * ph);
  return pose;
}

/** Single-leg squat descent fraction 0..1. */
export function singleLegPhase(t: number): number {
  const T = CLIP_TIMING.single_leg_squat;
  if (t <= T.liftEnd || t >= T.ascentEnd) return 0;
  if (t <= T.bottom) return easeInOut((t - T.liftEnd) / (T.bottom - T.liftEnd));
  return easeInOut((T.ascentEnd - t) / (T.ascentEnd - T.bottom));
}

export function singleLegBottomDrop(p: ResolvedClipParams, rep = 0): number {
  return SINGLE_LEG_FULL_DROP_LL * p.depth * (1 - 0.2 * driftLevel(p, rep));
}

function singleLegPose(t: number, p: ResolvedClipParams, rep: number): RigPose {
  const T = CLIP_TIMING.single_leg_squat;
  const stance = singleLegStance(p, rep);
  const free: Side = stance === 'left' ? 'right' : 'left';
  const sg = stance === 'left' ? 1 : -1;
  const drift = driftLevel(p, rep);
  const shiftW = t < T.ascentEnd ? smoothstep(T.shiftStart, T.liftEnd, t) : 1 - smoothstep(T.ascentEnd, T.repSec - 0.05, t);
  const liftW = t < T.ascentEnd ? smoothstep(T.liftStart, T.liftEnd, t) : 1 - smoothstep(T.ascentEnd, T.lowerEnd, t);
  const ph = singleLegPhase(t);
  const drop = singleLegBottomDrop(p, rep) * ph;
  const legs = squatLegAngles(drop);
  const tilt = sg * p.pelvicDrop * (0.4 * liftW + 0.6 * ph);
  const trunkFlexion = p.trunkFlexion * ph;
  const valgus = ((stance === 'left' ? p.kneeValgusL : p.kneeValgusR) + 5 * drift) * Math.pow(ph, 1.5);
  const S = stance === 'left' ? 'L' : 'R';
  const Fr = free === 'left' ? 'L' : 'R';
  // Free leg: lifts straight up first (knee = 2 × hip), then is held forward (knee = 0.4 × hip); hip flexion is
  // solved so the foot stays ~12 cm above the floor while the stance leg squats.
  const stanceExt = legExtentH(legs.hipFlexion, legs.kneeFlexion, 0);
  const freeAnkle = -10 * liftW;
  const kneeRatio = 2 - 1.6 * liftW;
  const freeExt = (a: number) => legExtentH(a, kneeRatio * a, freeAnkle - (kneeRatio - 1) * a);
  const target = stanceExt - 0.07 * liftW;
  let freeHip = 0;
  if (freeExt(0) > target) {
    let lo = 0, hi = 115;
    for (let i = 0; i < 32; i++) {
      const m = (lo + hi) / 2;
      if (freeExt(m) > target) lo = m; else hi = m;
    }
    freeHip = hi;
  }
  const pose: Record<string, number> = {
    supportBias: liftW > 0 ? sg : 0,
    pelvisDrop: drop,
    pelvisShift: sg * 0.45 * shiftW + p.weightShift * ph,
    pelvisTilt: tilt,
    trunkFlexion,
    // cancel the trunk tilt inherited from the pelvis, then add the requested lean
    trunkLateral: tilt + p.trunkLateral * ph,
    neckFlexion: -0.5 * trunkFlexion,
    [`hipFlexion${S}`]: legs.hipFlexion,
    [`kneeFlexion${S}`]: legs.kneeFlexion,
    [`ankleFlexion${S}`]: legs.ankleFlexion ?? 0,
    [`kneeValgus${S}`]: valgus,
    [`hipFlexion${Fr}`]: freeHip,
    [`kneeFlexion${Fr}`]: kneeRatio * freeHip,
    [`ankleFlexion${Fr}`]: freeAnkle,
  };
  sym(pose as RigPose, 'shoulderAbduction', 6 + 18 * liftW);
  sym(pose as RigPose, 'shoulderFlexion', 10 + 25 * liftW);
  sym(pose as RigPose, 'elbowFlexion', 15);
  return pose as RigPose;
}

// ─────────────────────────────── Jump landing ───────────────────────────────

export interface JumpTiming {
  /** toe-contact time of each foot within the rep, s */
  contact: Record<Side, number>;
  /** time of peak knee flexion of each leg within the rep, s */
  peak: Record<Side, number>;
  takeoff: number;
  /** knee flexion at toe contact and its excursion, deg */
  contactFlexion: number;
  excursion: number;
  timeToPeak: number;
}

export function jumpTiming(p: ResolvedClipParams, rep = 0): JumpTiming {
  const J = CLIP_TIMING.jump_landing;
  const drift = driftLevel(p, rep);
  const excursion = Math.max(10, p.landingFlexion - 8 * drift);
  const contactFlexion = clamp(0.42 * excursion, 8, 32);
  const timeToPeak = 0.18 + 0.002 * excursion;
  const off = p.contactOffsetSec;
  const contact = { left: J.contact + (off < 0 ? -off : 0), right: J.contact + (off > 0 ? off : 0) };
  // The later leg follows the first leg's landing trajectory once it touches down, so both legs peak together.
  const peakT = J.contact + timeToPeak;
  return {
    contact,
    peak: { left: Math.max(peakT, contact.left), right: Math.max(peakT, contact.right) },
    takeoff: J.takeoff,
    contactFlexion,
    excursion,
    timeToPeak,
  };
}

/** Knee flexion of one leg after its own contact (τ ≥ 0). */
function landingKnee(tau: number, jt: JumpTiming): number {
  const peak = jt.contactFlexion + jt.excursion;
  if (tau <= jt.timeToPeak) return jt.contactFlexion + jt.excursion * Math.sin((Math.PI / 2) * clamp(tau / jt.timeToPeak, 0, 1));
  const holdEnd = jt.timeToPeak + 0.1;
  if (tau <= holdEnd) return peak;
  const riseEnd = holdEnd + 0.45;
  if (tau <= riseEnd) return lerp(peak, 6, easeInOut((tau - holdEnd) / 0.45));
  return lerp(6, 0, smoothstep(riseEnd, 1.75, tau));
}

/**
 * Jump-landing leg angles for one side at rep time t (explicit ankle). The first foot down follows the base
 * trajectory; the later foot uses the same angles plus a tuck (extra hip/knee flexion) that vanishes exactly at
 * its own contact, so after touchdown both feet stay planted with identical angles.
 */
export function jumpLeg(t: number, side: Side, p: ResolvedClipParams, jt: JumpTiming): { hip: number; knee: number; ankle: number; valgusW: number } {
  void p;
  const J = CLIP_TIMING.jump_landing;
  const g = jumpLegBase(t, jt);
  const ts = jt.contact[side];
  if (ts <= J.contact + 1e-9) return g;
  const valgusW = t >= ts ? g.valgusW * smoothstep(ts, ts + 0.05, t) : 0;
  if (t >= ts + 0.04) return { ...g, valgusW };
  const w = smoothstep(J.contact - 0.3, J.contact - 0.15, t);
  const basePitch = g.ankle - (g.knee - g.hip);
  // Foot pitch: 6° toes-down at touchdown, then its own 40 ms heel drop.
  const pitch = t < ts ? lerp(basePitch, -6, w) : -6 * (1 - smoothstep(ts, ts + 0.04, t));
  // Required clearance above the first foot: descending at 1.5 m/s, at most 12 cm (in units of body height).
  const clearance = t < ts ? (w * Math.min(0.12, 1.5 * (ts - t))) / 1.72 : 0;
  const target = legExtentH(g.hip, g.knee, basePitch) - clearance;
  const ext = (d: number) => legExtentH(g.hip + 0.5 * d, g.knee + d, pitch);
  let delta = 0;
  if (ext(0) > target) {
    let lo = 0, hi = 110;
    for (let i = 0; i < 32; i++) {
      const m = (lo + hi) / 2;
      if (ext(m) > target) lo = m; else hi = m;
    }
    delta = hi;
  }
  const knee = g.knee + delta, hip = g.hip + 0.5 * delta;
  return { hip, knee, ankle: knee - hip + pitch, valgusW };
}

/** Vertical hip-to-floor extent of a sagittal leg (units of body height) with the foot pitched `pitch` deg. */
function legExtentH(hip: number, knee: number, pitch: number): number {
  const P = RIG_PROPORTIONS;
  return P.thigh * Math.cos(hip * DEG2RAD) + P.shank * Math.cos((hip - knee) * DEG2RAD) + footDrop(pitch, 1 / 1.72, P.ankleHeight);
}

function jumpLegBase(t: number, jt: JumpTiming): { hip: number; knee: number; ankle: number; valgusW: number } {
  const J = CLIP_TIMING.jump_landing;
  const r = SQUAT_ANKLE_RATIO;
  const ts = J.contact;
  if (t < J.cmStart) return { hip: 0, knee: 0, ankle: 0, valgusW: 0 };
  if (t < J.takeoff) {
    const cm = t <= J.cmBottom ? easeInOut((t - J.cmStart) / (J.cmBottom - J.cmStart)) : 1 - easeInOut((t - J.cmBottom) / (J.extendEnd - J.cmBottom));
    const legs = squatLegAngles(0.22 * Math.max(0, cm));
    const flat = legs.ankleFlexion ?? 0;
    return { hip: legs.hipFlexion, knee: legs.kneeFlexion, ankle: lerp(flat, -30, smoothstep(0.95, J.takeoff, t)), valgusW: 0 };
  }
  if (t < ts) {
    // Flight: slight tuck, then reach for the floor.
    let knee = lerp(0, 14, smoothstep(J.takeoff, 1.3, t));
    knee = lerp(knee, jt.contactFlexion, smoothstep(1.3, ts, t));
    let hip = lerp(0, 16, smoothstep(J.takeoff, 1.3, t));
    hip = lerp(hip, (1 - r) * jt.contactFlexion, smoothstep(1.3, ts, t));
    // Foot pitched 6° toes-down relative to the floor at touchdown (forefoot first, heel drop within 40 ms).
    const ankle = lerp(-30, r * jt.contactFlexion - 6, smoothstep(J.takeoff, ts, t));
    return { hip, knee, ankle, valgusW: 0 };
  }
  const tau = t - ts;
  const knee = landingKnee(tau, jt);
  const peak = jt.contactFlexion + jt.excursion;
  const holdEnd = jt.timeToPeak + 0.1;
  const base = tau <= holdEnd ? jt.contactFlexion : 6;
  const valgusW = clamp((knee - base) / Math.max(1e-6, peak - base), 0, 1);
  const ankle = r * knee - 6 * (1 - smoothstep(0, 0.04, tau));
  return { hip: (1 - r) * knee, knee, ankle, valgusW };
}

/** Bottom-of-foot height below the ankle (m) for a foot pitched δ deg relative to flat (+ toes up). */
function footDrop(deltaDeg: number, s: number, ankleH: number): number {
  const d = deltaDeg * DEG2RAD;
  const heel = (ankleH - 0.018 * s) * Math.cos(d) + 0.052 * s * Math.sin(d) + 0.018 * s;
  const toe = (ankleH - 0.015 * s) * Math.cos(d) - 0.196 * s * Math.sin(d) + 0.015 * s;
  return Math.max(heel, toe);
}

/** Hip height above the floor (m) when the lower foot of sagittal leg angles touches the floor (upright pelvis). */
function supportHeight(legs: { hip: number; knee: number; ankle: number }[], body?: Partial<BodyProportions>): number {
  const dim = rigDimensions(body);
  let h = 0;
  for (const g of legs) {
    const leg = dim.thighM * Math.cos(g.hip * DEG2RAD) + dim.shankM * Math.cos((g.hip - g.knee) * DEG2RAD);
    const delta = g.ankle - (g.knee - g.hip);
    h = Math.max(h, leg + footDrop(delta, dim.s, dim.ankleHeightM));
  }
  return h;
}

function jumpPose(t: number, p: ResolvedClipParams, rep: number, body?: Partial<BodyProportions>): RigPose {
  const J = CLIP_TIMING.jump_landing;
  const jt = jumpTiming(p, rep);
  const L = jumpLeg(t, 'left', p, jt);
  const R = jumpLeg(t, 'right', p, jt);
  const drift = driftLevel(p, rep);
  // Flight: the hips follow a parabola between takeoff and first contact.
  let rootLift = 0;
  const tc = Math.min(jt.contact.left, jt.contact.right);
  if (t > J.takeoff && t < tc) {
    const tau = (t - J.takeoff) / (tc - J.takeoff);
    const at = (tt: number) => supportHeight([jumpLeg(tt, 'left', p, jt), jumpLeg(tt, 'right', p, jt)], body);
    const h0 = at(J.takeoff), h1 = at(tc);
    const hmax = (9.81 * (tc - J.takeoff) ** 2) / 8;
    const hip = h0 + (h1 - h0) * tau + 4 * hmax * tau * (1 - tau);
    rootLift = Math.max(0, hip - supportHeight([L, R], body));
  }
  const cm = t >= J.cmStart && t < J.takeoff
    ? (t <= J.cmBottom ? easeInOut((t - J.cmStart) / (J.cmBottom - J.cmStart)) : 1 - easeInOut((t - J.cmBottom) / (J.extendEnd - J.cmBottom)))
    : 0;
  const w = Math.max(L.valgusW, R.valgusW);
  const tPeak = Math.min(jt.peak.left, jt.peak.right);
  const env = t > tPeak ? Math.exp(-(t - tPeak) / 0.3) * Math.sin(2 * Math.PI * 1.6 * (t - tPeak)) : 0;
  const trunkFlexion = 20 * Math.max(0, cm) + p.trunkFlexion * w;
  // Arms: back swing in the countermovement, up through takeoff, forward for balance on landing.
  let shoulder: number;
  if (t < J.cmStart) shoulder = 8;
  else if (t < J.cmBottom) shoulder = lerp(8, -50, easeInOut((t - J.cmStart) / (J.cmBottom - J.cmStart)));
  else if (t < J.takeoff) shoulder = lerp(-50, 160, easeInOut((t - J.cmBottom) / (J.takeoff - J.cmBottom)));
  else if (t < tc) shoulder = lerp(160, 50, easeInOut((t - J.takeoff) / (tc - J.takeoff)));
  else shoulder = lerp(50, 8, smoothstep(tc + 0.3, tc + 1.2, t));
  const pose: RigPose = {
    rootLift,
    pelvisShift: p.weightShift * w + 0.05 * env,
    trunkFlexion,
    trunkLateral: p.trunkLateral * w + 1.2 * env,
    neckFlexion: -0.5 * trunkFlexion,
    hipFlexionL: L.hip, kneeFlexionL: L.knee, ankleFlexionL: L.ankle,
    hipFlexionR: R.hip, kneeFlexionR: R.knee, ankleFlexionR: R.ankle,
    kneeValgusL: (p.kneeValgusL + 4 * drift) * Math.pow(L.valgusW, 1.2),
    kneeValgusR: (p.kneeValgusR + 4 * drift) * Math.pow(R.valgusW, 1.2),
  };
  sym(pose, 'shoulderFlexion', shoulder);
  sym(pose, 'shoulderAbduction', 8 + 10 * w);
  sym(pose, 'elbowFlexion', 15 + 10 * w);
  return pose;
}

// ─────────────────────────────── Running ───────────────────────────────

/** Ankle forward offset (LL) at the strike for a hip flexion, with the strike knee angle. */
function strikeOffsetLL(hipDeg: number, kneeDeg: number): number {
  const P = RIG_PROPORTIONS;
  return (P.thigh * Math.sin(hipDeg * DEG2RAD) + P.shank * Math.sin((hipDeg - kneeDeg) * DEG2RAD)) / (P.thigh + P.shank);
}

const RUN_STRIKE_KNEE = 26;

function runKeys(overstride: number): { hip: [number, number][]; knee: [number, number][]; delta: [number, number][] } {
  let lo = -10, hi = 60;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (strikeOffsetLL(m, RUN_STRIKE_KNEE) < overstride) lo = m; else hi = m;
  }
  const af = (lo + hi) / 2;
  return {
    hip: [[0, af + 3], [0.07, af], [0.18, 8], [0.3, -10], [0.36, -14], [0.5, -2], [0.65, 22], [0.8, 34], [0.92, af + 6]],
    knee: [[0, 18], [0.07, RUN_STRIKE_KNEE], [0.18, 40], [0.3, 28], [0.36, 30], [0.5, 75], [0.65, 100], [0.8, 60], [0.92, 25]],
    delta: [[0, 10], [0.07, 0], [0.18, -4], [0.3, -22], [0.36, -32], [0.5, -15], [0.65, -5], [0.8, 5], [0.92, 10]],
  };
}

const runKeyCache = new Map<number, ReturnType<typeof runKeys>>();
function cachedRunKeys(overstride: number) {
  const k = Math.round(overstride * 1e6);
  let v = runKeyCache.get(k);
  if (!v) {
    v = runKeys(overstride);
    if (runKeyCache.size > 64) runKeyCache.clear();
    runKeyCache.set(k, v);
  }
  return v;
}

/** Sagittal leg angles of one running leg at stride phase φ (0 = that leg's initial contact). */
export function runLeg(phase: number, overstride: number): { hip: number; knee: number; ankle: number } {
  const k = cachedRunKeys(overstride);
  const hip = periodicSpline(k.hip, phase);
  const knee = periodicSpline(k.knee, phase);
  const delta = periodicSpline(k.delta, phase);
  return { hip, knee, ankle: knee - hip + delta };
}

const FLIGHT = { start: 0.36, len: 0.14 };
function flightBump(phaseL: number): number {
  for (const s of [FLIGHT.start, FLIGHT.start + 0.5]) {
    const u = (phaseL - s) / FLIGHT.len;
    if (u > 0 && u < 1) return 4 * u * (1 - u);
  }
  return 0;
}

const liftCache = new Map<string, number>();
/** Flight lift amplitude (m) giving the requested hip vertical range over a stride. */
function runLiftAmplitude(p: ResolvedClipParams, body?: Partial<BodyProportions>): number {
  const dim = rigDimensions(body);
  const key = `${p.overstride.toFixed(5)}|${p.verticalOscillation.toFixed(5)}|${dim.heightM.toFixed(4)}`;
  const hit = liftCache.get(key);
  if (hit !== undefined) return hit;
  const N = 400;
  const base: number[] = [], bump: number[] = [];
  for (let i = 0; i < N; i++) {
    const ph = i / N;
    base.push(supportHeight([runLeg(ph, p.overstride), runLeg(ph + 0.5, p.overstride)], body));
    bump.push(flightBump(ph));
  }
  const target = p.verticalOscillation * dim.legLengthM;
  const range = (A: number) => {
    let mx = -Infinity, mn = Infinity;
    for (let i = 0; i < N; i++) {
      const h = base[i]! + A * bump[i]!;
      if (h > mx) mx = h;
      if (h < mn) mn = h;
    }
    return mx - mn;
  };
  let lo = 0, hi = 0.4;
  if (range(lo) >= target) hi = 0;
  for (let i = 0; i < 40 && hi > 0; i++) {
    const m = (lo + hi) / 2;
    if (range(m) < target) lo = m; else hi = m;
  }
  const A = (lo + hi) / 2;
  if (liftCache.size > 64) liftCache.clear();
  liftCache.set(key, A);
  return A;
}

/** Left-leg stride phase for running time t (s) (session generator starts at phase 0.82). */
export function runPhase(t: number, p: ResolvedClipParams, phase0 = 0): number {
  const T = 120 / p.cadence;
  const u = t / T + phase0;
  return u - Math.floor(u);
}

function runningPose(t: number, p: ResolvedClipParams, body?: Partial<BodyProportions>): RigPose {
  const T = 120 / p.cadence;
  const phL = (t / T) - Math.floor(t / T);
  const phR = phL + 0.5 - Math.floor(phL + 0.5);
  const L = runLeg(phL, p.overstride);
  const R = runLeg(phR, p.overstride);
  const A = runLiftAmplitude(p, body);
  const stanceL = phL < FLIGHT.start ? Math.sin((Math.PI * phL) / FLIGHT.start) : 0;
  const stanceR = phR < FLIGHT.start ? Math.sin((Math.PI * phR) / FLIGHT.start) : 0;
  const armL = -0.85 * (L.hip - 10);
  const armR = -0.85 * (R.hip - 10);
  return {
    rootLift: A * flightBump(phL),
    pelvisTilt: 2 * stanceL - 2 * stanceR,
    trunkFlexion: p.trunkFlexion,
    trunkLateral: 2 * stanceL - 2 * stanceR,
    trunkRotation: 4 * Math.sin(2 * Math.PI * phL),
    neckFlexion: -0.7 * p.trunkFlexion,
    hipFlexionL: L.hip, kneeFlexionL: L.knee, ankleFlexionL: L.ankle,
    hipFlexionR: R.hip, kneeFlexionR: R.knee, ankleFlexionR: R.ankle,
    shoulderFlexionL: armL, shoulderFlexionR: armR,
    shoulderAbductionL: 8, shoulderAbductionR: 8,
    elbowFlexionL: 85 + 0.3 * armL, elbowFlexionR: 85 + 0.3 * armR,
  };
}

/**
 * Pose of a motion clip at time t (s) within rep `rep` (0-based; drives fatigue drift and single-leg stance).
 * Running is periodic in t (phase 0 = left initial contact). `body` only matters for clips with flight.
 */
export function sampleClip(clip: MotionClipId, t: number, params?: MotionClipParams, rep = 0, body?: Partial<BodyProportions>): RigPose {
  const p = resolveClipParams(clip, params);
  const tt = Number.isFinite(t) ? t : 0;
  switch (clip) {
    case 'squat': return squatPose(clamp(tt, 0, CLIP_TIMING.squat.repSec), p, rep);
    case 'single_leg_squat': return singleLegPose(clamp(tt, 0, CLIP_TIMING.single_leg_squat.repSec), p, rep);
    case 'jump_landing': return jumpPose(clamp(tt, 0, CLIP_TIMING.jump_landing.repSec), p, rep, body);
    case 'running': return runningPose(tt, p, body);
    default: return standingPose(tt, p);
  }
}

export { standingPose as standingClipPose };
