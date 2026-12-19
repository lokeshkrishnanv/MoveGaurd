/**
 * Live form cues (trunk_steady, hips_level, quicker_steps) on synthetic rig sessions, run through the same steps as
 * the capture controller while recording: live pipeline → tracking failure verdict → form signals (trusted frames
 * only) → recorder and live rep counter → RepCueSelector. Every trigger also has cases where it must stay quiet.
 */
import { describe, expect, it } from 'vitest';
import {
  getProtocol,
  synthesizeSession,
  synthesizeSessionWithTruth,
  thresholdsForType,
  type CueId,
  type Landmark,
  type LiveTrackingState,
  type PoseFrame,
  type RecordedSession,
} from '@moveguard/core';
import {
  CADENCE_WINDOW_STRIDES,
  CadenceWatch,
  FORM_CUE_MIN_GAP_MS,
  PELVIC_DROP_CUE_DEG,
  QUICKER_STEPS_BELOW_SPM,
  QUICKER_STEPS_MIN_GAP_MS,
  RepCueSelector,
  sustainedAbove,
  TRUNK_LEAN_CUE_DEG,
} from './cues';
import { FormHistory, formFrameValid, formSample, hipTiltDeg, REFERENCE_MIN_FRAMES, trunkLeanDeg, type FormSample } from './formSignals';
import { LivePipeline } from './pipeline';
import { SessionRecorder } from './recorder';
import { TrackingFailureTracker, type FrameVerdict } from './trackingFailure';

interface Spoken {
  t: number;
  cue: CueId;
}

interface CoachRun {
  /** cue chosen at each completed rep (null: quiet) */
  reps: (CueId | null)[];
  spoken: Spoken[];
  strikes: number;
  verdicts: FrameVerdict[];
  trustedFrames: number;
}

/** What the controller does with every recorded frame (the recording starts on the first frame). */
function coach(
  session: RecordedSession,
  opts: { allowed?: readonly CueId[]; trust?: (t: number, trusted: boolean, smoothed: Landmark[] | null) => boolean } = {},
): CoachRun {
  const type = session.type;
  const view = getProtocol(type).cameraSetup.view;
  const pipeline = new LivePipeline({ type, view }, session.video);
  const tracker = new TrackingFailureTracker();
  const recorder = new SessionRecorder({
    clientSessionId: 'cues',
    type,
    protocolVersion: 'p1',
    view,
    startedAt: session.startedAt,
    video: session.video,
    painReported: false,
  });
  const selector = new RepCueSelector(type, opts.allowed ?? getProtocol(type).liveCues, view);
  selector.newSegment();
  recorder.beginSegment(session.frames[0]!.t, session.video);
  const run: CoachRun = { reps: [], spoken: [], strikes: 0, verdicts: [], trustedFrames: 0 };
  for (const f of session.frames) {
    const r = pipeline.push(f, false);
    const verdict = tracker.update(r.tracking, f.t);
    run.verdicts.push(verdict);
    if (r.lost || verdict === 'lost') throw new Error(`tracking lost at ${f.t} ms`);
    const t = recorder.toSessionT(f.t);
    let trusted = formFrameValid(verdict, r.tracking, r.smoothed.held);
    if (opts.trust) trusted = opts.trust(t, trusted, r.smoothed.landmarks);
    if (trusted) run.trustedFrames++;
    selector.observe(t, r.smoothed.landmarks, session.video, trusted);
    for (const ev of recorder.push(f, r.smoothed, verdict === 'count').events) {
      if (ev.kind !== 'rep_completed' && ev.kind !== 'strike') continue;
      const cue = selector.next(ev);
      if (ev.kind === 'rep_completed') run.reps.push(cue);
      else run.strikes++;
      if (cue) run.spoken.push({ t: ev.t, cue });
    }
  }
  return run;
}

const times = (run: CoachRun, cue: CueId) => run.spoken.filter((s) => s.cue === cue).map((s) => s.t);
const gaps = (ts: number[]) => ts.slice(1).map((t, i) => t - ts[i]!);

