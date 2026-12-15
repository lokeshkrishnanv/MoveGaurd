/**
 * Deterministic synthetic sessions (demo and test data only; never user results — label them wherever shown).
 *
 * Layout: standing lead-in (default 1.5 s; running 0) → `reps` back-to-back clip reps (running: strides, starting
 * at stride phase 0.82 so every stride has one left and one right strike inside the recording) → standing lead-out
 * (default 1.0 s; running 0). Frames at `fps` (default 30) with uniform ±`jitterMs` timestamp jitter, Gaussian
 * landmark noise (`noise`, normalised; world noise 2 m per unit), optional dropped detections (null frames) and
 * short low-visibility bursts on lower-limb landmarks. Image landmarks come from `projectToImage`; world landmarks
 * are hip-centred and camera-aligned like MediaPipe's. `session.view` is the protocol view for the type (frontal,
 * running sagittal) even when `spec.camera.view` differs, so view-mismatch cases can be generated.
 * Small deterministic rep-to-rep variation (depth ±2.5 %, valgus ±0.5°, landing flexion ±1.5°) is applied; the
 * per-rep values actually used are in the truth.
 */
import type { AssessmentType, CameraView, Landmark, PoseFrame, RecordedSession, RepSegment, Side } from '../types';
import type { BodyProportions, MotionClipId, MotionClipParams, RigCamera, SyntheticSessionSpec } from './types';
import {
  CLIP_TIMING,
  type ResolvedClipParams,
  clipRepDuration,
  driftLevel,
  jumpLeg,
  jumpTiming,
  resolveClipParams,
  runLeg,
  sampleClip,
  singleLegBottomDrop,
  singleLegStance,
  squatBottomDrop,
} from './clips';
import { kneeInAngle2D, rigDimensions, rigGlobalPose, squatLegAngles } from './kinematics';
import { cameraAlignedWorld, projectToImage, resolveRigCamera } from './camera';
import { interpolateRigPose } from './interpolate';
import { gaussian, hashSeed, mulberry32, seededUuidV4 } from '../util/random';
import { clamp, easeInOut } from '../util/math';
import type { RigPose } from '../types';

export const SYNTHETIC_PROTOCOL_VERSION = 'p1';
export const SYNTHETIC_START = '2026-12-01T09:00:00.000Z';

export const CLIP_FOR_TYPE: Readonly<Record<AssessmentType, MotionClipId>> = {
  squat: 'squat',
  jump_landing: 'jump_landing',
  single_leg_squat: 'single_leg_squat',
  running: 'running',
};

export const DEFAULT_VIEW_FOR_TYPE: Readonly<Record<AssessmentType, CameraView>> = {
  squat: 'frontal',
  jump_landing: 'frontal',
  single_leg_squat: 'frontal',
  running: 'sagittal',
};

/** Running sessions start at this left-leg stride phase. */
export const RUN_START_PHASE = 0.82;

export interface SidePair {
  left: number;
  right: number;
}

/** Ground truth of one rep (times in ms since session start, like PoseFrame.t). */
export interface SyntheticRepTruth {
  index: number;
  /** analysis-style bounds: squat/single-leg thresholds (pelvis drop 0.03 / 0.04 LL), jump flightStart − 0.3 s to
   *  min(IC + 2 s, next flightStart − 0.3 s, end), running stride bounds */
  startT: number;
  endT: number;
  /** clip movement bounds */
  motionStartT: number;
  motionEndT: number;
  /** single-leg stance side */
  side?: Side;
  /** squat / single-leg: time of maximum pelvis drop */
  bottomT?: number;
  /** squat / single-leg: pelvis drop at the bottom, leg lengths (world space) */
  depthLL?: number;
  /** jump: last toe-off */
  takeoffT?: number;
  /** jump: both ankles more than 0.06 LL above their floor level (ANALYSIS_SPEC §6 airborne rule) */
  flightStartT?: number;
  /** jump: first toe contact per foot */
  toeContactT?: SidePair;
  /** jump: ankle back within 0.03 LL of its floor level (ANALYSIS_SPEC §6 initial contact rule) */
  initialContactT?: SidePair;
  /** jump: time of peak knee flexion per leg */
  peakFlexionT?: SidePair;
  /** peak 3D knee flexion within the rep (jump: within [IC, IC + 0.6 s]) */
  kneeFlexionPeakDeg: SidePair;
  /** jump: knee flexion at initialContactT */
  kneeFlexionAtContactDeg?: SidePair;
  /** jump: peak flexion − flexion at initial contact */
  kneeFlexionExcursionDeg?: SidePair;
  /** frontal views: peak signed 2D knee-in angle (ANALYSIS_SPEC §7 formula, pixel space) of the noise-free frames
   *  within the rep (jump: within [IC, IC + 0.5 s]) */
  kneeInPeakDeg?: SidePair;
  /** requested knee-in at the critical phase after fatigue drift and rep variation */
  valgusDeg: SidePair;
}

