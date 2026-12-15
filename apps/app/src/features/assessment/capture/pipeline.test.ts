/**
 * Live pipeline + recorder on synthetic rig frames (no camera): the gate opens on a well-framed standing person,
 * reps are counted live, the in-progress rep is discarded on interruption, and resumed segments continue after a
 * gap without synthesised frames.
 */
import { describe, expect, it } from 'vitest';
import { getProtocol, PROTOCOL_VERSION, synthesizeSession, type FrameStats, type PoseFrame } from '@moveguard/core';
import { formCueFor, repCues, setupCueFor, SetupCueThrottle } from './cues';
import { LivePipeline } from './pipeline';
import { RESUME_GAP_MS, SessionRecorder } from './recorder';

const GOOD_STATS = (t: number): FrameStats => ({ t, meanLuma: 120, lumaStd: 40, personLuma: 115, backgroundLuma: 120, backgroundMotion: 1 });

function feed(pipeline: LivePipeline, frames: PoseFrame[], expectStill: (f: PoseFrame) => boolean, onFrame?: (f: PoseFrame, r: ReturnType<LivePipeline['push']>) => void) {
  let lastStats = -Infinity;
  for (const f of frames) {
    if (f.t - lastStats >= 250) {
      pipeline.pushStats(GOOD_STATS(f.t));
      lastStats = f.t;
    }
    const r = pipeline.push(f, expectStill(f));
    onFrame?.(f, r);
  }
}

function recorderFor(session: ReturnType<typeof synthesizeSession>) {
  return new SessionRecorder({
    clientSessionId: 'test-1',
    type: session.type,
    protocolVersion: PROTOCOL_VERSION,
    view: session.view,
    startedAt: session.startedAt,
    video: session.video,
    painReported: false,
  });
}

describe('live pipeline on synthetic frames', () => {
  const session = synthesizeSession({ type: 'squat', reps: 8, seed: 11, leadInSec: 3, leadOutSec: 1.5 });
  const leadEnd = 3000;

  it('opens the gate while the person stands still in frame, then counts reps on recorded frames', () => {
    const pipeline = new LivePipeline({ type: 'squat', view: 'frontal' }, session.video);
    const recorder = recorderFor(session);
    let gateOpenAt: number | null = null;
    let startIndex = -1;
    feed(
      pipeline,
      session.frames,
      (f) => f.t < leadEnd,
      (f, r) => {
        if (r.gateOpen && gateOpenAt === null) gateOpenAt = f.t;
        if (startIndex < 0 && gateOpenAt !== null) {
          startIndex = session.frames.indexOf(f);
          recorder.beginSegment(f.t, session.video);
        }
        if (startIndex >= 0) recorder.push(f, r.smoothed);
      },
    );
    expect(pipeline.latestQuality?.allRequiredPass).toBe(true);
    expect(gateOpenAt).not.toBeNull();
    // ≥ 10 frames must be collected first
    // opens quickly: the 1 s quality window fills, then a 700 ms hold
    expect(gateOpenAt!).toBeGreaterThanOrEqual(700);
    expect(gateOpenAt!).toBeLessThan(leadEnd);
    expect(recorder.completedReps).toBeGreaterThanOrEqual(7);
    expect(recorder.completedReps).toBeLessThanOrEqual(8);
    const final = recorder.finalSession('2026-12-15T10:00:00.000Z');
    expect(final.frames[0]!.t).toBe(0);
    expect(final.reps.map((r) => r.index)).toEqual(final.reps.map((_, i) => i));
    // recorded frames are RAW detector output (never the smoothed display copy)
    expect(final.frames).toHaveLength(session.frames.length - startIndex);
    final.frames.forEach((f, i) => expect(f.landmarks).toBe(session.frames[startIndex + i]!.landmarks));
  });

  it('reports a lost person and asks them to step into frame', () => {
    const pipeline = new LivePipeline({ type: 'squat', view: 'frontal' }, session.video);
    const empty: PoseFrame[] = Array.from({ length: 40 }, (_, i) => ({ t: i * 33, landmarks: null, world: null }));
    let last: ReturnType<LivePipeline['push']> | null = null;
    feed(pipeline, empty, () => true, (_f, r) => (last = r));
    expect(last!.lost).toBe(true);
    expect(last!.gateOpen).toBe(false);
    expect(last!.quality?.primaryIssue?.id).toBe('person_present');
    expect(setupCueFor(last!.quality?.primaryIssue, 'frontal')).toBe('step_into_frame');
  });
});