describe('live form cue thresholds', () => {
  it('sit inside the development heuristic concern range of the matching metric', () => {
    const range = (type: Parameters<typeof thresholdsForType>[0], metricId: string) => {
      const t = thresholdsForType(type).find((x) => x.metricId === metricId);
      expect(t, `${type} ${metricId}`).toBeDefined();
      return t!;
    };
    for (const type of ['squat', 'single_leg_squat'] as const) {
      const r = range(type, 'trunk_lateral_lean_peak');
      expect(TRUNK_LEAN_CUE_DEG[type]).toBeGreaterThan(r.concernStart);
      expect(TRUNK_LEAN_CUE_DEG[type]).toBeLessThan(r.concernFull);
    }
    const drop = range('single_leg_squat', 'pelvic_drop_peak');
    expect(PELVIC_DROP_CUE_DEG).toBeGreaterThan(drop.concernStart);
    expect(PELVIC_DROP_CUE_DEG).toBeLessThan(drop.concernFull);
    const cadence = range('running', 'cadence'); // lower is worse: full concern < limit < concern start
    expect(QUICKER_STEPS_BELOW_SPM).toBeLessThan(cadence.concernStart);
    expect(QUICKER_STEPS_BELOW_SPM).toBeGreaterThan(cadence.concernFull);
  });
});

describe('trunk_steady (squat and single-leg squat)', () => {
  it('asks for a steady trunk when the trunk leans sideways during the descent and bottom, either way', () => {
    for (const trunkLateral of [14, -14]) {
      const run = coach(synthesizeSession({ type: 'squat', reps: 8, seed: 21, params: { trunkLateral } }));
      expect(run.reps.length).toBeGreaterThanOrEqual(7);
      expect(run.reps[0]).toBe('trunk_steady');
      // never the same reminder twice in a row: at least FORM_CUE_MIN_GAP_MS apart, the reps between stay quiet
      const said = times(run, 'trunk_steady');
      expect(said.length).toBeGreaterThanOrEqual(2);
      for (const g of gaps(said)) expect(g).toBeGreaterThanOrEqual(FORM_CUE_MIN_GAP_MS);
      // a leaning rep is never praised
      expect(run.reps.every((c) => c === null || c === 'trunk_steady')).toBe(true);
    }
  });

  it('stays quiet for a small lean, and for a tilted camera with an upright trunk', () => {
    const small = coach(synthesizeSession({ type: 'squat', reps: 8, seed: 24, params: { trunkLateral: 4 } }));
    expect(small.reps.length).toBeGreaterThanOrEqual(7);
    expect(times(small, 'trunk_steady')).toEqual([]);
    // a camera rolled by 12°: the upright trunk reads about 13° from the image vertical, past the limit on its own,
    // but the standing reference removes it
    const rolled = synthesizeSession({ type: 'squat', reps: 8, seed: 25, camera: { rollDeg: 12 } });
    expect(Math.abs(trunkLeanDeg(rolled.frames[10]!.landmarks, rolled.video)!)).toBeGreaterThan(TRUNK_LEAN_CUE_DEG.squat!);
    const run = coach(rolled);
    expect(run.reps.length).toBeGreaterThanOrEqual(7);
    expect(times(run, 'trunk_steady')).toEqual([]);
  });

  it('only uses frames tracking trusts: a lean seen only on untrusted frames never triggers it', () => {
    const session = synthesizeSession({ type: 'squat', reps: 6, seed: 26, params: { trunkLateral: 14 } });
    // as if tracking had flagged exactly the frames where the trunk leans more than 4°
    const untrustLean = (_t: number, trusted: boolean, lms: Landmark[] | null) =>
      trusted && Math.abs(trunkLeanDeg(lms, session.video) ?? 99) < 4;
    const run = coach(session, { trust: untrustLean });
    expect(run.trustedFrames).toBeGreaterThan(session.frames.length / 3);
    expect(run.reps.length).toBeGreaterThanOrEqual(5);
    expect(times(run, 'trunk_steady')).toEqual([]);
    // the same frames, trusted: the lean is seen
    expect(times(coach(session), 'trunk_steady').length).toBeGreaterThan(0);
  });

  it('ignores shoulder glitches (a landmark jumping for a few frames) at the bottom of every rep', () => {
    const session = synthesizeSession({ type: 'squat', reps: 6, seed: 27 });
    const clean = coach(session);
    // The left shoulder jumps sideways by a quarter of the image for three frames around each deepest point.
    const bottoms = new Set<number>();
    for (const t of [1.2, 3.6, 6.0, 8.4, 10.8, 13.2].map((s) => 1500 + s * 1000)) {
      const i = session.frames.findIndex((f) => f.t >= t);
      for (const k of [i, i + 1, i + 2]) bottoms.add(k);
    }
    const glitchy: RecordedSession = {
      ...session,
      frames: session.frames.map((f, i): PoseFrame => (bottoms.has(i) ? { ...f, landmarks: f.landmarks!.map((l, j) => (j === 11 ? { ...l, x: l.x + 0.25 } : l)) } : f)),
    };
    const run = coach(glitchy);
    expect(run.verdicts.filter((v) => v === 'skip').length).toBeGreaterThanOrEqual(6); // tracking flagged the jumps
    expect(run.reps.length).toBe(clean.reps.length);
    expect(times(run, 'trunk_steady')).toEqual([]);
  });

  it('single-leg squat: only when the protocol offers trunk_steady', () => {
    const session = synthesizeSession({ type: 'single_leg_squat', reps: 6, seed: 29, params: { trunkLateral: 16 } });
    const protocol = getProtocol('single_leg_squat').liveCues.filter((c) => c !== 'trunk_steady');
    expect(times(coach(session, { allowed: protocol }), 'trunk_steady')).toEqual([]);
    // when the protocol allows it, the same lean asks for a steady trunk, and a small lean does not
    const allowed = [...protocol, 'trunk_steady'];
    const run = coach(session, { allowed });
    expect(run.reps[0]).toBe('trunk_steady');
    for (const g of gaps(times(run, 'trunk_steady'))) expect(g).toBeGreaterThanOrEqual(FORM_CUE_MIN_GAP_MS);
    const small = coach(synthesizeSession({ type: 'single_leg_squat', reps: 6, seed: 29, params: { trunkLateral: 6 } }), { allowed });
    expect(small.reps.length).toBeGreaterThanOrEqual(5);
    expect(times(small, 'trunk_steady')).toEqual([]);
  });
});