export interface SyntheticSessionTruth {
  type: AssessmentType;
  clip: MotionClipId;
  seed: number;
  fps: number;
  frameCount: number;
  durationMs: number;
  leadInMs: number;
  repDurationMs: number;
  /** spec.params exactly as given */
  requested: MotionClipParams;
  /** parameters with defaults applied (before per-rep variation) */
  params: ResolvedClipParams;
  camera: RigCamera;
  body: BodyProportions;
  dimensions: { legLengthM: number; torsoM: number; hipWidthM: number; heightM: number };
  reps: SyntheticRepTruth[];
  /** running: ankle-lowest (foot flat) times per foot, i.e. the ANALYSIS_SPEC §6 strike */
  strikes?: { left: number[]; right: number[] };
  /** running: first floor contact per foot */
  initialContacts?: { left: number[]; right: number[] };
  running?: { cadence: number; strideMs: number; overstrideLL: number; verticalOscillationLL: number; kneeFlexionAtStrikeDeg: number };
  /** indices of frames replaced by null detections */
  droppedFrames: number[];
  /** indices of frames containing a low-visibility burst */
  lowVisibilityFrames: number[];
}

export interface SyntheticSessionWithTruth {
  session: RecordedSession;
  truth: SyntheticSessionTruth;
}

const fin = (v: number | undefined, d: number): number => (v !== undefined && Number.isFinite(v) ? v : d);

/** Inverse of easeInOut on [0, 1]. */
const invEase = (x: number): number => Math.acos(clamp(1 - 2 * x, -1, 1)) / Math.PI;

function perRepParams(base: ResolvedClipParams, clip: MotionClipId, reps: number, seed: number): MotionClipParams[] {
  const rng = mulberry32(hashSeed(`${seed}:reps`));
  const out: MotionClipParams[] = [];
  for (let i = 0; i < reps; i++) {
    const g1 = clamp(gaussian(rng), -2, 2), g2 = clamp(gaussian(rng), -2, 2), g3 = clamp(gaussian(rng), -2, 2), g4 = clamp(gaussian(rng), -2, 2);
    if (clip === 'running') {
      out.push({ ...base });
      continue;
    }
    out.push({
      ...base,
      depth: base.depth * (1 + 0.025 * g1),
      kneeValgusL: base.kneeValgusL + 0.5 * g2,
      kneeValgusR: base.kneeValgusR + 0.5 * g3,
      landingFlexion: base.landingFlexion + 1.5 * g4,
    });
  }
  return out;
}

