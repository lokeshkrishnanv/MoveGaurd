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
import { restartsTakeOnResume } from './machine';
import { TrackingFailureTracker, type FrameVerdict } from './trackingFailure';

const GOOD_STATS = (t: number): FrameStats => ({ t, meanLuma: 120, lumaStd: 40, personLuma: 115, backgroundLuma: 120, backgroundMotion: 1 });

function feed(
  pipeline: LivePipeline,
  frames: PoseFrame[],
  expectStill: (f: PoseFrame) => boolean,
  onFrame?: (f: PoseFrame, r: ReturnType<LivePipeline['push']>) => void,
  stats: (t: number) => FrameStats = GOOD_STATS,
) {
  let lastStats = -Infinity;
  for (const f of frames) {
    if (f.t - lastStats >= 250) {
      pipeline.pushStats(stats(f.t));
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

  it('keeps the gate closed while the camera moves a lot, and opens once it is steady', () => {
    const pipeline = new LivePipeline({ type: 'squat', view: 'frontal' }, session.video);
    const standing = session.frames.filter((f) => f.t < leadEnd);
    let opened = false;
    // a hand-held phone: the background changes strongly between samples
    feed(pipeline, standing, () => true, (_f, r) => (opened ||= r.gateOpen), (t) => ({ ...GOOD_STATS(t), backgroundMotion: 30 }));
    expect(opened).toBe(false);
    expect(pipeline.latestQuality?.primaryIssue?.id).toBe('camera_motion');
    expect(setupCueFor(pipeline.latestQuality?.primaryIssue, 'frontal')).toBe('steady_camera');
    // resting it on a shelf: the gate opens as usual
    const steady = standing.map((f) => ({ ...f, t: f.t + leadEnd }));
    feed(pipeline, steady, () => true, (_f, r) => (opened ||= r.gateOpen));
    expect(opened).toBe(true);
  });

  it('keeps the gate closed while the leg landmarks jump about', () => {
    const pipeline = new LivePipeline({ type: 'squat', view: 'frontal' }, session.video);
    let seed = 5;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296 - 0.5) * 2;
    const jittery = session.frames
      .filter((f) => f.t < leadEnd)
      .map((f) => ({
        ...f,
        landmarks: f.landmarks!.map((l, j) => (j >= 25 && j <= 28 ? { ...l, x: l.x + (rand() * 60) / session.video.width, y: l.y + (rand() * 60) / session.video.height } : l)),
      }));
    let opened = false;
    feed(pipeline, jittery, () => true, (_f, r) => (opened ||= r.gateOpen));
    expect(opened).toBe(false);
    expect(pipeline.latestQuality?.checks.find((c) => c.id === 'stability')?.status).toBe('fail');
  });

  /** What the controller does while recording: gate first, then every frame through the failure tracker. */
  function recordLikeController(type: 'squat' | 'jump_landing', frames: PoseFrame[], video = session.video, leadMs = leadEnd) {
    const pipeline = new LivePipeline({ type, view: 'frontal' }, video);
    const recorder = new SessionRecorder({ clientSessionId: 't', type, protocolVersion: PROTOCOL_VERSION, view: 'frontal', startedAt: '2026-12-15T10:00:00.000Z', video, painReported: false });
    const tracker = new TrackingFailureTracker();
    const verdicts: FrameVerdict[] = [];
    let recording = false;
    let lostAt: number | null = null;
    feed(pipeline, frames, (f) => f.t < leadMs, (f, r) => {
      if (lostAt !== null) return;
      if (!recording && r.gateOpen && f.t >= leadMs - 300) {
        recording = true;
        recorder.beginSegment(f.t, video);
        return;
      }
      if (!recording) return;
      const v = tracker.update(r.tracking, f.t);
      verdicts.push(v);
      if (r.lost || v === 'lost') {
        lostAt = f.t;
        return;
      }
      recorder.push(f, r.smoothed, v === 'count');
    });
    return { recorder, verdicts, lostAt, recording };
  }

  it('a one-frame knee spike while recording is not counted and does not pause', () => {
    const clean = recordLikeController('squat', session.frames);
    expect(clean.recording).toBe(true);
    expect(clean.lostAt).toBeNull();
    const spikeAt = session.frames.findIndex((f) => f.t > leadEnd + 2500);
    const spiked = session.frames.map((f, i) =>
      i === spikeAt ? { ...f, landmarks: f.landmarks!.map((l, j) => (j === 25 ? { ...l, x: l.x + 0.12, y: l.y - 0.08 } : l)) } : f,
    );
    const r = recordLikeController('squat', spiked);
    expect(r.lostAt).toBeNull();
    expect(r.verdicts).toContain('skip');
    expect(r.recorder.completedReps).toBe(clean.recorder.completedReps);
    // the raw frame is still recorded for the offline analysis (it removes glitches itself)
    expect(r.recorder.frameCount).toBe(clean.recorder.frameCount);
  });

  it('a visibility collapse while recording is a tracking loss', () => {
    const collapseAt = session.frames.findIndex((f) => f.t > leadEnd + 2500);
    const collapsed = session.frames.map((f, i) =>
      i >= collapseAt && i < collapseAt + 3 ? { ...f, landmarks: f.landmarks!.map((l, j) => (j >= 23 ? { ...l, visibility: 0.1 } : l)) } : f,
    );
    const r = recordLikeController('squat', collapsed);
    expect(r.lostAt).not.toBeNull();
    expect(r.verdicts.at(-1)).toBe('lost');
  });

  it('fast, coherent landing movement counts normally (it is movement, not a failure)', () => {
    const jumps = synthesizeSession({ type: 'jump_landing', reps: 3, seed: 4, leadInSec: 3, leadOutSec: 1.5 });
    const r = recordLikeController('jump_landing', jumps.frames, jumps.video);
    expect(r.recording).toBe(true);
    expect(r.lostAt).toBeNull();
    expect(r.verdicts.filter((v) => v !== 'count')).toEqual([]);
    expect(r.recorder.completedReps).toBeGreaterThanOrEqual(2);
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

  it('a resumed run is recorded as a new continuous take, never stitched to the earlier run', () => {
    expect(restartsTakeOnResume('running')).toBe(true);
    expect(restartsTakeOnResume('squat')).toBe(false);
    const run = synthesizeSession({ type: 'running', reps: 20, seed: 9, leadInSec: 0.5 });
    const p = new LivePipeline({ type: 'running', view: 'sagittal' }, run.video);
    const recorder = new SessionRecorder({ ...recorderFor(run).init, type: 'running', view: 'sagittal' });
    recorder.beginSegment(run.frames[0]!.t, run.video);
    for (const f of run.frames.slice(0, 200)) recorder.push(f, p.push(f, false).smoothed);
    recorder.endSegment(true);
    expect(recorder.frameCount).toBeGreaterThan(0);
    // what the controller does before the next running segment
    recorder.restartTake();
    expect(recorder.completedReps).toBe(0);
    recorder.beginSegment(9_000_000, run.video);
    const f0 = { ...run.frames[0]!, t: 9_000_000 };
    recorder.push(f0, new LivePipeline({ type: 'running', view: 'sagittal' }, run.video).push(f0, false).smoothed);
    expect(recorder.finalSession('x').frames.map((f) => f.t)).toEqual([0]);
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