describe('hips_level (single-leg squat)', () => {
  it('asks for level hips when the lifted-leg side of the pelvis drops, on either stance leg', () => {
    const run = coach(synthesizeSession({ type: 'single_leg_squat', reps: 6, seed: 31, params: { pelvicDrop: 14 } }));
    expect(run.reps.length).toBeGreaterThanOrEqual(5);
    expect(run.reps[0]).toBe('hips_level'); // left stance
    const said = times(run, 'hips_level');
    expect(said.length).toBeGreaterThanOrEqual(2); // ...and again later on a right-stance rep
    for (const g of gaps(said)) expect(g).toBeGreaterThanOrEqual(FORM_CUE_MIN_GAP_MS);
    expect(run.reps.every((c) => c === null || c === 'hips_level')).toBe(true);
  });

  it('stays quiet for a small, normal pelvic drop', () => {
    for (const pelvicDrop of [3, 7]) {
      const run = coach(synthesizeSession({ type: 'single_leg_squat', reps: 6, seed: 32, params: { pelvicDrop } }));
      expect(run.reps.length).toBeGreaterThanOrEqual(5);
      expect(times(run, 'hips_level')).toEqual([]);
    }
  });

  it('is never offered for the squat, whose protocol does not allow it', () => {
    const run = coach(synthesizeSession({ type: 'squat', reps: 6, seed: 33, params: { trunkLateral: 14 } }));
    expect(times(run, 'hips_level')).toEqual([]);
  });
});

