import { describe, expect, it } from 'vitest';
import type { CameraView, FrameStats, PoseFrame, QualityCheckId, QualityInput, QualityReport, RigPose } from '../types';
import { QualityGate, evaluateQuality } from './gate';
import { defaultRigCamera, rigPoseFrame, sampleClip, type RigCamera } from '../rig/index';

const standing: RigPose = { shoulderAbductionL: 6, shoulderAbductionR: 6, elbowFlexionL: 10, elbowFlexionR: 10 };
const goodStats = (n = 5): FrameStats[] =>
  Array.from({ length: n }, (_, i) => ({ t: i * 300, meanLuma: 120, lumaStd: 40, personLuma: 110, backgroundLuma: 120, backgroundMotion: 3 }));

function buildInput(opts: {
  camera?: Partial<RigCamera>;
  view?: CameraView;
  protocolView?: CameraView;
  pose?: (t: number) => RigPose;
  frames?: number;
  stats?: FrameStats[];
  expectStill?: boolean;
  edit?: (f: PoseFrame, i: number) => PoseFrame;
}): QualityInput {
  const camera: RigCamera = { ...defaultRigCamera(opts.view ?? 'frontal'), ...(opts.camera ?? {}) };
  const n = opts.frames ?? 45;
  const frames: PoseFrame[] = [];
  for (let i = 0; i < n; i++) {
    const t = i * 33.33;
    let f = rigPoseFrame((opts.pose ?? (() => standing))(t / 1000), camera, t);
    if (opts.edit) f = opts.edit(f, i);
    frames.push(f);
  }
  return {
    frames,
    stats: opts.stats ?? goodStats(),
    video: { width: camera.width, height: camera.height, mirrored: false },
    protocol: { view: opts.protocolView ?? opts.view ?? 'frontal', type: 'squat' },
    expectStill: opts.expectStill ?? true,
  };
}

const check = (r: QualityReport, id: QualityCheckId) => r.checks.find((c) => c.id === id)!;

