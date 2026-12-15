import { describe, expect, it } from 'vitest';
import type { ExerciseDemo, Landmark, RigPose } from '../types';
import {
  RIG_CLIP_TIMING,
  defaultRigCamera,
  interpolateRigPose,
  poseFromRig,
  projectToImage,
  rigClipRepDuration,
  rigDimensions,
  rigGlobalPose,
  rigKneeInAngle2D,
  rigPoseFrame,
  rigSquatLegAngles,
  sampleClip,
  sampleDemo,
  synthesizeSession,
  synthesizeSessionWithTruth,
} from './index';
import { angleBetween3, sub3 } from '../pose/geometry';

const dist = (a: Landmark, b: Landmark) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const kneeFlexion = (w: Landmark[], side: 'left' | 'right') => {
  const [h, k, a] = side === 'left' ? [w[23]!, w[25]!, w[27]!] : [w[24]!, w[26]!, w[28]!];
  return 180 - angleBetween3(sub3(h, k), sub3(a, k));
};
const squatPose = (drop = 0.38, extra: RigPose = {}): RigPose => {
  const a = rigSquatLegAngles(drop);
  return {
    hipFlexionL: a.hipFlexion, hipFlexionR: a.hipFlexion,
    kneeFlexionL: a.kneeFlexion, kneeFlexionR: a.kneeFlexion,
    ankleFlexionL: a.ankleFlexion, ankleFlexionR: a.ankleFlexion,
    trunkFlexion: 25,
    ...extra,
  };
};
/** Global height above the floor of a landmark minus its surface clearance (feet: heel 1.8 cm, toe 1.5 cm). */
const footBottom = (pose: RigPose, anchor: 'feet' | 'pelvis' = 'feet') => {
  const g = rigGlobalPose(pose, undefined, { anchor, skipValgus: true });
  const h = (j: number) => -(g.root.y + g.world[j]!.y);
  return {
    left: Math.min(h(29) - 0.018, h(31) - 0.015),
    right: Math.min(h(30) - 0.018, h(32) - 0.015),
    ankleL: { x: g.root.x + g.world[27]!.x, z: g.root.z + g.world[27]!.z },
    ankleR: { x: g.root.x + g.world[28]!.x, z: g.root.z + g.world[28]!.z },
  };
};

describe('coordinate convention', () => {
  it('is hip-centred, +y down, +x the person\'s left, facing −z', () => {
    const w = poseFromRig({});
    expect(w.length).toBe(33);
    const mid = { x: (w[23]!.x + w[24]!.x) / 2, y: (w[23]!.y + w[24]!.y) / 2, z: (w[23]!.z + w[24]!.z) / 2 };
    expect(Math.hypot(mid.x, mid.y, mid.z)).toBeLessThan(1e-12);
    expect(w[23]!.x).toBeGreaterThan(0);
    expect(w[27]!.y).toBeGreaterThan(0.8);
    expect(w[0]!.y).toBeLessThan(-0.6);
    expect(w[0]!.z).toBeLessThan(0);
    expect(w.every((l) => Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z))).toBe(true);
  });

  it('projects the person\'s left hip, knee and ankle to a larger image x in frontal view', () => {
    const cam = defaultRigCamera('frontal');
    for (const pose of [{}, squatPose(), sampleClip('jump_landing', 1.7), sampleClip('single_leg_squat', 1.6, {}, 1), { yaw: 15 }]) {
      const img = projectToImage(poseFromRig(pose), cam);
      expect(img[23]!.x).toBeGreaterThan(img[24]!.x);
      expect(img[25]!.x).toBeGreaterThan(img[26]!.x);
      expect(img[27]!.x).toBeGreaterThan(img[28]!.x);
    }
  });

  it('frames a standing person plausibly with high visibility in front view', () => {
    const img = projectToImage(poseFromRig({}), defaultRigCamera('frontal'));
    expect(img.every((l) => l.visibility >= 0.95 && l.visibility <= 0.99)).toBe(true);
    const h = Math.max(...img.slice(27).map((l) => l.y)) - img[0]!.y;
    expect(h).toBeGreaterThan(0.5);
    expect(h).toBeLessThan(0.9);
    expect((img[23]!.y + img[24]!.y) / 2).toBeCloseTo(0.5, 1);
    expect(Math.abs(img[23]!.z)).toBeLessThan(1e-9);
  });

  it('reduces far-side visibility in side view and faces the requested way', () => {
    const left = projectToImage(poseFromRig({}), defaultRigCamera('sagittal'));
    expect(left[0]!.x).toBeLessThan((left[7]!.x + left[8]!.x) / 2);
    for (const j of [24, 26, 28, 30, 32, 14, 16]) {
      expect(left[j]!.visibility).toBeGreaterThanOrEqual(0.4);
      expect(left[j]!.visibility).toBeLessThanOrEqual(0.8);
    }
    for (const j of [23, 25, 27, 29, 31]) expect(left[j]!.visibility).toBeGreaterThanOrEqual(0.95);
    // near side is closer to the camera (smaller z)
    expect(left[23]!.z).toBeLessThan(left[24]!.z);
    const right = projectToImage(poseFromRig({}), { ...defaultRigCamera('sagittal'), facing: 'right' });
    expect(right[0]!.x).toBeGreaterThan((right[7]!.x + right[8]!.x) / 2);
    expect(right[23]!.visibility).toBeLessThanOrEqual(0.8);
  });

  it('gives out-of-frame landmarks a low visibility', () => {
    const img = projectToImage(poseFromRig({}), { ...defaultRigCamera('frontal'), distanceM: 1.2 });
    const feet = [29, 30, 31, 32].map((j) => img[j]!);
    expect(feet.every((l) => l.y > 1)).toBe(true);
    expect(feet.every((l) => l.visibility <= 0.3)).toBe(true);
  });
});