describe('one correction per rep, most important first', () => {
  it('says knee alignment before trunk lean, one per rep, and repeats neither within the gap', () => {
    const run = coach(synthesizeSession({ type: 'squat', reps: 8, seed: 34, params: { trunkLateral: 14, kneeValgusL: 16, kneeValgusR: 16 } }));
    expect(run.reps.slice(0, 2)).toEqual(['knees_aligned', 'trunk_steady']);
    expect(run.spoken.length).toBeLessThanOrEqual(run.reps.length);
    for (const cue of ['knees_aligned', 'trunk_steady'] as const) {
      for (const g of gaps(times(run, cue))) expect(g).toBeGreaterThanOrEqual(FORM_CUE_MIN_GAP_MS);
    }
    expect(run.reps.some((c) => c === 'good_rep' || c === 'more_consistent')).toBe(false);
  });
});

describe('quicker_steps (running, side view)', () => {
  it('asks for quicker steps when the cadence of the detected strikes stays clearly low, at most every 20 s', () => {
    const run = coach(synthesizeSession({ type: 'running', reps: 40, seed: 35, params: { cadence: 140 } }));
    expect(run.strikes).toBeGreaterThan(60);
    const said = times(run, 'quicker_steps');
    expect(said.length).toBe(2); // about 34 s of running
    for (const g of gaps(said)) expect(g).toBeGreaterThanOrEqual(QUICKER_STEPS_MIN_GAP_MS);
    // only after a full window of strides
    expect(said[0]!).toBeGreaterThan(CADENCE_WINDOW_STRIDES * (120_000 / 140) * 0.45);
    expect(run.spoken.every((s) => s.cue === 'quicker_steps')).toBe(true);
  });

  it('stays quiet at a normal cadence, and just above the limit', () => {
    for (const cadence of [172, 160]) {
      const run = coach(synthesizeSession({ type: 'running', reps: 40, seed: 36, params: { cadence }, noise: 0.004, jitterMs: 6 }));
      expect(run.strikes).toBeGreaterThan(60);
      expect(run.spoken).toEqual([]);
    }
  });

  it('cannot be faked by missed strikes, and still works from one foot alone', () => {
    const strikesOf = (cadence: number) => synthesizeSessionWithTruth({ type: 'running', reps: 30, seed: 37, params: { cadence } }).truth.strikes!;
    /** How many strikes left the window "clearly low". */
    const lowAt = (left: number[], right: number[]) => {
      const watch = new CadenceWatch();
      const all = [...left.map((t) => ({ t, side: 'left' as const })), ...right.map((t) => ({ t, side: 'right' as const }))].sort((a, b) => a.t - b.t);
      let low = 0;
      for (const s of all) {
        watch.push(s.t, s.side);
        if (watch.clearlyLow()) low++;
      }
      return low;
    };
    const normal = strikesOf(172);
    // every third right strike missed, or the far foot never detected: never "low"
    expect(lowAt(normal.left, normal.right.filter((_, i) => i % 3 !== 1))).toBe(0);
    expect(lowAt(normal.left, [])).toBe(0);
    const slow = strikesOf(140);
    expect(lowAt(slow.left, [])).toBeGreaterThan(0);
    const watch = new CadenceWatch();
    for (const t of slow.left.slice(0, CADENCE_WINDOW_STRIDES + 1)) watch.push(t, 'left');
    expect(watch.cadenceSpm()).toBeCloseTo(140, -1);
  });

  it('is only offered for running in the side view', () => {
    const strike = (t: number, side: 'left' | 'right') => ({ kind: 'strike' as const, t, side });
    const front = new RepCueSelector('running', getProtocol('running').liveCues, 'frontal');
    const said: (CueId | null)[] = [];
    for (let k = 0; k < 30; k++) said.push(front.next(strike(k * 430, k % 2 ? 'right' : 'left')));
    expect(said.filter(Boolean)).toEqual([]);
  });
});

