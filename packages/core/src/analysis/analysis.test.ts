import { describe, expect, it } from 'vitest';
import type { FeatureSet, MetricId, RecordedSession, Side } from '../types';
import { synthesizeSessionWithTruth } from '../rig/index';
import type { SyntheticSessionSpec } from '../rig/types';
import { scoreHeuristic } from '../risk/heuristic';
import { extractFeatures, summarizeTracking } from './features';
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

  it('detects single-leg stance sides and per-leg knee-in', () => {
    const { truth, f } = run({ type: 'single_leg_squat', reps: 6, seed: 108, noise: 0.001, params: { kneeValgusL: 10 } });
    const valid = f.reps.filter((r) => r.valid);
    expect(valid.map((r) => r.side)).toEqual(truth.reps.map((r) => r.side));
    expect(metric(f, 'knee_in_angle_peak', 'left')!.perRep).toHaveLength(3);
    expect(Math.abs(value(f, 'knee_in_angle_peak', 'left')! - 10)).toBeLessThanOrEqual(3);
    expect(value(f, 'pelvic_drop_peak', 'left')).not.toBeNull();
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