describe('poseFromRig', () => {
  const poses: RigPose[] = [
    {},
    squatPose(),
    squatPose(0.3, { kneeValgusL: 14, kneeValgusR: -4, pelvisShift: 0.2, trunkLateral: 8 }),
    { hipAbductionL: 25, hipRotationR: 20, kneeFlexionR: 40, ankleFlexionL: -20, yaw: 35, trunkRotation: 15 },
    { shoulderFlexionL: 150, shoulderAbductionR: 90, elbowFlexionL: 60, elbowFlexionR: 100, neckFlexion: 20 },
    sampleClip('jump_landing', 1.3, { contactOffsetSec: 0.05 }),
    sampleClip('running', 0.25),
    sampleClip('single_leg_squat', 1.6, { kneeValgusL: 10, pelvicDrop: 8 }),
    { pelvisDrop: 0.3 },
    { bodyPitch: -90, hipFlexionL: 45, hipFlexionR: 45, kneeFlexionL: 90, kneeFlexionR: 90 } as RigPose,
  ];

  it('keeps segment lengths constant across poses (±1 mm)', () => {
    const pairs = [[23, 25], [25, 27], [24, 26], [26, 28], [11, 13], [13, 15], [12, 14], [14, 16], [27, 29], [27, 31], [29, 31], [28, 30], [28, 32], [30, 32], [23, 24], [11, 12], [7, 8], [0, 7], [15, 19]];
    const ref = poseFromRig({});
    for (const pose of poses) {
      const w = poseFromRig(pose);
      for (const [a, b] of pairs) expect(Math.abs(dist(w[a!]!, w[b!]!) - dist(ref[a!]!, ref[b!]!))).toBeLessThan(0.001);
    }
  });

  it('uses standard anthropometric proportions', () => {
    const d = rigDimensions({ heightM: 1.8 });
    const w = poseFromRig({}, { heightM: 1.8 });
    expect(dist(w[23]!, w[25]!)).toBeCloseTo(0.245 * 1.8, 6);
    expect(dist(w[25]!, w[27]!)).toBeCloseTo(0.246 * 1.8, 6);
    expect(d.legLengthM).toBeCloseTo(0.491 * 1.8, 6);
    expect(rigGlobalPose({}, { heightM: 1.8 }).root.y).toBeCloseTo(-0.53 * 1.8, 6);
  });

  it('produces the requested knee flexion in world landmarks (±2°)', () => {
    for (const k of [0, 15, 45, 90, 120]) {
      for (const extra of [{}, { hipFlexionL: 60, hipFlexionR: 60 }, { hipAbductionL: 20, hipRotationL: 15, kneeValgusL: 8, kneeValgusR: 8 }]) {
        const w = poseFromRig({ kneeFlexionL: k, kneeFlexionR: k, ...extra } as RigPose);
        expect(Math.abs(kneeFlexion(w, 'left') - k)).toBeLessThan(2);
        expect(Math.abs(kneeFlexion(w, 'right') - k)).toBeLessThan(2);
      }
    }
  });

  it('moves the knee medially for valgus while hip and ankle stay put', () => {
    const base = poseFromRig(squatPose(0.35, { kneeValgusL: 0, kneeValgusR: 0 }));
    const v = poseFromRig(squatPose(0.35, { kneeValgusL: 12, kneeValgusR: 12 }));
    expect(v[25]!.x).toBeLessThan(base[25]!.x - 0.01);
    expect(v[26]!.x).toBeGreaterThan(base[26]!.x + 0.01);
    for (const j of [23, 24, 27, 28, 29, 30, 31, 32]) expect(dist(v[j]!, base[j]!)).toBeLessThan(1e-9);
    // orthographic frontal-plane knee-in angle equals the request
    const fx = (l: Landmark) => ({ x: l.x, y: l.y });
    const angL = rigKneeInAngle2D(fx(v[23]!), fx(v[25]!), fx(v[27]!), { x: -1, y: 0 });
    const angR = rigKneeInAngle2D(fx(v[24]!), fx(v[26]!), fx(v[28]!), { x: 1, y: 0 });
    expect(angL).toBeCloseTo(12, 1);
    expect(angR).toBeCloseTo(12, 1);
    // ...and in the image of a frontal camera when solved for that camera
    const cam = defaultRigCamera('frontal');
    const f = rigPoseFrame(squatPose(0.35, { kneeValgusL: 12, kneeValgusR: 6 }), cam, 0).landmarks!;
    const px = (l: Landmark) => ({ x: l.x * cam.width, y: l.y * cam.height });
    const imgL = rigKneeInAngle2D(px(f[23]!), px(f[25]!), px(f[27]!), { x: px(f[24]!).x - px(f[23]!).x, y: 0 });
    const imgR = rigKneeInAngle2D(px(f[24]!), px(f[26]!), px(f[28]!), { x: px(f[23]!).x - px(f[24]!).x, y: 0 });
    expect(imgL).toBeCloseTo(12, 1);
    expect(imgR).toBeCloseTo(6, 1);
  });

  it('solves knee/hip flexion from pelvisDrop when knee angles are not given', () => {
    const g = rigGlobalPose({ pelvisDrop: 0.3 });
    const d = rigDimensions();
    expect((d.hipHeightM + g.root.y) / d.legLengthM).toBeCloseTo(0.3, 3);
    const a = rigSquatLegAngles(0.3);
    expect(kneeFlexion(g.world, 'left')).toBeCloseTo(a.kneeFlexion, 6);
  });

  it('keeps the feet on the floor; rootLift raises the whole body', () => {
    const feet = footBottom(squatPose());
    expect(Math.min(feet.left, feet.right)).toBeCloseTo(0, 9);
    const lifted = footBottom({ rootLift: 0.2 });
    expect(Math.min(lifted.left, lifted.right)).toBeCloseTo(0.2, 9);
  });
});

