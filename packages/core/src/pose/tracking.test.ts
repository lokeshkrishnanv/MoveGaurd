import { describe, expect, it } from 'vitest';
import type { PoseFrame, RigPose } from '../types';
import { TrackingMonitor, frameTorsoLengthPx } from './tracking';
import { defaultRigCamera, rigPoseFrame } from '../rig/index';
import { rigSquatLegAngles } from '../rig/index';

const cam = defaultRigCamera('frontal');
const video = { width: cam.width, height: cam.height, mirrored: false };
const standing: RigPose = { shoulderAbductionL: 6, shoulderAbductionR: 6 };
const squatBottom = (): RigPose => {
  const a = rigSquatLegAngles(0.38);
  return {
    ...standing,
    hipFlexionL: a.hipFlexion, hipFlexionR: a.hipFlexion,
    kneeFlexionL: a.kneeFlexion, kneeFlexionR: a.kneeFlexion,
    ankleFlexionL: a.ankleFlexion, ankleFlexionR: a.ankleFlexion,
    trunkFlexion: 25,
  };
};
const frame = (pose: RigPose, t: number): PoseFrame => rigPoseFrame(pose, cam, t);

describe('TrackingMonitor', () => {
  it('reports tracking with confidence from required landmarks on a clean stance', () => {
    const m = new TrackingMonitor({ video });
    let s = m.update(frame(standing, 0));
    for (let i = 1; i < 10; i++) s = m.update(frame(standing, i * 33));
    expect(s.status).toBe('tracking');
    expect(s.confidence).toBeGreaterThan(0.95);
    expect(s.lowerLimbConfidence).toBeGreaterThan(0.95);
    expect(s.glitchLandmarks).toEqual([]);
    expect(s.msSinceGood).toBe(0);
    expect(s.torsoLengthPx).toBeGreaterThan(0);
  });

  it('flags an isolated jump of one landmark as a glitch and not its return', () => {
    const m = new TrackingMonitor({ video });
    for (let i = 0; i < 10; i++) m.update(frame(standing, i * 33));
    const base = frame(standing, 330);
    const tl = frameTorsoLengthPx(base.landmarks!, video)!;
    const spiked = structuredClone(base);
    spiked.landmarks![25]!.x += (0.7 * tl) / video.width;
    const s = m.update(spiked);
    expect(s.glitchLandmarks).toEqual([25]);
    expect(s.failure).toBe('glitch');
    expect(s.status).toBe('degraded');
    const back = m.update(frame(standing, 363));
    expect(back.glitchLandmarks).toEqual([]);
    expect(back.status).toBe('tracking');
  });

  it('does not flag a coherent fast squat descent of connected joints', () => {
    const m = new TrackingMonitor({ video });
    // 10 fps: the whole descent happens between two frames 100 ms apart
    for (let i = 0; i < 5; i++) m.update(frame(standing, i * 100));
    const s = m.update(frame(squatBottom(), 500));
    expect(s.glitchLandmarks).toEqual([]);
    expect(s.failure).toBeNull();
    expect(s.fastMovement).toBe(true);
    expect(s.status).toBe('tracking');
  });

  it('goes lost when required landmarks stay unusable longer than lostAfterMs', () => {
    const m = new TrackingMonitor({ video, lostAfterMs: 500 });
    for (let i = 0; i < 10; i++) m.update(frame(standing, i * 33));
    let last = m.update(frame(standing, 330));
    const occluded = (t: number) => {
      const f = frame(standing, t);
      for (const j of [27, 28, 29, 30, 31, 32]) f.landmarks![j]!.visibility = 0.2;
      return f;
    };
    const statuses: string[] = [];
    for (let t = 363; t <= 330 + 700; t += 33) {
      last = m.update(occluded(t));
      statuses.push(last.status);
    }
    expect(statuses[0]).toBe('degraded');
    expect(last.status).toBe('lost');
    expect(last.msSinceGood).toBeGreaterThanOrEqual(500);
    // recovery
    const ok = m.update(frame(standing, 1100));
    expect(ok.status).toBe('tracking');
  });

  it('reports no_person for null frames and degraded for held lower-limb landmarks', () => {
    const m = new TrackingMonitor({ video });
    m.update(frame(standing, 0));
    const none = m.update({ t: 33, landmarks: null, world: null });
    expect(none.status).toBe('no_person');
    expect(none.confidence).toBe(0);
    const held = m.update(frame(standing, 66), [27]);
    expect(held.heldLandmarks).toEqual([27]);
    expect(held.status).toBe('degraded');
  });

  it('treats a sudden visibility collapse as a tracking failure', () => {
    const m = new TrackingMonitor({ video });
    for (let i = 0; i < 5; i++) m.update(frame(standing, i * 33));
    const f = frame(standing, 165);
    for (const j of [23, 24, 25, 26]) f.landmarks![j]!.visibility = 0.1;
    const s = m.update(f);
    expect(s.failure).toBe('visibility_collapse');
    expect(s.status).toBe('degraded');
  });

  it('uses the torso length from the setup phase when given', () => {
    const m = new TrackingMonitor({ video, torsoLengthPx: 200 });
    const s = m.update(frame(standing, 0));
    expect(s.torsoLengthPx).toBe(200);
    m.reset();
    expect(m.update(frame(standing, 0)).msSinceGood).toBe(0);
  });
});