describe('evaluateQuality', () => {
  it('passes every check for a well framed standing person', () => {
    const r = evaluateQuality(buildInput({}));
    for (const c of r.checks) expect([c.id, c.status]).toEqual([c.id, 'pass']);
    expect(r.allRequiredPass).toBe(true);
    expect(r.primaryIssue).toBeUndefined();
    expect(r.detectedView).toBe('frontal');
    expect(r.checks.map((c) => c.id)).toEqual([
      'person_present', 'full_body', 'distance', 'view_angle', 'framing', 'lighting', 'occlusion', 'camera_motion', 'stability',
    ]);
  });

  it('returns pending checks, not failures, for fewer than 10 frames and never throws on empty input', () => {
    const r = evaluateQuality(buildInput({ frames: 6 }));
    expect(r.checks.every((c) => c.status === 'pending')).toBe(true);
    expect(r.allRequiredPass).toBe(false);
    expect(r.primaryIssue).toBeUndefined();
    const empty = evaluateQuality({ frames: [], stats: [], video: { width: 0, height: 0, mirrored: false }, protocol: { view: 'frontal', type: 'squat' }, expectStill: true });
    expect(empty.checks.length).toBe(9);
  });

  it('person_present fails when the pose is missing in most frames', () => {
    const r = evaluateQuality(buildInput({ edit: (f, i) => (i % 2 ? { t: f.t, landmarks: null, world: null } : f) }));
    expect(check(r, 'person_present').status).toBe('fail');
    expect(check(r, 'person_present').fix).toBe('Step into the frame.');
    expect(r.primaryIssue?.id).toBe('person_present');
  });

  it('full_body names the region and edge when the feet are cut off', () => {
    const r = evaluateQuality(buildInput({ camera: { pitchDeg: -12 } }));
    const c = check(r, 'full_body');
    expect(c.status).toBe('fail');
    expect(c.edge).toBe('bottom');
    expect(c.regions).toContain('feet');
    expect(c.message).toMatch(/out of frame$/);
    expect(c.fix).toMatch(/^Move the camera back or tilt it down so your .*feet are visible\.$/);
    expect(r.primaryIssue?.id).toBe('full_body');
  });

  it('full_body reports the top edge when the head is cut off', () => {
    const r = evaluateQuality(buildInput({ camera: { pitchDeg: 14 } }));
    const c = check(r, 'full_body');
    expect(c.status).toBe('fail');
    expect(c.regions?.[0]).toBe('head');
    expect(c.edge).toBe('top');
    expect(c.fix).toMatch(/tilt it up/);
  });

  it('full_body only warns when just the arms leave the frame', () => {
    const wide: RigPose = { ...standing, shoulderAbductionL: 90, shoulderAbductionR: 90, elbowFlexionL: 0, elbowFlexionR: 0 };
    const r = evaluateQuality(buildInput({ camera: { width: 720, height: 1280, fovDeg: 58, distanceM: 2.3 }, pose: () => wide }));
    const c = check(r, 'full_body');
    expect(c.status).toBe('warn');
    expect(c.regions).toEqual(['arms']);
    expect(c.required).toBe(true);
    expect(r.allRequiredPass).toBe(true);
  });

  it('distance fails too close and too far with the step instructions', () => {
    const close = evaluateQuality(buildInput({ camera: { distanceM: 1.5 } }));
    expect(check(close, 'distance').status).toBe('fail');
    expect(check(close, 'distance').fix).toBe('Step back about one step.');
    // head and feet both cut: the full-body fix asks to step back rather than tilt the camera
    expect(check(close, 'full_body').fix).toBe('Step back about one step so your whole body is in the frame.');
    const far = evaluateQuality(buildInput({ camera: { distanceM: 6.5 } }));
    expect(check(far, 'distance').status).toBe('fail');
    expect(check(far, 'distance').fix).toBe('Come about one step closer.');
    expect(far.primaryIssue?.id).toBe('distance');
  });

  it('view_angle fails side-on when a frontal view is required, and frontal when side-on is required', () => {
    const side = evaluateQuality(buildInput({ view: 'sagittal', protocolView: 'frontal' }));
    expect(side.detectedView).toBe('sagittal');
    expect(check(side, 'view_angle').status).toBe('fail');
    expect(check(side, 'view_angle').fix).toBe('Face the camera directly.');
    const front = evaluateQuality(buildInput({ view: 'frontal', protocolView: 'sagittal' }));
    expect(check(front, 'view_angle').fix).toBe('Turn side-on to the camera.');
    const ok = evaluateQuality(buildInput({ view: 'sagittal' }));
    expect(check(ok, 'view_angle').status).toBe('pass');
    expect(ok.allRequiredPass).toBe(true);
  });

  it('view_angle checks the camera height through the hip position', () => {
    const low = evaluateQuality(buildInput({ camera: { heightM: 0.35, distanceM: 4.2 } }));
    expect(check(low, 'view_angle').message).toBe('The camera is too low');
    expect(check(low, 'view_angle').fix).toBe('Place the camera at about hip height.');
    const high = evaluateQuality(buildInput({ camera: { heightM: 1.8, distanceM: 4.2 } }));
    expect(check(high, 'view_angle').message).toBe('The camera is too high');
  });

  it('framing gives the direction from the user point of view and detects camera roll', () => {
    // camera shifted toward the person's left: the person appears on the image left and must move to their left
    const offLeft = evaluateQuality(buildInput({ camera: { lateralOffsetM: 0.9 } }));
    // off-centre is advice (warn) unless the body is near the frame edge
    expect(check(offLeft, 'framing').status).toBe('warn');
    expect(check(offLeft, 'framing').fix).toBe('Move a little to your left.');
    const offRight = evaluateQuality(buildInput({ camera: { lateralOffsetM: -0.9 } }));
    expect(check(offRight, 'framing').fix).toBe('Move a little to your right.');
    // mirrored preview does not change the instruction
    const mirrored = buildInput({ camera: { lateralOffsetM: 0.9 } });
    mirrored.video.mirrored = true;
    expect(check(evaluateQuality(mirrored), 'framing').fix).toBe('Move a little to your left.');
    const rolled = evaluateQuality(buildInput({ camera: { rollDeg: 12 } }));
    expect(check(rolled, 'framing').message).toBe('The camera is tilted');
    expect(check(rolled, 'framing').status).toBe('warn');
  });

  it('lighting fails in the dark and with strong backlight, and tolerates missing optional fields', () => {
    const dark = evaluateQuality(buildInput({ stats: goodStats().map((s) => ({ ...s, meanLuma: 35 })) }));
    expect(check(dark, 'lighting').status).toBe('fail');
    expect(check(dark, 'lighting').fix).toBe('Turn on a light or face a window.');
    const backlit = evaluateQuality(buildInput({ stats: goodStats().map((s) => ({ ...s, personLuma: 40, backgroundLuma: 160 })) }));
    expect(check(backlit, 'lighting').message).toBe('Strong light behind you');
    const minimal = evaluateQuality(buildInput({ stats: [{ t: 0, meanLuma: 120, lumaStd: 40 }] }));
    expect(check(minimal, 'lighting').status).toBe('pass');
    expect(check(minimal, 'camera_motion').status).toBe('pending');
    expect(check(minimal, 'camera_motion').required).toBe(false);
    expect(minimal.allRequiredPass).toBe(true);
    const none = evaluateQuality(buildInput({ stats: [] }));
    expect(check(none, 'lighting').status).toBe('pending');
    expect(none.allRequiredPass).toBe(false);
  });

  it('camera_motion warns for a moving background and blocks only when the camera moves a lot', () => {
    const moving = (v: number, n = 5) => evaluateQuality(buildInput({ stats: goodStats(n).map((s) => ({ ...s, backgroundMotion: v })) }));
    const mild = moving(15);
    expect(check(mild, 'camera_motion').status).toBe('warn');
    expect(check(mild, 'camera_motion').fix).toBe('Rest the camera on a stable surface.');
    expect(mild.allRequiredPass).toBe(true);
    // boundaries: 11.9 passes, 12 warns, 23.9 warns, 24 blocks
    expect(check(moving(11.9), 'camera_motion').status).toBe('pass');
    expect(check(moving(12), 'camera_motion').status).toBe('warn');
    expect(check(moving(23.9), 'camera_motion').status).toBe('warn');
    const severe = moving(24);
    expect(check(severe, 'camera_motion')).toMatchObject({ status: 'fail', message: 'The camera is moving too much to start' });
    expect(severe.allRequiredPass).toBe(false);
    expect(severe.primaryIssue?.id).toBe('camera_motion');
    // a single noisy sample (someone walking past, a flicker) never blocks: at least 3 samples are needed
    expect(check(moving(40, 2), 'camera_motion').status).toBe('warn');
    // the median ignores one bad sample among steady ones
    const blip = evaluateQuality(buildInput({ stats: goodStats().map((s, i) => ({ ...s, backgroundMotion: i === 2 ? 60 : 3 })) }));
    expect(check(blip, 'camera_motion').status).toBe('pass');
  });

  it('occlusion fails when the legs have low visibility', () => {
    const r = evaluateQuality(buildInput({
      edit: (f) => {
        for (const j of [25, 26, 27, 28]) f.landmarks![j]!.visibility = 0.4;
        return f;
      },
    }));
    expect(check(r, 'occlusion').status).toBe('fail');
    expect(check(r, 'occlusion').regions).toEqual(['knees', 'ankles']);
  });

  it('stability is only checked when the user should stand still', () => {
    const moving = (t: number) => sampleClip('squat', 0.2 + t);
    const still = evaluateQuality(buildInput({ pose: moving, expectStill: true }));
    // ordinary movement during setup (a practice squat) is advice only, so it never delays the start
    expect(check(still, 'stability').status).toBe('warn');
    expect(check(still, 'stability').fix).toBe('Hold still for a moment.');
    expect(still.allRequiredPass).toBe(true);
    const notExpected = evaluateQuality(buildInput({ pose: moving, expectStill: false }));
    expect(check(notExpected, 'stability')).toMatchObject({ status: 'pass', message: 'Not checked while moving' });
  });

  it('stability blocks the start for large movement or jittery landmarks, never for a still person', () => {
    // deterministic ±px jitter on every landmark, in raw pixels of the 1280×720 rig camera
    let seed = 11;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296 - 0.5) * 2;
    const jitter = (px: number) => (f: PoseFrame) => {
      for (const l of f.landmarks!) {
        l.x += (rand() * px) / 1280;
        l.y += (rand() * px) / 720;
      }
      return f;
    };
    expect(check(evaluateQuality(buildInput({})), 'stability').status).toBe('pass');
    expect(check(evaluateQuality(buildInput({ edit: jitter(4) })), 'stability').status).toBe('pass'); // normal detector noise
    expect(check(evaluateQuality(buildInput({ edit: jitter(10) })), 'stability').status).toBe('warn');
    const jittery = evaluateQuality(buildInput({ edit: jitter(24) }));
    expect(check(jittery, 'stability')).toMatchObject({ status: 'fail', message: 'Too much movement to start' });
    expect(check(jittery, 'stability').fix).toMatch(/add more light/);
    expect(jittery.allRequiredPass).toBe(false);
    const jumping = evaluateQuality(buildInput({ pose: (t) => sampleClip('jump_landing', 0.2 + t) }));
    expect(check(jumping, 'stability').status).toBe('fail');
    // side-on (running): the person may already be running during setup, so stillness is not checked
    const runningSetup = evaluateQuality(buildInput({ view: 'sagittal', edit: jitter(24) }));
    expect(check(runningSetup, 'stability')).toMatchObject({ status: 'pass', message: 'Not checked while moving' });
  });

  it('picks the primary issue by priority', () => {
    const r = evaluateQuality(buildInput({ camera: { distanceM: 6.5 }, stats: goodStats().map((s) => ({ ...s, meanLuma: 30 })) }));
    expect(check(r, 'lighting').status).toBe('fail');
    expect(r.primaryIssue?.id).toBe('distance');
  });

  it('evaluates a 45-frame window in under 2 ms', () => {
    const input = buildInput({});
    for (let i = 0; i < 20; i++) evaluateQuality(input);
    const runs = 200;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) evaluateQuality(input);
    expect((performance.now() - t0) / runs).toBeLessThan(2);
  });
});