export function synthesizeSessionWithTruth(spec: SyntheticSessionSpec): SyntheticSessionWithTruth {
  const type = spec.type;
  const clip = CLIP_FOR_TYPE[type];
  if (!clip) throw new Error(`synthesizeSession: unknown assessment type "${String(type)}"`);
  const seed = Number.isFinite(spec.seed) ? Math.floor(spec.seed) : 0;
  const reps = clamp(Math.floor(fin(spec.reps, 0)), 0, 400);
  const fps = clamp(fin(spec.fps, 30), 5, 240);
  const noise = Math.max(0, fin(spec.noise, 0.002));
  const dropoutRate = clamp(fin(spec.dropoutRate, 0), 0, 1);
  const burstRate = clamp(fin(spec.landmarkDropoutRate, dropoutRate), 0, 1);
  const jitterMs = Math.max(0, fin(spec.jitterMs, 2));
  const body: BodyProportions = { heightM: spec.body?.heightM && spec.body.heightM > 0 ? spec.body.heightM : 1.72 };
  const dim = rigDimensions(body);
  const camera = resolveRigCamera(spec.camera, DEFAULT_VIEW_FOR_TYPE[type], body);
  const isRun = clip === 'running';
  const base = resolveClipParams(clip, spec.params);
  const repParams = perRepParams(base, clip, reps, seed);
  const repSec = clipRepDuration(clip, base);
  const leadIn = Math.max(0, fin(spec.leadInSec, isRun ? 0 : 1.5));
  const leadOut = Math.max(0, fin(spec.leadOutSec, isRun ? 0 : 1.0));
  const motionSec = reps * repSec;
  const durationSec = leadIn + motionSec + leadOut;
  const frameCount = Math.max(1, Math.floor(durationSec * fps + 1e-9) + 1);
  const anchor = isRun ? 'pelvis' : 'feet';

  const restPose = (atEnd: boolean): RigPose => {
    if (reps === 0) return sampleClip(clip === 'running' ? 'standing' : clip, 0, base, 0, body);
    if (isRun) return sampleClip('standing', 0, base, 0, body);
    const k = atEnd ? reps - 1 : 0;
    return sampleClip(clip, atEnd ? repSec : 0, repParams[k], k, body);
  };
  const restStart = restPose(false);
  const restEnd = restPose(true);
  const runAt = (tau: number): RigPose => sampleClip('running', tau + RUN_START_PHASE * repSec, base, 0, body);

  const poseAt = (tSec: number): RigPose => {
    if (tSec < leadIn) {
      const sway = Math.sin((Math.PI * tSec) / Math.max(leadIn, 1e-6)) ** 2;
      let p: RigPose = { ...restStart, pelvisShift: (restStart.pelvisShift ?? 0) + 0.012 * sway * Math.sin(2 * Math.PI * 0.23 * tSec), trunkLateral: (restStart.trunkLateral ?? 0) + 0.4 * sway * Math.sin(2 * Math.PI * 0.17 * tSec) };
      if (isRun && reps > 0) p = interpolateRigPose(p, runAt(0), easeInOut((tSec - (leadIn - 0.5)) / 0.5));
      return p;
    }
    const m = tSec - leadIn;
    if (m < motionSec && reps > 0) {
      if (isRun) return runAt(m);
      const k = Math.min(reps - 1, Math.floor(m / repSec));
      return sampleClip(clip, m - k * repSec, repParams[k], k, body);
    }
    const e = m - motionSec;
    const sway = Math.sin((Math.PI * e) / Math.max(leadOut, 1e-6)) ** 2;
    let p: RigPose = { ...restEnd, pelvisShift: (restEnd.pelvisShift ?? 0) + 0.012 * sway * Math.sin(2 * Math.PI * 0.23 * e) };
    if (isRun && reps > 0) p = interpolateRigPose(runAt(motionSec), p, easeInOut(e / 0.5));
    return p;
  };

  const rngTime = mulberry32(hashSeed(`${seed}:time`));
  const rngNoise = mulberry32(hashSeed(`${seed}:noise`));
  const rngDrop = mulberry32(hashSeed(`${seed}:drop`));
  const frames: PoseFrame[] = [];
  const kneeIn: { t: number; left: number; right: number }[] = [];
  const droppedFrames: number[] = [];
  const lowVisibilityFrames: number[] = [];
  const groups = [[25], [26], [27, 29, 31], [28, 30, 32], [23], [24], [25, 27]];
  let burst: { left: number; idx: number[] } | null = null;
  let prevT = -Infinity;
  const sigmaW = noise * 2;

  for (let i = 0; i < frameCount; i++) {
    let t = (i * 1000) / fps;
    if (i > 0 && jitterMs > 0) t += (rngTime() * 2 - 1) * jitterMs;
    t = Math.round(t * 1000) / 1000;
    if (t <= prevT) t = prevT + 0.5;
    prevT = t;
    const g = rigGlobalPose(poseAt(t / 1000), body, { anchor, camera });
    const clean = projectToImage(g.world, camera, g.root);
    const px = (j: number) => ({ x: clean[j]!.x * camera.width, y: clean[j]!.y * camera.height });
    kneeIn.push({
      t,
      left: kneeInAngle2D(px(23), px(25), px(27), { x: px(24).x - px(23).x, y: px(24).y - px(23).y }),
      right: kneeInAngle2D(px(24), px(26), px(28), { x: px(23).x - px(24).x, y: px(23).y - px(24).y }),
    });
    const worldAligned = cameraAlignedWorld(g.world, camera);
    const img: Landmark[] = clean.map((l) => ({
      x: l.x + noise * gaussian(rngNoise),
      y: l.y + noise * gaussian(rngNoise),
      z: l.z + noise * gaussian(rngNoise),
      visibility: clamp(l.visibility + 0.006 * gaussian(rngNoise), 0, 1),
    }));
    const world: Landmark[] = worldAligned.map((w, j) => ({
      x: w.x + sigmaW * gaussian(rngNoise),
      y: w.y + sigmaW * gaussian(rngNoise),
      z: w.z + sigmaW * gaussian(rngNoise),
      visibility: img[j]!.visibility,
    }));

    if (!burst && burstRate > 0 && rngDrop() < burstRate / 3) {
      burst = { left: 2 + Math.floor(rngDrop() * 5), idx: groups[Math.floor(rngDrop() * groups.length)]! };
    }
    if (burst) {
      for (const j of burst.idx) {
        const v = 0.1 + 0.3 * rngDrop();
        img[j] = { x: img[j]!.x + 0.02 * gaussian(rngDrop), y: img[j]!.y + 0.02 * gaussian(rngDrop), z: img[j]!.z, visibility: v };
        world[j] = { ...world[j]!, visibility: v };
      }
      lowVisibilityFrames.push(i);
      burst.left -= 1;
      if (burst.left <= 0) burst = null;
    }
    if (dropoutRate > 0 && rngDrop() < dropoutRate) {
      frames.push({ t, landmarks: null, world: null });
      droppedFrames.push(i);
    } else {
      frames.push({ t, landmarks: img, world });
    }
  }

  const ms = (s: number) => Math.round(s * 1e6) / 1e3;
  const sessionEndMs = frames[frames.length - 1]!.t;
  const peakIn = (fromMs: number, toMs: number): SidePair => {
    let l = -Infinity, r = -Infinity;
    for (const k of kneeIn) {
      if (k.t < fromMs || k.t > toMs) continue;
      l = Math.max(l, k.left);
      r = Math.max(r, k.right);
    }
    return { left: Number.isFinite(l) ? l : 0, right: Number.isFinite(r) ? r : 0 };
  };
  const frontal = camera.view === 'frontal';

  // Ankle height above the floor (m) for a side at rep-local time (clip kinematics, no noise).
  const ankleHeight = (k: number, local: number, side: Side): number => {
    const g = rigGlobalPose(sampleClip(clip, local, repParams[k], k, body), body, { anchor, skipValgus: true });
    return -(g.root.y + g.world[side === 'left' ? 27 : 28]!.y);
  };
  const firstTime = (lo: number, hi: number, pred: (x: number) => boolean): number => {
    if (pred(lo)) return lo;
    if (!pred(hi)) return hi;
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2;
      if (pred(m)) hi = m; else lo = m;
    }
    return hi;
  };

  const truthReps: SyntheticRepTruth[] = [];
  let strikes: SyntheticSessionTruth['strikes'];
  let initialContacts: SyntheticSessionTruth['initialContacts'];
  let running: SyntheticSessionTruth['running'];
  const flat = dim.ankleHeightM;
  const LL = dim.legLengthM;

  if (clip === 'squat' || clip === 'single_leg_squat') {
    const isSL = clip === 'single_leg_squat';
    for (let k = 0; k < reps; k++) {
      const rp = resolveClipParams(clip, repParams[k]);
      const t0 = leadIn + k * repSec;
      const drop = isSL ? singleLegBottomDrop(rp, k) : squatBottomDrop(rp, k);
      const T = isSL ? CLIP_TIMING.single_leg_squat : CLIP_TIMING.squat;
      const dStart = isSL ? CLIP_TIMING.single_leg_squat.liftEnd : CLIP_TIMING.squat.descentStart;
      const startLocal = drop > 0.03 ? dStart + invEase(0.03 / drop) * (T.bottom - dStart) : dStart;
      const endLocal = drop > 0.04 ? T.ascentEnd - invEase(0.04 / drop) * (T.ascentEnd - T.bottom) : T.ascentEnd;
      const knee = squatLegAngles(drop).kneeFlexion;
      const drift = driftLevel(rp, k);
      const side = isSL ? singleLegStance(rp, k) : undefined;
      const extra = isSL ? 5 : 6;
      const rep: SyntheticRepTruth = {
        index: k,
        startT: ms(t0 + startLocal),
        endT: ms(t0 + endLocal),
        motionStartT: ms(t0 + (isSL ? CLIP_TIMING.single_leg_squat.shiftStart : dStart)),
        motionEndT: ms(t0 + (isSL ? CLIP_TIMING.single_leg_squat.lowerEnd : T.ascentEnd)),
        bottomT: ms(t0 + T.bottom),
        depthLL: drop,
        kneeFlexionPeakDeg: isSL
          ? { left: side === 'left' ? knee : 80, right: side === 'right' ? knee : 80 }
          : { left: knee, right: knee },
        valgusDeg: isSL
          ? { left: side === 'left' ? rp.kneeValgusL + extra * drift : 0, right: side === 'right' ? rp.kneeValgusR + extra * drift : 0 }
          : { left: rp.kneeValgusL + extra * drift, right: rp.kneeValgusR + extra * drift },
      };
      if (side) rep.side = side;
      if (frontal) rep.kneeInPeakDeg = peakIn(rep.startT, rep.endT);
      truthReps.push(rep);
    }
  } else if (clip === 'jump_landing') {
    const flightStarts: number[] = [];
    const draft: SyntheticRepTruth[] = [];
    for (let k = 0; k < reps; k++) {
      const rp = resolveClipParams(clip, repParams[k]);
      const jt = jumpTiming(rp, k);
      const t0 = leadIn + k * repSec;
      const J = CLIP_TIMING.jump_landing;
      const fsLocal = firstTime(J.cmBottom, J.takeoff + 0.2, (x) =>
        Math.min(ankleHeight(k, x, 'left'), ankleHeight(k, x, 'right')) - flat > 0.06 * LL);
      const ic = { left: 0, right: 0 } as SidePair;
      for (const side of ['left', 'right'] as const) {
        ic[side] = firstTime(J.takeoff + 0.2, jt.contact[side] + 0.15, (x) => ankleHeight(k, x, side) - flat <= 0.03 * LL);
      }
      const kneeAtIC = { left: jumpLeg(ic.left, 'left', rp, jt).knee, right: jumpLeg(ic.right, 'right', rp, jt).knee };
      const peak = jt.contactFlexion + jt.excursion;
      const icMin = Math.min(ic.left, ic.right);
      const drift = driftLevel(rp, k);
      flightStarts.push(t0 + fsLocal);
      const rep: SyntheticRepTruth = {
        index: k,
        startT: ms(t0 + fsLocal - 0.3),
        endT: 0,
        motionStartT: ms(t0 + J.cmStart),
        motionEndT: ms(t0 + repSec),
        takeoffT: ms(t0 + J.takeoff),
        flightStartT: ms(t0 + fsLocal),
        toeContactT: { left: ms(t0 + jt.contact.left), right: ms(t0 + jt.contact.right) },
        initialContactT: { left: ms(t0 + ic.left), right: ms(t0 + ic.right) },
        peakFlexionT: { left: ms(t0 + jt.peak.left), right: ms(t0 + jt.peak.right) },
        kneeFlexionPeakDeg: { left: peak, right: peak },
        kneeFlexionAtContactDeg: kneeAtIC,
        kneeFlexionExcursionDeg: { left: peak - kneeAtIC.left, right: peak - kneeAtIC.right },
        valgusDeg: { left: rp.kneeValgusL + 4 * drift, right: rp.kneeValgusR + 4 * drift },
      };
      rep.endT = ms(t0 + icMin + 2.0);
      if (frontal) rep.kneeInPeakDeg = peakIn(ms(t0 + icMin), ms(t0 + icMin + 0.5));
      draft.push(rep);
    }
    for (let k = 0; k < draft.length; k++) {
      const next = k + 1 < flightStarts.length ? ms(flightStarts[k + 1]! - 0.3) : Infinity;
      draft[k]!.endT = Math.min(draft[k]!.endT, next, sessionEndMs);
    }
    truthReps.push(...draft);
  } else if (clip === 'running') {
    const T = repSec;
    const left: number[] = [], right: number[] = [], icL: number[] = [], icR: number[] = [];
    const wrap = (x: number) => x - Math.floor(x);
    const offS = (phase: number) => wrap(phase - RUN_START_PHASE);
    for (let k = 0; k < reps; k++) {
      const t0 = leadIn + k * T;
      left.push(ms(t0 + offS(CLIP_TIMING.running.strikePhase) * T));
      right.push(ms(t0 + offS(CLIP_TIMING.running.strikePhase + 0.5) * T));
      icL.push(ms(t0 + offS(0) * T));
      icR.push(ms(t0 + offS(0.5) * T));
      let maxKnee = 0;
      for (let q = 0; q < 200; q++) maxKnee = Math.max(maxKnee, runLeg(q / 200, base.overstride).knee);
      truthReps.push({
        index: k,
        startT: ms(t0),
        endT: ms(t0 + T),
        motionStartT: ms(t0),
        motionEndT: ms(t0 + T),
        kneeFlexionPeakDeg: { left: maxKnee, right: maxKnee },
        valgusDeg: { left: 0, right: 0 },
      });
    }
    strikes = { left, right };
    initialContacts = { left: icL.filter((x) => x <= sessionEndMs), right: icR.filter((x) => x <= sessionEndMs) };
    running = {
      cadence: base.cadence,
      strideMs: T * 1000,
      overstrideLL: base.overstride,
      verticalOscillationLL: base.verticalOscillation,
      kneeFlexionAtStrikeDeg: runLeg(CLIP_TIMING.running.strikePhase, base.overstride).knee,
    };
  }

  const rngId = mulberry32(hashSeed(`${seed}:${type}:id`));
  const startedAt = spec.startedAt && !Number.isNaN(Date.parse(spec.startedAt)) ? new Date(spec.startedAt).toISOString() : SYNTHETIC_START;
  const completedAt = new Date(Date.parse(startedAt) + Math.ceil(sessionEndMs)).toISOString();

  const repSegments: RepSegment[] = [];
  if (clip === 'running' && strikes) {
    const all = [
      ...strikes.left.map((t) => ({ t, side: 'left' as Side })),
      ...strikes.right.map((t) => ({ t, side: 'right' as Side })),
    ].sort((a, b) => a.t - b.t);
    all.forEach((s, i) => repSegments.push({ index: i, startT: s.t, endT: s.t, events: { strikeT: s.t }, side: s.side, valid: true }));
  } else {
    for (const r of truthReps) {
      const events: Record<string, number> = {};
      if (r.bottomT !== undefined) events.bottomT = r.bottomT;
      if (r.flightStartT !== undefined) events.flightStartT = r.flightStartT;
      if (r.initialContactT) {
        events.initialContactT = Math.min(r.initialContactT.left, r.initialContactT.right);
        events.initialContactLeftT = r.initialContactT.left;
        events.initialContactRightT = r.initialContactT.right;
      }
      if (r.peakFlexionT) {
        events.peakFlexionLeftT = r.peakFlexionT.left;
        events.peakFlexionRightT = r.peakFlexionT.right;
      }
      const seg: RepSegment = { index: r.index, startT: r.startT, endT: r.endT, events, valid: true };
      if (r.side) seg.side = r.side;
      repSegments.push(seg);
    }
  }

  const session: RecordedSession = {
    clientSessionId: seededUuidV4(rngId),
    type,
    protocolVersion: SYNTHETIC_PROTOCOL_VERSION,
    view: DEFAULT_VIEW_FOR_TYPE[type],
    startedAt,
    completedAt,
    video: { width: camera.width, height: camera.height, mirrored: spec.mirrored ?? false },
    frames,
    reps: repSegments,
    painReported: false,
  };

  const truth: SyntheticSessionTruth = {
    type,
    clip,
    seed,
    fps,
    frameCount,
    durationMs: sessionEndMs,
    leadInMs: leadIn * 1000,
    repDurationMs: repSec * 1000,
    requested: { ...(spec.params ?? {}) },
    params: base,
    camera,
    body,
    dimensions: { legLengthM: dim.legLengthM, torsoM: dim.torsoM, hipWidthM: dim.hipWidthM, heightM: dim.heightM },
    reps: truthReps,
    droppedFrames,
    lowVisibilityFrames,
  };
  if (strikes) truth.strikes = strikes;
  if (initialContacts) truth.initialContacts = initialContacts;
  if (running) truth.running = running;
  return { session, truth };
}

/** Deterministic synthetic session (demo/test data only; label it as such wherever shown). */
export function synthesizeSession(spec: SyntheticSessionSpec): RecordedSession {
  return synthesizeSessionWithTruth(spec).session;
}