describe('session recorder', () => {
  const session = synthesizeSession({ type: 'squat', reps: 4, seed: 5, leadInSec: 1.5 });

  it('discards the in-progress rep and resumes after a gap without synthesised frames', () => {
    const pipeline = new LivePipeline({ type: 'squat', view: 'frontal' }, session.video);
    const recorder = recorderFor(session);
    recorder.beginSegment(session.frames[0]!.t, session.video);
    let cut = -1;
    session.frames.forEach((f, i) => {
      const r = pipeline.push(f, false);
      if (cut >= 0) return;
      const { newReps } = recorder.push(f, r.smoothed);
      // interrupt part-way into the third rep
      if (newReps.length && recorder.completedReps === 2) cut = i + 20;
    });
    expect(recorder.completedReps).toBeGreaterThanOrEqual(2);
    const lastRepEnd = recorder.repSegments[recorder.completedReps - 1]!.endT;
    recorder.endSegment(true);
    expect(recorder.lastT).toBeLessThanOrEqual(lastRepEnd);
    const cp = recorder.checkpointSession();
    expect(cp.frames.every((f) => f.t <= lastRepEnd)).toBe(true);

    // a resumed recorder (e.g. after reload) continues the same session
    const resumed = new SessionRecorder(recorder.init, cp);
    expect(resumed.completedReps).toBe(recorder.completedReps);
    resumed.beginSegment(5_000_000, session.video);
    const p2 = new LivePipeline({ type: 'squat', view: 'frontal' }, session.video);
    const f0 = { ...session.frames[0]!, t: 5_000_000 };
    resumed.push(f0, p2.push(f0, false).smoothed);
    expect(resumed.lastT).toBeCloseTo(cp.frames[cp.frames.length - 1]!.t + RESUME_GAP_MS, 6);
  });

  it('with no completed rep, a checkpoint holds no frames', () => {
    const recorder = recorderFor(session);
    recorder.beginSegment(0, session.video);
    const p = new LivePipeline({ type: 'squat', view: 'frontal' }, session.video);
    for (const f of session.frames.slice(0, 20)) recorder.push(f, p.push(f, false).smoothed);
    expect(recorder.checkpointSession().frames).toHaveLength(0);
    expect(recorder.finalSession('x').frames).toHaveLength(20);
  });
});

describe('cues', () => {
  const allowed = getProtocol('squat').liveCues;

  it('throttles setup guidance to ≥ 4 s apart and ≥ 8 s for the same cue', () => {
    const t = new SetupCueThrottle();
    expect(t.next('step_back', 0)).toBe('step_back');
    expect(t.next('come_closer', 1000)).toBeNull();
    expect(t.next('step_back', 5000)).toBeNull();
    expect(t.next('come_closer', 5000)).toBe('come_closer');
    expect(t.next('come_closer', 13_500)).toBe('come_closer');
  });

  it('maps quality issues to catalogued setup cues', () => {
    const issue = (id: string, message: string, extra: object = {}) => ({ id, message, status: 'fail', required: true, ...extra }) as never;
    expect(setupCueFor(issue('full_body', 'Feet not visible', { edge: 'bottom', regions: ['feet'] }), 'frontal')).toBe('show_feet');
    expect(setupCueFor(issue('distance', "You're too far from the camera"), 'frontal')).toBe('come_closer');
    expect(setupCueFor(issue('view_angle', "You're facing the camera"), 'sagittal')).toBe('turn_side_on');
    expect(setupCueFor(issue('view_angle', 'The camera is too low'), 'frontal')).toBe('camera_hip_height');
    expect(setupCueFor(issue('framing', "You're off to one side", { fix: 'Move a little to your left' }), 'frontal')).toBe('move_left');
    expect(setupCueFor(issue('lighting', 'Strong light behind you'), 'frontal')).toBe('light_behind');
  });

  it('speaks a form cue only for clear-cut knee-in reps, then the count', () => {
    const rep = (left: number) => ({ kind: 'rep_completed' as const, t: 0, live: { kneeInPeakDeg: { left, right: 2 } } });
    expect(formCueFor(rep(15), 'squat', allowed)).toBe('knees_aligned');
    expect(formCueFor(rep(7), 'squat', allowed)).toBeNull();
    expect(repCues(3, 8, 'squat', 'knees_aligned', allowed)).toEqual(['knees_aligned', 'rep_3']);
    expect(repCues(7, 8, 'squat', null, allowed)).toEqual(['last_rep']);
    expect(repCues(8, 8, 'squat', null, allowed)).toEqual([]);
    expect(repCues(5, 10, 'single_leg_squat', null, getProtocol('single_leg_squat').liveCues)).toEqual(['switch_sides']);
    expect(repCues(5, 16, 'running', null, getProtocol('running').liveCues)).toEqual([]);
  });
});
