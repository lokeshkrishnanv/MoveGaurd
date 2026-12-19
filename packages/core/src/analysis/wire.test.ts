import { describe, expect, it } from 'vitest';
import type { FeatureSet } from '../types';
import { synthesizeSession } from '../rig/index';
import { PoseSmoother } from '../pose/filters';
import { extractFeatures } from './features';
import { fromSubmission, toSubmission } from './submission';
import { REPLAY_MAX_FRAMES, buildReplay } from './replay';
import { compareToBaseline } from './baseline';
import { findComparison, findThreshold } from '../risk/thresholds';
import { createLiveRepCounter } from './live';

describe('toSubmission / fromSubmission', () => {
  it('round-trips a session through the 132-number wire format', () => {
    const session = synthesizeSession({ type: 'squat', reps: 2, seed: 201, dropoutRate: 0.05 });
    const sub = toSubmission(session, { decimals: 5 });
    expect(sub.frames.t).toHaveLength(session.frames.length);
    expect(sub.frames.landmarks.find((l) => l)!.length).toBe(132);
    expect(sub.video.fpsEstimate).toBeGreaterThan(25);
    const back = fromSubmission(JSON.parse(JSON.stringify(sub)));
    expect(back.frames).toHaveLength(session.frames.length);
    session.frames.forEach((f, i) => {
      expect(back.frames[i]!.landmarks === null).toBe(f.landmarks === null);
      if (f.landmarks) expect(back.frames[i]!.landmarks![25]!.x).toBeCloseTo(f.landmarks[25]!.x, 4);
    });
    expect(back.type).toBe('squat');
    expect(back.video).toEqual({ width: session.video.width, height: session.video.height, mirrored: false });
    // Rounding to 5 decimals keeps the analysis essentially unchanged.
    const a = extractFeatures(session).metrics.find((m) => m.id === 'squat_depth')!.value!;
    const b = extractFeatures(back).metrics.find((m) => m.id === 'squat_depth')!.value!;
    expect(Math.abs(a - b)).toBeLessThan(1e-3);
  });

  it('turns non-finite landmarks into unusable zeros and malformed frames into null', () => {
    const session = synthesizeSession({ type: 'squat', reps: 1, seed: 202 });
    session.frames[0]!.landmarks![5] = { x: Number.NaN, y: 0.5, z: 0, visibility: 1 };
    const sub = toSubmission(session);
    expect(sub.frames.landmarks[0]!.slice(20, 24)).toEqual([0, 0, 0, 0]);
    expect(JSON.stringify(sub)).not.toContain('null,null');
    sub.frames.landmarks[1] = [1, 2, 3];
    expect(fromSubmission(sub).frames[1]!.landmarks).toBeNull();
  });
});

describe('buildReplay', () => {
  it('caps frames and fps and derives key frames from rep events', () => {
    const session = synthesizeSession({ type: 'jump_landing', reps: 3, seed: 203 });
    const features = extractFeatures(session);
    const replay = buildReplay(session, features);
    expect(replay.fps).toBeLessThanOrEqual(30);
    expect(replay.t.length).toBeLessThanOrEqual(REPLAY_MAX_FRAMES);
    expect(replay.landmarks[0]).toHaveLength(132);
    const kinds = new Set(replay.keyFrames.map((k) => k.kind));
    expect(kinds.has('initial_contact')).toBe(true);
    expect(kinds.has('peak_knee_in')).toBe(true);
    expect(replay.keyFrames.every((k, i, a) => i === 0 || a[i - 1]!.t <= k.t)).toBe(true);
  });

  it('downsamples long sessions to at most 900 frames', () => {
    const session = synthesizeSession({ type: 'squat', reps: 26, seed: 204 });
    const replay = buildReplay(session, extractFeatures(session));
    expect(replay.t.length).toBeLessThanOrEqual(REPLAY_MAX_FRAMES);
    expect(replay.t.length).toBeGreaterThan(800);
    expect(replay.keyFrames.length).toBeLessThanOrEqual(24);
  });
});