describe('motion clips', () => {
  it('keeps feet on the ground and planted for standing clips', () => {
    for (const clip of ['standing', 'squat', 'single_leg_squat'] as const) {
      const dur = clip === 'standing' ? 4 : rigClipRepDuration(clip);
      const first = footBottom(sampleClip(clip, 0, {}, 0));
      for (let t = 0; t <= dur; t += 0.02) {
        const f = footBottom(sampleClip(clip, t, { kneeValgusL: 10, weightShift: 0.1 }, 0));
        expect(Math.min(f.left, f.right)).toBeGreaterThan(-1e-6);
        expect(Math.min(f.left, f.right)).toBeLessThan(1e-6);
        // the stance foot never slides (left is the stance side of rep 0)
        expect(Math.hypot(f.ankleL.x - first.ankleL.x, f.ankleL.z - first.ankleL.z)).toBeLessThan(0.005);
        if (clip !== 'single_leg_squat') {
          expect(Math.hypot(f.ankleR.x - first.ankleR.x, f.ankleR.z - first.ankleR.z)).toBeLessThan(0.005);
          expect(Math.max(f.left, f.right)).toBeLessThan(5e-4);
        }
      }
    }
    // the free foot is lifted at the bottom of a single-leg squat
    const sl = footBottom(sampleClip('single_leg_squat', RIG_CLIP_TIMING.single_leg_squat.bottom, {}, 0));
    expect(sl.right).toBeGreaterThan(0.05);
  });

  it('squat reaches the requested depth with valgus at the bottom and fatigue drift over reps', () => {
    const bottom = RIG_CLIP_TIMING.squat.bottom;
    const p = sampleClip('squat', bottom, { kneeValgusL: 10 });
    expect(p.kneeValgusL).toBeCloseTo(10, 6);
    expect(sampleClip('squat', 0.4, { kneeValgusL: 10 }).kneeValgusL!).toBeLessThan(5);
    const shallow = sampleClip('squat', bottom, { depth: 0.5 });
    expect(shallow.kneeFlexionL!).toBeLessThan(p.kneeFlexionL!);
    const late = sampleClip('squat', bottom, { kneeValgusL: 4, fatigueDrift: 1 }, 7);
    expect(late.kneeValgusL).toBeCloseTo(10, 6);
    expect(late.pelvisDrop!).toBeLessThan(p.pelvisDrop!);
  });

  it('jump: flight with rootLift, contact offset between feet, landing flexion excursion', () => {
    const J = RIG_CLIP_TIMING.jump_landing;
    const flight = footBottom(sampleClip('jump_landing', J.takeoff + 0.2));
    expect(Math.min(flight.left, flight.right)).toBeGreaterThan(0.1);
    const offset = 0.05;
    const atContact = footBottom(sampleClip('jump_landing', J.contact + 0.001, { contactOffsetSec: offset }));
    expect(atContact.left).toBeLessThan(1e-3);
    expect(atContact.right).toBeGreaterThan(0.02);
    const soft = sampleClip('jump_landing', J.contact + 0.3, { landingFlexion: 70 });
    const stiff = sampleClip('jump_landing', J.contact + 0.3, { landingFlexion: 30 });
    expect(soft.kneeFlexionL!).toBeGreaterThan(stiff.kneeFlexionL! + 25);
  });

  it('running alternates legs at the cadence with flight phases', () => {
    const T = rigClipRepDuration('running', { cadence: 180 });
    expect(T).toBeCloseTo(120 / 180, 9);
    const a = sampleClip('running', 0.1 * T, { cadence: 180 });
    const b = sampleClip('running', 0.6 * T, { cadence: 180 });
    expect(a.kneeFlexionL).toBeCloseTo(b.kneeFlexionR!, 6);
    const lifts = Array.from({ length: 100 }, (_, i) => sampleClip('running', (i / 100) * T).rootLift ?? 0);
    expect(Math.max(...lifts)).toBeGreaterThan(0);
    expect(lifts.filter((v) => v > 0).length).toBeGreaterThan(10);
  });
});