describe('form signals', () => {
  const tracking = (patch: Partial<LiveTrackingState> = {}) =>
    ({ failure: null, requiredUsable: true, status: 'tracking', ...patch }) as Pick<LiveTrackingState, 'failure' | 'requiredUsable' | 'status'>;

  it('trusts a frame only when tracking does and no shoulder or hip landmark is held', () => {
    expect(formFrameValid('count', tracking(), [])).toBe(true);
    expect(formFrameValid('count', tracking(), [27, 31])).toBe(true); // a held ankle does not affect the trunk
    expect(formFrameValid('skip', tracking(), [])).toBe(false); // glitch
    expect(formFrameValid('count', tracking({ failure: 'glitch' }), [])).toBe(false);
    expect(formFrameValid('count', tracking({ failure: 'visibility_collapse' }), [])).toBe(false);
    expect(formFrameValid('count', tracking({ requiredUsable: false }), [])).toBe(false);
    expect(formFrameValid('count', tracking({ status: 'no_person' }), [])).toBe(false);
    expect(formFrameValid('count', tracking(), [12])).toBe(false);
    expect(formFrameValid('count', tracking(), [23])).toBe(false);
  });

  it('measures lean and hip tilt in pixel space with documented signs', () => {
    const lms = (sx: number, ly: number, ry: number, vis = 0.9): Landmark[] =>
      Array.from({ length: 33 }, (_, j) => {
        if (j === 11) return { x: 0.55 + sx, y: 0.3, z: 0, visibility: vis };
        if (j === 12) return { x: 0.45 + sx, y: 0.3, z: 0, visibility: vis };
        if (j === 23) return { x: 0.55, y: ly, z: 0, visibility: vis }; // the person's left hip (image right)
        if (j === 24) return { x: 0.45, y: ry, z: 0, visibility: vis };
        return { x: 0.5, y: 0.8, z: 0, visibility: vis };
      });
    const video = { width: 1000, height: 1000 };
    expect(trunkLeanDeg(lms(0, 0.6, 0.6), video)).toBeCloseTo(0, 6);
    expect(trunkLeanDeg(lms(0.1, 0.6, 0.6), video)).toBeGreaterThan(15); // shoulders to the image right
    expect(trunkLeanDeg(lms(-0.1, 0.6, 0.6), video)).toBeLessThan(-15);
    expect(hipTiltDeg(lms(0, 0.7, 0.6), video)).toBeCloseTo(45, 6); // left hip lower
    expect(hipTiltDeg(lms(0, 0.6, 0.7), video)).toBeCloseTo(-45, 6);
    expect(trunkLeanDeg(lms(0, 0.6, 0.6, 0.3), video)).toBeNull(); // not usable
    expect(formSample(0, lms(0, 0.6, 0.6, 0.3), video, true).valid).toBe(false);
  });

  it('needs a standing reference from before the first rep; without one, posture cues stay off', () => {
    const sample = (t: number, valid = true): FormSample => ({ t, valid, leanDeg: 1, hipTiltDeg: -1 });
    const h = new FormHistory();
    for (let i = 0; i < REFERENCE_MIN_FRAMES - 1; i++) h.push(sample(i * 33));
    h.push(sample(500, false));
    expect(h.reference(400)).toBeNull(); // too few trusted standing frames before the rep started
    const h2 = new FormHistory();
    for (let i = 0; i < 12; i++) h2.push(sample(i * 33));
    expect(h2.reference(1000)).toEqual({ leanDeg: 1, hipTiltDeg: -1 });
  });

  it('counts a deviation only when it lasts over consecutive trusted frames', () => {
    const run = (values: (number | null)[], stepMs = 34) =>
      sustainedAbove(
        values.map((v, i) => ({ t: i * stepMs, valid: v !== null, leanDeg: v, hipTiltDeg: 0 })),
        (s) => s.leanDeg!,
        9,
      );
    expect(run([12, 12, 12, 12, 12, 12, 12])).toBe(true); // 7 frames over 204 ms
    expect(run([12, 12, 12, 12, 12, 12])).toBe(false); // 170 ms: too short
    expect(run([12, 12, 12, null, 12, 12, 12, 12])).toBe(false); // broken by an untrusted frame
    expect(run([12, 12, 12, 8, 12, 12, 12, 12])).toBe(false); // broken by a frame under the limit
    expect(run([12, 12, 12, 12, 12], 100)).toBe(true); // a slow device: 5 frames over 400 ms
    expect(run([12, 12, 12, 12, 12, 12], 250)).toBe(false); // frames too far apart are not consecutive
  });
});