describe('compareToBaseline', () => {
  const fs = (values: Record<string, number | null>, type: FeatureSet['assessmentType'] = 'squat'): FeatureSet =>
    ({
      analysisVersion: 'analysis-v1',
      assessmentType: type,
      view: 'frontal',
      metrics: [
        { id: 'knee_in_angle_peak', side: 'left', value: values.kneeL ?? null, unit: 'deg' },
        { id: 'squat_depth', value: values.depth ?? null, unit: 'll' },
        { id: 'knee_flexion_peak', side: 'left', value: 90, unit: 'deg' },
      ],
      reps: [],
      tracking: {} as FeatureSet['tracking'],
      scale: null,
    }) as FeatureSet;

  it('applies polarity and the minimal detectable change', () => {
    const cmp = compareToBaseline(fs({ kneeL: 8, depth: 0.2 }), 30, { assessmentId: 'b1', date: '2026-12-01', features: fs({ kneeL: 14, depth: 0.21 }), score: 45 });
    expect(cmp.items.find((i) => i.metricId === 'knee_in_angle_peak')).toMatchObject({ side: 'left', delta: -6, direction: 'improved' });
    expect(cmp.items.find((i) => i.metricId === 'squat_depth')!.direction).toBe('stable');
    // movement range is compared (comparison-only entry), never scored
    expect(cmp.items.find((i) => i.metricId === 'knee_flexion_peak')).toMatchObject({ side: 'left', delta: 0, direction: 'stable' });
    expect(cmp.scoreDelta).toBe(-15);
    const worse = compareToBaseline(fs({ kneeL: 14, depth: 0.1 }), undefined, { assessmentId: 'b1', date: 'x', features: fs({ kneeL: 8, depth: 0.2 }) });
    expect(worse.items.map((i) => [i.metricId, i.direction])).toEqual([
      ['knee_in_angle_peak', 'worsened'],
      ['squat_depth', 'worsened'],
      ['knee_flexion_peak', 'stable'],
    ]);
    expect(worse.scoreDelta).toBeUndefined();
  });

  it('compares movement range with comparison-only entries, by their polarity and mdc', () => {
    const flex = (v: number, type: FeatureSet['assessmentType'] = 'squat'): FeatureSet =>
      ({ ...fs({}, type), metrics: [{ id: 'knee_flexion_peak', side: 'left', value: v, unit: 'deg' }] }) as FeatureSet;
    const less = compareToBaseline(flex(80), undefined, { assessmentId: 'b', date: 'x', features: flex(95) });
    expect(less.items[0]).toMatchObject({ metricId: 'knee_flexion_peak', direction: 'worsened', delta: -15 });
    const within = compareToBaseline(flex(92), undefined, { assessmentId: 'b', date: 'x', features: flex(95) });
    expect(within.items[0]!.direction).toBe('stable'); // |−3| < mdc 5
    // single-leg squat depth and running knee flexion at strike are compared too
    expect(findComparison('squat_depth', 'single_leg_squat')).toMatchObject({ polarity: 'lower_is_worse', mdc: 0.03 });
    expect(findComparison('knee_flexion_at_strike', 'running')).toMatchObject({ polarity: 'lower_is_worse', mdc: 5 });
    // comparison-only entries never become scoring thresholds
    expect(findThreshold('knee_flexion_peak', 'squat')).toBeUndefined();
  });

  it('compares nothing across assessment types', () => {
    expect(compareToBaseline(fs({ kneeL: 8 }), 1, { assessmentId: 'b', date: 'x', features: fs({ kneeL: 8 }, 'jump_landing'), score: 1 }).items).toEqual([]);
  });
});

describe('createLiveRepCounter (display only)', () => {
  const feed = (type: 'squat' | 'jump_landing' | 'running' | 'single_leg_squat', reps: number, seed: number) => {
    const session = synthesizeSession({ type, reps, seed });
    const smoother = new PoseSmoother();
    const counter = createLiveRepCounter(type, session.video);
    const events = session.frames.flatMap((f) => counter.push(smoother.push(f)));
    return { counter, events };
  };

  it('counts squat reps from hip height and reports live knee-in', () => {
    const { counter, events } = feed('squat', 8, 205);
    expect(counter.completedReps).toHaveLength(8);
    const done = events.filter((e) => e.kind === 'rep_completed');
    expect(done).toHaveLength(8);
    expect(done[0]!.live?.kneeInPeakDeg?.left).not.toBeNull();
    counter.reset();
    expect(counter.completedReps).toHaveLength(0);
  });

  it('detects jump flights, landings and completed landings', () => {
    const { events } = feed('jump_landing', 3, 206);
    expect(events.filter((e) => e.kind === 'flight')).toHaveLength(3);
    expect(events.filter((e) => e.kind === 'landing')).toHaveLength(3);
    expect(events.filter((e) => e.kind === 'rep_completed')).toHaveLength(3);
  });

  it('detects running strikes per side', () => {
    const { events } = feed('running', 12, 207);
    const strikes = events.filter((e) => e.kind === 'strike');
    expect(Math.abs(strikes.filter((e) => e.side === 'left').length - 12)).toBeLessThanOrEqual(1);
    expect(Math.abs(strikes.filter((e) => e.side === 'right').length - 12)).toBeLessThanOrEqual(1);
  });

  it('counts single-leg squats with stance sides', () => {
    const { counter } = feed('single_leg_squat', 4, 208);
    expect(counter.completedReps.map((r) => r.side)).toEqual(['left', 'right', 'left', 'right']);
  });
});