describe('interpolation and demos', () => {
  it('interpolates numeric fields and keeps undefined ones undefined', () => {
    const p = interpolateRigPose({ kneeFlexionL: 0, trunkFlexion: 10 }, { kneeFlexionL: 90 }, 0.5);
    expect(p.kneeFlexionL).toBe(45);
    expect(p.trunkFlexion).toBe(5);
    expect(p.ankleFlexionL).toBeUndefined();
    // an auto-flat ankle interpolates from its flat value
    const q = interpolateRigPose({ kneeFlexionL: 40, hipFlexionL: 30 }, { kneeFlexionL: 40, hipFlexionL: 30, ankleFlexionL: 30 }, 0.5);
    expect(q.ankleFlexionL).toBeCloseTo(20, 9);
  });

  it('samples demos with easing and looping', () => {
    const demo: ExerciseDemo = {
      view: 'frontal',
      durationSec: 2,
      loop: true,
      keyframes: [
        { t: 0, pose: { kneeFlexionL: 0 } },
        { t: 0.5, pose: { kneeFlexionL: 80 } },
      ],
    };
    expect(sampleDemo(demo, 0).kneeFlexionL).toBe(0);
    expect(sampleDemo(demo, 0.5).kneeFlexionL).toBeCloseTo(40, 9);
    expect(sampleDemo(demo, 0.25).kneeFlexionL!).toBeLessThan(20);
    expect(sampleDemo(demo, 1).kneeFlexionL).toBe(80);
    expect(sampleDemo(demo, 1.5).kneeFlexionL).toBeCloseTo(40, 9);
    expect(sampleDemo(demo, 2.5).kneeFlexionL).toBeCloseTo(40, 9);
    expect(sampleDemo({ ...demo, loop: false }, 5).kneeFlexionL).toBe(80);
    expect(sampleDemo({ ...demo, keyframes: [] }, 1)).toEqual({});
  });
});

