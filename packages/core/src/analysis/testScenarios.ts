/**
 * Synthetic recordings for the floor-contact rules of analysis v3 (tests and parity fixtures only; never user data).
 * They are built from rig sessions, so no real person's landmarks are involved.
 */
import type { PoseFrame, RecordedSession } from '../types';
import { synthesizeSession } from '../rig/index';
import { CLIP_TIMING } from '../rig/clips';
import type { SyntheticSessionSpec } from '../rig/types';

export const SCENARIO_LEAD_IN_SEC = 1.5;

export interface JumpsInPlaceSpec {
  reps: number;
  seed: number;
  /** time kept after each contact before the join to the next countermovement bottom, s */
  holdSec: number;
  fps?: number;
  params?: SyntheticSessionSpec['params'];
}

/**
 * Jumps in place, back to back: each rep of a synthetic jump session is cut `holdSec` after its contact and joined to
 * the next rep's countermovement bottom (both deep knee bends with the feet planted, so the ankles never leave the
 * floor at a join). Ground contact from landing to the next take-off is then about holdSec + 0.3 s. Landmark noise
 * 0.001; timestamps are rebuilt at the frame rate.
 */
export function jumpsInPlace(spec: JumpsInPlaceSpec): RecordedSession {
  const J = CLIP_TIMING.jump_landing;
  const fps = spec.fps ?? 30;
  const s = synthesizeSession({
    type: 'jump_landing',
    reps: spec.reps,
    seed: spec.seed,
    leadInSec: SCENARIO_LEAD_IN_SEC,
    leadOutSec: 1.5,
    fps,
    noise: 0.001,
    params: spec.params,
  });
  const kept = s.frames.filter((f) => {
    const t = f.t / 1000;
    const i = Math.min(spec.reps - 1, Math.max(0, Math.floor((t - SCENARIO_LEAD_IN_SEC) / J.repSec)));
    const rel = t - SCENARIO_LEAD_IN_SEC - i * J.repSec;
    return (i === 0 || rel >= J.cmBottom) && (i === spec.reps - 1 || rel < J.contact + spec.holdSec);
  });
  return { ...s, frames: kept.map((f, k): PoseFrame => ({ ...f, t: (k * 1000) / fps })) };
}

/** A synthetic jump session recorded in a squat assessment: countermovement jumps instead of squats. */
export function jumpsAsSquats(reps: number, seed: number): RecordedSession {
  return { ...synthesizeSession({ type: 'jump_landing', reps, seed }), type: 'squat' };
}

/**
 * From `fromMs` on, the ankles, heels and feet (27–32) sit `dy` (normalised image units) higher in the picture, as
 * after a step back with the camera at hip height (the hips stay put). Nobody leaves the floor.
 */
export function liftFeet(session: RecordedSession, fromMs: number, dy: number): RecordedSession {
  const lift = (lms: PoseFrame['landmarks']) => lms && lms.map((l, j) => (j >= 27 && j <= 32 ? { ...l, y: l.y - dy } : l));
  return { ...session, frames: session.frames.map((f) => (f.t < fromMs ? f : { ...f, landmarks: lift(f.landmarks) })) };
}