describe('QualityGate', () => {
  const pass = { checks: [], allRequiredPass: true, detectedView: 'frontal' } as QualityReport;
  const fail = { ...pass, allRequiredPass: false };

  it('opens after a short hold (700 ms default) of passing, then counts down', () => {
    const g = new QualityGate();
    expect(g.update(pass, 0)).toEqual({ open: false, passingForMs: 0, countdownMs: null });
    expect(g.update(pass, 500).open).toBe(false);
    const opened = g.update(pass, 700);
    expect(opened).toEqual({ open: true, passingForMs: 700, countdownMs: 3000 });
    expect(g.update(pass, 2200).countdownMs).toBe(1500);
    expect(g.update(pass, 9000).countdownMs).toBe(0);
  });

  it('ignores brief blips but resets after a sustained failure', () => {
    const g = new QualityGate(1500, 3000, 400);
    g.update(pass, 0);
    g.update(pass, 2000);
    // a 200 ms blip does not reset the hold or close the countdown
    expect(g.update(fail, 2100).open).toBe(true);
    expect(g.update(fail, 2300).open).toBe(true);
    expect(g.update(pass, 2400).passingForMs).toBe(2400);
    // a failure lasting >= 400 ms resets everything
    g.update(fail, 2500);
    expect(g.update(fail, 2900)).toEqual({ open: false, passingForMs: 0, countdownMs: null });
    expect(g.update(pass, 3000).passingForMs).toBe(0);
    expect(g.update(pass, 4400).open).toBe(false);
    expect(g.update(pass, 4500).open).toBe(true);
    g.reset();
    expect(g.update(pass, 4600).open).toBe(false);
  });

  const closed = { open: false, passingForMs: 0, countdownMs: null };

  it('at 30 fps keeps the 400 ms grace: a 300 ms blip is ignored, a 400 ms failure resets', () => {
    const g = new QualityGate();
    const frame = 1000 / 30;
    let t = 0;
    for (; t < 2000; t += frame) g.update(pass, t);
    expect(g.update(pass, t).open).toBe(true);
    expect(g.effectiveGraceMs).toBe(400);
    t += frame;
    const blipStart = t;
    for (; t < blipStart + 300; t += frame) expect(g.update(fail, t).open).toBe(true);
    expect(g.update(pass, t).passingForMs).toBeCloseTo(t, 6);
    t += frame;
    const failStart = t;
    let state = g.update(fail, t);
    while (t - failStart < 400) {
      expect(state.open).toBe(true);
      t += frame;
      state = g.update(fail, t);
    }
    expect(state).toEqual(closed);
  });

  it('at 2 fps ignores one or two bad frames and resets only after three in a row', () => {
    const g = new QualityGate();
    let t = 0;
    for (; t <= 2000; t += 500) g.update(pass, t);
    // one frame every 500 ms: the grace becomes 1.5 frames (750 ms) instead of 400 ms
    expect(g.effectiveGraceMs).toBe(750);
    expect(g.update(fail, t).open).toBe(true);
    expect(g.update(pass, (t += 500)).open).toBe(true);
    // two bad frames in a row: a fixed 400 ms grace would cancel the countdown here
    expect(g.update(fail, (t += 500)).open).toBe(true);
    expect(g.update(fail, (t += 500)).open).toBe(true);
    expect(g.update(pass, (t += 500)).passingForMs).toBe(t);
    // a failure lasting three frames (1 s) is real: everything resets
    expect(g.update(fail, (t += 500)).open).toBe(true);
    expect(g.update(fail, (t += 500)).open).toBe(true);
    expect(g.update(fail, (t += 500))).toEqual(closed);
    expect(g.update(pass, (t += 500)).passingForMs).toBe(0);

    // the same frames with a fixed 400 ms grace (no frame-interval allowance) reset after two bad frames
    const fixed = new QualityGate(700, 3000, 400, 0);
    let u = 0;
    for (; u <= 2000; u += 500) fixed.update(pass, u);
    expect(fixed.update(fail, u).open).toBe(true);
    expect(fixed.update(fail, (u += 500))).toEqual(closed);
  });

  it('estimates the frame interval from recent updates and starts again after a reset', () => {
    const g = new QualityGate();
    expect(g.effectiveGraceMs).toBe(400);
    for (let t = 0; t <= 3000; t += 1000) g.update(pass, t);
    expect(g.effectiveGraceMs).toBe(1500); // 1 fps
    g.reset();
    expect(g.effectiveGraceMs).toBe(400);
    // one long pause among regular 30 fps updates does not stretch the grace (median of recent intervals)
    for (const t of [0, 33, 66, 100, 700, 733]) g.update(pass, t);
    expect(g.effectiveGraceMs).toBe(400);
  });
});