describe('synthesizeSession', () => {
  it('is deterministic for a seed and varies across seeds', () => {
    const a = synthesizeSession({ type: 'squat', reps: 3, seed: 11 });
    const b = synthesizeSession({ type: 'squat', reps: 3, seed: 11 });
    const c = synthesizeSession({ type: 'squat', reps: 3, seed: 12 });
    expect(a).toEqual(b);
    expect(a.frames[20]!.landmarks![25]!.x).not.toBe(c.frames[20]!.landmarks![25]!.x);
    expect(a.clientSessionId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a.clientSessionId).not.toBe(c.clientSessionId);
  });

  it('builds a recorded session with jittered 30 fps timestamps, image and world landmarks', () => {
    const { session, truth } = synthesizeSessionWithTruth({ type: 'squat', reps: 4, seed: 5 });
    expect(session.type).toBe('squat');
    expect(session.view).toBe('frontal');
    expect(session.protocolVersion).toBe('p1');
    expect(session.video).toEqual({ width: 1280, height: 720, mirrored: false });
    const t = session.frames.map((f) => f.t);
    for (let i = 1; i < t.length; i++) {
      expect(t[i]!).toBeGreaterThan(t[i - 1]!);
      expect(Math.abs(t[i]! - (i * 1000) / 30)).toBeLessThanOrEqual(2.0001);
    }
    expect(session.frames.length).toBe(truth.frameCount);
    expect(truth.durationMs).toBeCloseTo((1.5 + 4 * 2.4 + 1) * 1000, -1);
    const f = session.frames[0]!;
    expect(f.landmarks!.length).toBe(33);
    expect(f.world!.length).toBe(33);
    expect(session.reps.length).toBe(4);
    expect(truth.reps.map((r) => r.bottomT)).toEqual([2700, 5100, 7500, 9900]);
  });

  it('truth knee flexion and knee-in match the noise-free landmarks', () => {
    const { session, truth } = synthesizeSessionWithTruth({ type: 'squat', reps: 2, seed: 3, noise: 0, jitterMs: 0, params: { kneeValgusL: 9, kneeValgusR: 3 } });
    const rep = truth.reps[0]!;
    const frame = session.frames.reduce((best, fr) => (Math.abs(fr.t - rep.bottomT!) < Math.abs(best.t - rep.bottomT!) ? fr : best));
    expect(Math.abs(kneeFlexion(frame.world!, 'left') - rep.kneeFlexionPeakDeg.left)).toBeLessThan(2);
    expect(Math.abs(kneeFlexion(frame.world!, 'right') - rep.kneeFlexionPeakDeg.right)).toBeLessThan(2);
    expect(rep.kneeInPeakDeg!.left).toBeCloseTo(rep.valgusDeg.left, 1);
    expect(rep.kneeInPeakDeg!.right).toBeCloseTo(rep.valgusDeg.right, 1);
    expect(Math.abs(rep.valgusDeg.left - 9)).toBeLessThan(1.5);
  });

  it('jump truth has ordered events with per-foot contact offset', () => {
    const { truth } = synthesizeSessionWithTruth({ type: 'jump_landing', reps: 3, seed: 8, params: { contactOffsetSec: 0.04 } });
    expect(truth.reps.length).toBe(3);
    for (const r of truth.reps) {
      expect(r.flightStartT!).toBeLessThan(r.takeoffT!);
      expect(r.initialContactT!.right - r.initialContactT!.left).toBeGreaterThan(30);
      expect(Math.abs(r.initialContactT!.left - r.toeContactT!.left)).toBeLessThan(10);
      expect(Math.abs(r.initialContactT!.right - r.toeContactT!.right)).toBeLessThan(10);
      expect(r.peakFlexionT!.left).toBeGreaterThan(r.initialContactT!.left);
      expect(r.kneeFlexionExcursionDeg!.left).toBeGreaterThan(40);
      expect(r.startT).toBeLessThan(r.endT);
    }
    expect(truth.reps[0]!.endT).toBeLessThanOrEqual(truth.reps[1]!.startT);
  });

  it('running truth lists one strike per foot per stride at the lowest ankle point', () => {
    const { session, truth } = synthesizeSessionWithTruth({ type: 'running', reps: 10, seed: 4, params: { cadence: 170, overstride: 0.25 } });
    expect(session.view).toBe('sagittal');
    expect(truth.strikes!.left.length).toBe(10);
    expect(truth.strikes!.right.length).toBe(10);
    const T = 120 / 170;
    expect(truth.strikes!.left[1]! - truth.strikes!.left[0]!).toBeCloseTo(T * 1000, 2);
    expect(session.reps.length).toBe(20);
    const ankle = (tMs: number, side: 'left' | 'right') => {
      const pose = sampleClip('running', tMs / 1000 + 0.82 * T, { cadence: 170, overstride: 0.25 });
      const g = rigGlobalPose(pose, undefined, { anchor: 'pelvis', skipValgus: true });
      return -(g.root.y + g.world[side === 'left' ? 27 : 28]!.y);
    };
    for (const side of ['left', 'right'] as const) {
      for (const s of truth.strikes![side].slice(1, 4)) {
        expect(ankle(s, side)).toBeLessThan(ankle(s - 40, side));
        expect(ankle(s, side)).toBeLessThan(ankle(s + 40, side));
      }
    }
  });

  it('adds dropouts at roughly the requested rate and reports them', () => {
    const { session, truth } = synthesizeSessionWithTruth({ type: 'squat', reps: 4, seed: 9, dropoutRate: 0.3 });
    const nulls = session.frames.filter((f) => f.landmarks === null).length;
    expect(nulls).toBe(truth.droppedFrames.length);
    expect(nulls / session.frames.length).toBeGreaterThan(0.2);
    expect(nulls / session.frames.length).toBeLessThan(0.4);
    expect(truth.lowVisibilityFrames.length).toBeGreaterThan(0);
  });

  it('keeps the protocol view when the camera differs (view mismatch cases)', () => {
    const { session, truth } = synthesizeSessionWithTruth({ type: 'squat', reps: 1, seed: 2, camera: { view: 'sagittal' } });
    expect(session.view).toBe('frontal');
    expect(truth.camera.view).toBe('sagittal');
    const f = session.frames[10]!;
    // camera-aligned world landmarks: in side view the hip line runs along the camera axis (z)
    expect(Math.abs(f.world![23]!.z - f.world![24]!.z)).toBeGreaterThan(Math.abs(f.world![23]!.x - f.world![24]!.x));
  });
});

