/**
 * Data for the "Why MoveGuard" illustration: rep 1 and rep 8 of a simulated squat set with fatigue drift,
 * taken at the bottom of each rep. Analysed by the real core code; never presented as a real person.
 */
import { extractFeatures, packLandmarks, synthesizeSession, type VideoGeometry } from '@moveguard/core';
import { applyFraming, displayFraming, kneeInAngle } from '../demo/demoModel';

export interface DriftPose {
  rep: number;
  /** Flat landmarks, re-framed for display (uniform zoom shared by both poses) */
  landmarks: number[];
  kneeIn: { left: number | null; right: number | null };
}

export interface DriftIllustration {
  video: VideoGeometry;
  first: DriftPose;
  last: DriftPose;
}

let cached: DriftIllustration | null | undefined;

export function computeDriftIllustration(): DriftIllustration | null {
  if (cached !== undefined) return cached;
  const session = synthesizeSession({
    type: 'squat',
    reps: 8,
    seed: 5150,
    noise: 0,
    jitterMs: 0,
    leadOutSec: 0.5,
    params: { fatigueDrift: 1, kneeValgusL: 9, kneeValgusR: 9 },
  });
  const features = extractFeatures(session);
  const reps = features.reps.filter((r) => r.valid && r.events.bottomT !== undefined);
  const nearest = (t: number) =>
    session.frames.reduce((best, f) => (Math.abs(f.t - t) < Math.abs(best.t - t) ? f : best), session.frames[0]!);
  const pose = (repIndex: number): DriftPose | null => {
    const rep = reps[repIndex];
    if (!rep) return null;
    const frame = nearest(rep.events.bottomT!);
    if (!frame.landmarks) return null;
    const flat = packLandmarks(frame.landmarks);
    const { width, height } = session.video;
    return {
      rep: repIndex + 1,
      landmarks: flat,
      kneeIn: { left: kneeInAngle(flat, 'left', width, height), right: kneeInAngle(flat, 'right', width, height) },
    };
  };
  const first = pose(0);
  const last = pose(reps.length - 1);
  if (first && last) {
    const framing = displayFraming([first.landmarks, last.landmarks], session.video, 4 / 5, 0.8);
    first.landmarks = applyFraming(first.landmarks, framing);
    last.landmarks = applyFraming(last.landmarks, framing);
  }
  cached = first && last ? { video: session.video, first, last } : null;
  return cached;
}
