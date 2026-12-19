import { describe, expect, it } from 'vitest';
import type { FeatureSet, MetricId, MetricValue, RecordedSession, Side, TrackingSummary } from '../types';
import { synthesizeSessionWithTruth } from '../rig/index';
import type { SyntheticSessionSpec } from '../rig/types';
import { scoreHeuristic } from '../risk/heuristic';
import { findThreshold } from '../risk/thresholds';
import { compareToBaseline } from './baseline';
import { extractFeatures, summarizeTracking } from './features';
import { strideSeries } from './metrics';
import { GRID_DT_MS } from './constants';

const metric = (f: FeatureSet, id: MetricId, side?: Side) => f.metrics.find((m) => m.id === id && m.side === side);
const value = (f: FeatureSet, id: MetricId, side?: Side) => metric(f, id, side)?.value ?? null;
const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2]! : (s[s.length / 2 - 1]! + s[s.length / 2]!) / 2;
};
const run = (spec: SyntheticSessionSpec) => {
  const { session, truth } = synthesizeSessionWithTruth(spec);
  return { session, truth, f: extractFeatures(session) };
};

describe('extractFeatures on synthetic truth', () => {
  it('counts squat reps exactly on clean data and measures knee flexion within ±4°', () => {
    const { truth, f } = run({ type: 'squat', reps: 8, seed: 101 });
    expect(f.failure).toBeUndefined();
    expect(f.tracking.detectedView).toBe('frontal');
    expect(f.reps.filter((r) => r.valid)).toHaveLength(8);
    for (const side of ['left', 'right'] as const) {
      const per = metric(f, 'knee_flexion_peak', side)!.perRep!;
      expect(metric(f, 'knee_flexion_peak', side)!.method).toBe('3d');
      truth.reps.forEach((r, i) => expect(Math.abs(per[i]! - r.kneeFlexionPeakDeg[side])).toBeLessThanOrEqual(4));
    }
  });

  it('measures requested squat knee-in within ±3° (low landmark noise)', () => {
    const { truth, f } = run({ type: 'squat', reps: 8, seed: 102, noise: 0.001, params: { kneeValgusL: 10 } });
    const measuredL = value(f, 'knee_in_angle_peak', 'left')!;
    expect(Math.abs(measuredL - 10)).toBeLessThanOrEqual(3);
    expect(Math.abs(measuredL - median(truth.reps.map((r) => r.kneeInPeakDeg!.left)))).toBeLessThanOrEqual(3);
    expect(Math.abs(value(f, 'knee_in_angle_peak', 'right')! - median(truth.reps.map((r) => r.kneeInPeakDeg!.right)))).toBeLessThanOrEqual(3);
  });

  it('measures requested landing knee-in within ±3° and finds initial contact within ±1 sample', () => {
    const { truth, f } = run({ type: 'jump_landing', reps: 3, seed: 103, noise: 0.001, params: { kneeValgusR: 12 } });
    expect(Math.abs(value(f, 'knee_in_angle_peak', 'right')! - 12)).toBeLessThanOrEqual(3);
    const valid = f.reps.filter((r) => r.valid);
    expect(valid).toHaveLength(3);
    valid.forEach((r, i) => {
      for (const side of ['left', 'right'] as const) {
        const measured = side === 'left' ? r.events.initialContactLeftT! : r.events.initialContactRightT!;
        // First grid sample at or after the continuous truth time (grid starts at t = 0 for synthetic sessions).
        const truthIdx = Math.ceil(truth.reps[i]!.initialContactT![side] / GRID_DT_MS - 1e-9);
        expect(Math.abs(Math.round(measured / GRID_DT_MS) - truthIdx)).toBeLessThanOrEqual(1);
      }
    });
  });

  it('orders soft and stiff landings by knee flexion excursion', () => {
    const soft = run({ type: 'jump_landing', reps: 3, seed: 104, params: { landingFlexion: 70 } }).f;
    const stiff = run({ type: 'jump_landing', reps: 3, seed: 105, params: { landingFlexion: 30 } }).f;
    for (const side of ['left', 'right'] as const) {
      expect(value(soft, 'knee_flexion_excursion', side)! - value(stiff, 'knee_flexion_excursion', side)!).toBeGreaterThan(15);
    }
    expect(scoreHeuristic(stiff).tags.some((t) => t.id === 'stiff_landing')).toBe(true);
    expect(value(soft, 'time_to_stabilize')).not.toBeNull();
  });

  it('reports positive form drift for the fatigue-drift scenario', () => {
    const drift = run({ type: 'squat', reps: 8, seed: 106, params: { fatigueDrift: 1 } }).f;
    const clean = run({ type: 'squat', reps: 8, seed: 107 }).f;
    expect(value(drift, 'form_drift_knee_in')!).toBeGreaterThan(2);
    expect(value(drift, 'form_drift_knee_in')!).toBeGreaterThan(value(clean, 'form_drift_knee_in')! + 2);
    expect(value(drift, 'form_drift_depth')!).toBeGreaterThan(0.03);
    expect(value(drift, 'movement_consistency')!).toBeLessThan(value(clean, 'movement_consistency')!);
  });

  it('computes jump-landing drift from the protocol’s three landings (last landing minus the first)', () => {
    const { f } = run({ type: 'jump_landing', reps: 3, seed: 103, noise: 0.001, params: { kneeValgusR: 12 } });
    const L = metric(f, 'knee_in_angle_peak', 'left')!.perRep!;
    const R = metric(f, 'knee_in_angle_peak', 'right')!.perRep!;
    expect(L).toHaveLength(3);
    const perLanding = L.map((l, i) => Math.max(l!, R[i]!));
    expect(value(f, 'form_drift_knee_in')!).toBeCloseTo(perLanding[2]! - perLanding[0]!, 9);
    const lean = metric(f, 'trunk_lateral_lean_peak')!.perRep!;
    expect(value(f, 'form_drift_trunk')!).toBeCloseTo(lean[2]! - lean[0]!, 9);
    // Two landings are too few: nothing is invented.
    const two = run({ type: 'jump_landing', reps: 2, seed: 104 }).f;
    expect(metric(two, 'form_drift_knee_in')).toMatchObject({ value: null, reason: 'insufficient_reps' });
    expect(metric(two, 'form_drift_trunk')).toMatchObject({ value: null, reason: 'insufficient_reps' });
  });

  it('reports positive jump-landing knee-in drift when the landings drift', () => {
    // Six landings give two per third, so the synthetic drift stands out from landing-to-landing variation.
    const drift = run({ type: 'jump_landing', reps: 6, seed: 14, noise: 0.001, params: { fatigueDrift: 1, kneeValgusR: 6 } }).f;
    const clean = run({ type: 'jump_landing', reps: 6, seed: 14, noise: 0.001, params: { kneeValgusR: 6 } }).f;
    expect(value(drift, 'form_drift_knee_in')!).toBeGreaterThan(1);
    expect(value(drift, 'form_drift_knee_in')!).toBeGreaterThan(value(clean, 'form_drift_knee_in')! + 1);
  });

  it('reports single-leg consistency and drift for each leg from that leg’s reps only', () => {
    const spec = (fatigueDrift: number): SyntheticSessionSpec => ({ type: 'single_leg_squat', reps: 10, seed: 14, noise: 0.001, params: { fatigueDrift } });
    const drift = run(spec(1)).f;
    const clean = run(spec(0)).f;
    for (const side of ['left', 'right'] as const) {
      expect(metric(drift, 'form_drift_knee_in', side)!.side).toBe(side);
      expect(value(drift, 'form_drift_knee_in', side)!).toBeGreaterThan(2);
      expect(Math.abs(value(clean, 'form_drift_knee_in', side)!)).toBeLessThan(1.5);
      expect(value(drift, 'form_drift_depth', side)!).toBeGreaterThan(0.025);
      expect(Math.abs(value(clean, 'form_drift_depth', side)!)).toBeLessThan(0.015);
      expect(value(drift, 'form_drift_trunk', side)).not.toBeNull();
      expect(value(drift, 'movement_consistency', side)!).toBeLessThan(value(clean, 'movement_consistency', side)! - 5);
    }
    expect(metric(drift, 'movement_consistency')).toBeUndefined(); // per leg only, no combined value
  });

  it('uses the first two and last two reps of a five-rep leg and needs enough reps on each leg', () => {
    const { f } = run({ type: 'single_leg_squat', reps: 5, seed: 108, noise: 0.001, params: { stanceSide: 'left', fatigueDrift: 1 } });
    const mean2 = (a: number, b: number) => (a + b) / 2;
    const depth = metric(f, 'squat_depth')!.perRep! as number[]; // every rep is on the left leg
    expect(depth).toHaveLength(5);
    expect(value(f, 'form_drift_depth', 'left')!).toBeCloseTo(mean2(depth[0]!, depth[1]!) - mean2(depth[3]!, depth[4]!), 9);
    const knee = metric(f, 'knee_in_angle_peak', 'left')!.perRep! as number[];
    expect(value(f, 'form_drift_knee_in', 'left')!).toBeCloseTo(mean2(knee[3]!, knee[4]!) - mean2(knee[0]!, knee[1]!), 9);
    expect(value(f, 'movement_consistency', 'left')).not.toBeNull();
    for (const id of ['movement_consistency', 'form_drift_knee_in', 'form_drift_depth', 'form_drift_trunk'] as const) {
      expect(metric(f, id, 'right')).toMatchObject({ value: null, reason: 'insufficient_reps' });
    }
    // Three reps on a leg: consistency (≥ 3) but no drift (≥ 4).
    const three = run({ type: 'single_leg_squat', reps: 3, seed: 109, params: { stanceSide: 'right' } }).f;
    expect(value(three, 'movement_consistency', 'right')).not.toBeNull();
    expect(metric(three, 'form_drift_depth', 'right')).toMatchObject({ value: null, reason: 'insufficient_reps' });
  });

  it('nulls single-leg knee-in and trunk drift on a view mismatch but keeps depth drift', () => {
    const { f } = run({ type: 'single_leg_squat', reps: 8, seed: 115, camera: { view: 'sagittal' }, params: { stanceSide: 'left' } });
    expect(f.tracking.detectedView).toBe('sagittal');
    expect(metric(f, 'form_drift_knee_in', 'left')).toMatchObject({ value: null, reason: 'not_applicable_for_view' });
    expect(metric(f, 'form_drift_trunk', 'left')).toMatchObject({ value: null, reason: 'not_applicable_for_view' });
    expect(value(f, 'form_drift_depth', 'left')).not.toBeNull();
  });

  it('measures running stride consistency, lower for a noisier recording', () => {
    const clean = run({ type: 'running', reps: 16, seed: 110 }).f;
    const noisy = run({ type: 'running', reps: 16, seed: 110, noise: 0.006 }).f;
    const c = value(clean, 'movement_consistency')!;
    expect(c).toBeGreaterThan(80);
    expect(c).toBeLessThanOrEqual(100);
    expect(value(noisy, 'movement_consistency')!).toBeLessThan(c - 3);
    // Too few strikes for a valid recording: not measured.
    const short = run({ type: 'running', reps: 3, seed: 110 }).f;
    expect(metric(short, 'movement_consistency')).toMatchObject({ value: null, reason: 'insufficient_reps' });
  });

  it('leaves strides around a tracking gap out of stride consistency', () => {
    const { session, truth } = synthesizeSessionWithTruth({ type: 'running', reps: 16, seed: 116 });
    const strike = truth.strikes!.left[Math.floor(truth.strikes!.left.length / 2)]!;
    const withGap = (halfMs: number): RecordedSession => ({
      ...session,
      frames: session.frames.map((fr) => (Math.abs(fr.t - strike) <= halfMs ? { t: fr.t, landmarks: null, world: null } : fr)),
    });
    const full = extractFeatures(session);
    const lefts = (f: FeatureSet) => f.reps.filter((r) => r.side === 'left').length;
    const missed = extractFeatures(withGap(250)); // 500 ms: the strike is lost, its stride spans two
    expect(lefts(missed)).toBe(lefts(full) - 1);
    const edges = extractFeatures(withGap(150)); // 300 ms: the samples at both gap edges look like strikes
    expect(lefts(edges)).toBe(lefts(full) + 1);
    const base = value(full, 'movement_consistency')!;
    for (const f of [missed, edges, extractFeatures(withGap(100))]) expect(Math.abs(value(f, 'movement_consistency')! - base)).toBeLessThan(1.5);
  });

  it('keeps only tracked, plausible strides in the stride series', () => {
    const ankle = new Float64Array(120).fill(500);
    const spans = [[10, 31], [31, 52], [52, 94], [94, 115]] as const; // 21, 21, 42 (a missed strike), 21 samples
    const ok = strideSeries(spans, ankle, null, [100, 101, 99, 100]);
    expect(ok.time).toEqual([21 / 30, 21 / 30, null, 21 / 30]);
    expect(ok.flex).toEqual([100, 101, 99, 100]);
    // One untracked sample inside the third stride, and one 3 samples after the second stride's last strike.
    ankle[70] = Number.NaN;
    ankle[55] = Number.NaN;
    const gap = strideSeries(spans, ankle, null, [100, 101, 99, 100]);
    expect(gap.flex).toEqual([100, null, null, 100]);
    expect(gap.time).toEqual([21 / 30, null, null, 21 / 30]);
    // An untracked knee angle excludes the stride too.
    const flex = new Float64Array(120).fill(30);
    flex[20] = Number.NaN;
    expect(strideSeries(spans, new Float64Array(120).fill(500), flex, [100, 101, 99, 100]).flex).toEqual([null, 101, 99, 100]);
  });

  it('detects single-leg stance sides and per-leg knee-in', () => {
    const { truth, f } = run({ type: 'single_leg_squat', reps: 6, seed: 108, noise: 0.001, params: { kneeValgusL: 10 } });
    const valid = f.reps.filter((r) => r.valid);
    expect(valid.map((r) => r.side)).toEqual(truth.reps.map((r) => r.side));
    expect(metric(f, 'knee_in_angle_peak', 'left')!.perRep).toHaveLength(3);
    expect(Math.abs(value(f, 'knee_in_angle_peak', 'left')! - 10)).toBeLessThanOrEqual(3);
    expect(value(f, 'pelvic_drop_peak', 'left')).not.toBeNull();
    // Three reps per leg: per-leg consistency, but too few for per-leg drift.
    expect(value(f, 'movement_consistency', 'left')).not.toBeNull();
    expect(metric(f, 'form_drift_knee_in', 'left')).toMatchObject({ value: null, reason: 'insufficient_reps' });
  });

  it('finds every running strike, cadence and overstride ordering', () => {
    const { truth, f } = run({ type: 'running', reps: 16, seed: 109, params: { overstride: 0.3 } });
    const base = run({ type: 'running', reps: 16, seed: 110 }).f;
    expect(f.tracking.detectedView).toBe('sagittal');
    expect(f.reps.filter((r) => r.side === 'left')).toHaveLength(truth.strikes!.left.length);
    expect(f.reps.filter((r) => r.side === 'right')).toHaveLength(truth.strikes!.right.length);
    expect(Math.abs(value(f, 'cadence')! - truth.running!.cadence)).toBeLessThanOrEqual(2);
    for (const side of ['left', 'right'] as const) expect(value(f, 'overstride', side)!).toBeGreaterThan(value(base, 'overstride', side)!);
    expect(value(f, 'trunk_forward_lean_mean')!).toBeGreaterThan(0);
  });

  it('measures overstride and knee flexion at the contact-aligned strike, symmetric for a symmetric gait', () => {
    // Strikes start at the contact plateau (spec note §6 step 4), so the rig truth at the strike is recovered.
    for (const overstride of [0.2, 0.3]) {
      const { truth, f } = run({ type: 'running', reps: 16, seed: 111, params: { overstride } });
      for (const side of ['left', 'right'] as const) {
        expect(Math.abs(value(f, 'overstride', side)! - overstride)).toBeLessThanOrEqual(0.04);
        expect(Math.abs(value(f, 'knee_flexion_at_strike', side)! - truth.running!.kneeFlexionAtStrikeDeg)).toBeLessThanOrEqual(4);
      }
      expect(value(f, 'step_time_asymmetry')!).toBeLessThan(7);
    }
  });

  it('requires a retake for the dropout scenario', () => {
    const { f } = run({ type: 'squat', reps: 6, seed: 111, dropoutRate: 0.35, noise: 0.006 });
    expect(f.tracking.confidenceLevel).toBe('low');
    const risk = scoreHeuristic(f);
    expect(risk.status).toBe('retake_required');
    expect(risk.score).toBeUndefined();
    expect(risk.retakeReasons).toContain('low_confidence');
  });

  it('nulls view-dependent metrics on a view mismatch', () => {
    const { f } = run({ type: 'squat', reps: 8, seed: 112, camera: { view: 'sagittal' } });
    expect(f.view).toBe('frontal');
    expect(f.tracking.detectedView).toBe('sagittal');
    expect(f.tracking.viewScore).toBe(0);
    for (const id of ['knee_in_angle_peak', 'knee_medial_offset'] as const) {
      expect(metric(f, id, 'left')).toMatchObject({ value: null, reason: 'not_applicable_for_view' });
    }
    expect(metric(f, 'knee_ankle_separation_ratio')).toMatchObject({ value: null, reason: 'not_applicable_for_view' });
    expect(metric(f, 'trunk_forward_lean_peak')).toMatchObject({ value: null, reason: 'not_applicable_for_view' });
    expect(value(f, 'squat_depth')).not.toBeNull();
    expect(scoreHeuristic(f).retakeReasons).toContain('view_mismatch');
  });

  it('handles an all-null session and malformed input without throwing', () => {
    const { session } = synthesizeSessionWithTruth({ type: 'jump_landing', reps: 1, seed: 113 });
    const empty: RecordedSession = { ...session, frames: session.frames.map((fr) => ({ t: fr.t, landmarks: null, world: null })) };
    const f = extractFeatures(empty);
    expect(f.failure?.reason).toBe('insufficient_tracking');
    expect(f.metrics.length).toBeGreaterThan(10);
    expect(f.metrics.every((m) => m.value === null && m.reason === 'insufficient_tracking')).toBe(true);
    expect(f.tracking).toMatchObject({ validFrameRatio: 0, meanVisibility: 0, confidenceLevel: 'low' });
    expect(scoreHeuristic(f).status).toBe('retake_required');
    expect(() => extractFeatures({} as RecordedSession)).not.toThrow();
    expect(extractFeatures({ ...session, frames: [] }).failure?.reason).toBe('insufficient_tracking');
    expect(summarizeTracking(empty, 0).frameCount).toBe(session.frames.length);
  });

  it('compares consistency and drift with the baseline without scoring the new ones', () => {
    const M = (id: MetricId, v: number, unit: MetricValue['unit'], side?: Side): MetricValue => ({ id, value: v, unit, ...(side ? { side } : {}) });
    const tracking: TrackingSummary = {
      frameCount: 300, durationMs: 10000, validFrameRatio: 1, meanVisibility: 0.95, lowerLimbVisibility: 0.95, longestGapMs: 0, jitter: 0.01,
      detectedView: 'frontal', viewScore: 1, validReps: 10, requiredReps: 10, confidence: 0.9, confidenceLevel: 'high',
    };
    const fs = (type: FeatureSet['assessmentType'], metrics: MetricValue[]): FeatureSet => ({
      analysisVersion: 'analysis-v2', assessmentType: type, view: type === 'running' ? 'sagittal' : 'frontal', metrics, reps: [], tracking, scale: null,
    });
    const single = (cons: number, knee: number, depth: number, trunk: number) =>
      fs('single_leg_squat', [
        M('movement_consistency', cons, 'percent', 'left'), M('form_drift_knee_in', knee, 'deg', 'left'),
        M('form_drift_depth', depth, 'll', 'left'), M('form_drift_trunk', trunk, 'deg', 'left'),
      ]);
    const items = compareToBaseline(single(70, 5, 0.06, 0.5), undefined, { assessmentId: 'b', date: '2026-12-01', features: single(90, 1, 0.01, 0.4) }).items;
    const dir = (id: MetricId) => items.find((i) => i.metricId === id && i.side === 'left')?.direction;
    expect(dir('movement_consistency')).toBe('worsened'); // 20 points lower, mdc 8
    expect(dir('form_drift_knee_in')).toBe('worsened'); // 4° more, mdc 2
    expect(dir('form_drift_depth')).toBe('worsened'); // 0.05 LL more, mdc 0.03
    expect(dir('form_drift_trunk')).toBe('stable'); // 0.1° change, mdc 2
    const runCmp = compareToBaseline(fs('running', [M('movement_consistency', 95, 'percent')]), undefined, { assessmentId: 'b', date: '2026-12-01', features: fs('running', [M('movement_consistency', 84, 'percent')]) });
    expect(runCmp.items[0]).toMatchObject({ metricId: 'movement_consistency', direction: 'improved' });
    const squatTrunk = compareToBaseline(fs('squat', [M('form_drift_trunk', 1, 'deg')]), undefined, { assessmentId: 'b', date: '2026-12-01', features: fs('squat', [M('form_drift_trunk', 4, 'deg')]) });
    expect(squatTrunk.items[0]).toMatchObject({ metricId: 'form_drift_trunk', direction: 'improved' });
    // Report-only: no scoring entry for the single-leg squat or running consistency, or for trunk drift.
    for (const t of ['single_leg_squat', 'running'] as const) expect(findThreshold('movement_consistency', t)).toBeUndefined();
    expect(findThreshold('form_drift_knee_in', 'single_leg_squat')).toBeUndefined();
    for (const t of ['squat', 'jump_landing', 'single_leg_squat'] as const) expect(findThreshold('form_drift_trunk', t)).toBeUndefined();
  });

  it('analyses a 60 s session in under 150 ms', () => {
    const { session } = synthesizeSessionWithTruth({ type: 'squat', reps: 24, seed: 114, leadInSec: 1.5, leadOutSec: 0.9 });
    expect(session.frames.length).toBeGreaterThanOrEqual(1800);
    extractFeatures(session); // warm up the JIT
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      const t0 = performance.now();
      extractFeatures(session);
      times.push(performance.now() - t0);
    }
    expect(median(times)).toBeLessThan(150);
  });
});