describe('robustness', () => {
  it('produces finite landmarks and valid visibility for every type, extreme params and body sizes', () => {
    const cases: Parameters<typeof synthesizeSessionWithTruth>[0][] = [
      { type: 'squat', reps: 2, seed: 1, params: { depth: 1.3, kneeValgusL: 25, kneeValgusR: -8, trunkLateral: 10, weightShift: 0.3, fatigueDrift: 1 } },
      { type: 'jump_landing', reps: 2, seed: 2, params: { landingFlexion: 110, contactOffsetSec: -0.1, kneeValgusL: 20 }, body: { heightM: 1.5 } },
      { type: 'jump_landing', reps: 1, seed: 3, params: { landingFlexion: 5 }, body: { heightM: 2.0 } },
      { type: 'single_leg_squat', reps: 3, seed: 4, params: { stanceSide: 'right', pelvicDrop: 12, depth: 1.3 } },
      { type: 'running', reps: 6, seed: 5, params: { cadence: 220, overstride: 0.45, verticalOscillation: 0.2 } },
      { type: 'running', reps: 4, seed: 6, params: { cadence: 120, overstride: 0 }, camera: { view: 'frontal' }, leadInSec: 1, leadOutSec: 1 },
      { type: 'squat', reps: 0, seed: 7 },
    ];
    for (const spec of cases) {
      const { session } = synthesizeSessionWithTruth(spec);
      expect(session.frames.length).toBeGreaterThan(0);
      for (const f of session.frames) {
        for (const l of [...(f.landmarks ?? []), ...(f.world ?? [])]) {
          expect(Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z)).toBe(true);
          expect(l.visibility).toBeGreaterThanOrEqual(0);
          expect(l.visibility).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('synthesizes a 60 s session quickly', () => {
    const t0 = performance.now();
    synthesizeSessionWithTruth({ type: 'running', reps: 85, seed: 1 });
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
