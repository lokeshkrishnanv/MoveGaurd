import { describe, expect, it } from 'vitest';
import { synthesizeSession, type AssessmentRecord, type Baseline, type RepSegment, type SyntheticSessionSpec } from '@moveguard/core';
import { processSessionOnDevice } from '../../../services/data/local/pipeline';
import {
  IRREGULAR_STRIDES_NOTE,
  NO_SETTLING_REASON,
  baselineGapText,
  buildBaselineView,
  buildMetricGroups,
  buildPatterns,
  buildRetake,
  buildSymmetryItems,
  roundForDisplay,
  confidenceFactors,
  isRetake,
  isSimulated,
  reasonText,
  repFindings,
  reviewedByText,
  scoreDeltaText,
  severityWord,
} from './resultsModel';
import { kneeInAngle, makeReplayAnnotator, pickKeyFrameStills } from './replayAnnotations';

function recordFor(spec: SyntheticSessionSpec, id: string, baseline?: AssessmentRecord): AssessmentRecord {
  const session = { ...synthesizeSession(spec), clientSessionId: `test-${id}` };
  return processSessionOnDevice(session, null, { id, now: new Date('2026-12-15T09:00:00Z'), baseline: baseline ?? null }).record;
}

// Same specs as the parity fixtures (known outcomes).
const squatValgus = recordFor({ type: 'squat', reps: 6, seed: 1002, leadOutSec: 0.5, params: { kneeValgusL: 12 } }, 'a1');
const lowConfidence = recordFor({ type: 'squat', reps: 6, seed: 1008, leadOutSec: 0.5, dropoutRate: 0.35, noise: 0.006 }, 'a2');
const running = recordFor({ type: 'running', reps: 16, seed: 1007, params: { overstride: 0.3 } }, 'a3');

describe('severity wording', () => {
  it('maps concern to mild, clear and strong', () => {
    expect(severityWord(0.5)).toBe('Mild');
    expect(severityWord(0.64)).toBe('Mild');
    expect(severityWord(0.65)).toBe('Clear');
    expect(severityWord(0.84)).toBe('Clear');
    expect(severityWord(0.85)).toBe('Strong');
    expect(severityWord(1)).toBe('Strong');
  });
});

describe('unavailable reasons', () => {
  it('explains every reason in plain language', () => {
    expect(reasonText('insufficient_tracking')).toMatch(/not tracked clearly/);
    expect(reasonText('not_applicable_for_view')).toMatch(/camera angle/);
    expect(reasonText('not_detected')).toMatch(/Not detected/);
    expect(reasonText('insufficient_reps')).toMatch(/Not enough repetitions/);
    expect(reasonText(undefined)).toMatch(/Not available/);
  });

  it('shows "Not measured" with the reason for null metrics', () => {
    const groups = buildMetricGroups(
      {
        assessmentType: 'squat',
        metrics: [
          { id: 'knee_in_angle_peak', side: 'left', value: 14, unit: 'deg' },
          { id: 'knee_in_angle_peak', side: 'right', value: null, unit: 'deg', reason: 'insufficient_tracking' },
          { id: 'form_drift_depth', value: null, unit: 'll', reason: 'insufficient_reps' },
        ],
      },
      [{ id: 'knee_valgus', side: 'left', severity: 0.9, metricIds: ['knee_in_angle_peak'] }],
    );
    const knee = groups.find((g) => g.id === 'knee')!.rows[0]!;
    expect(knee.cells.map((c) => [c.side, c.text, c.flagged])).toEqual([
      ['left', '14°', true],
      ['right', 'Not measured', false],
    ]);
    expect(knee.cells[1]!.reason).toBe('Your body was not tracked clearly enough');
    const drift = groups.find((g) => g.id === 'consistency')!.rows[0]!;
    expect(drift.available).toBe(false);
    expect(drift.cells[0]!.reason).toBe('Not enough repetitions');
  });
});

describe('metric grouping', () => {
  it('groups squat metrics by theme with units and help text, without running metrics', () => {
    const groups = buildMetricGroups(squatValgus.features, squatValgus.risk.tags);
    const ids = groups.map((g) => g.id);
    expect(ids).toEqual(expect.arrayContaining(['knee', 'symmetry', 'trunk', 'range', 'consistency']));
    expect(ids).not.toContain('running');
    expect(ids).not.toContain('landing');
    for (const g of groups) for (const r of g.rows) expect(r.help.length).toBeGreaterThan(10);
    const knee = groups.find((g) => g.id === 'knee')!;
    expect(knee.rows.find((r) => r.id === 'knee_in_angle_peak')!.flagged).toBe(true);
    // every metric appears exactly once
    const all = groups.flatMap((g) => g.rows.map((r) => r.id));
    expect(new Set(all).size).toBe(all.length);
  });

  it('puts running mechanics first for running and marks reported-only metrics', () => {
    const groups = buildMetricGroups(running.features, running.risk.tags);
    expect(groups[0]!.id).toBe('running');
    expect(groups[0]!.rows.map((r) => r.id)).toContain('overstride');
    const shift = buildMetricGroups(
      { assessmentType: 'jump_landing', metrics: [{ id: 'landing_deceleration', value: 4.2, unit: 'tl_per_s2' }, { id: 'lateral_weight_shift', side: 'left', value: 0.12, unit: 'hw' }] },
      [],
    );
    expect(shift.find((g) => g.id === 'landing')!.rows[0]!.reportedOnly).toBe(true);
    const ws = shift.find((g) => g.id === 'symmetry')!.rows[0]!.cells[0]!;
    expect(ws.text).toBe('0.12 hip widths toward your left');
    expect(ws.side).toBeUndefined();
  });

  it('shows consistency and drift for each leg of the single-leg squat, marked as not scored', () => {
    const single = recordFor({ type: 'single_leg_squat', reps: 10, seed: 14, noise: 0.001, params: { fatigueDrift: 1 } }, 'sl1');
    const group = buildMetricGroups(single.features, single.risk.tags).find((g) => g.id === 'consistency')!;
    expect(group.intro).toMatch(/each leg/);
    expect(group.rows.map((r) => r.id)).toEqual(['movement_consistency', 'form_drift_knee_in', 'form_drift_depth', 'form_drift_trunk']);
    for (const row of group.rows) {
      expect(row.cells.map((c) => c.side)).toEqual(['left', 'right']);
      expect(row.cells.every((c) => c.value !== null)).toBe(true);
      expect(row.reportedOnly).toBe(true);
      expect(row.help).toMatch(/each leg/);
    }
    expect(group.rows[0]!.cells[0]!.text).toMatch(/^\d+%$/);
  });

  it('shows stride consistency for running and marks what is not scored per assessment type', () => {
    const group = buildMetricGroups(running.features, running.risk.tags).find((g) => g.id === 'consistency')!;
    expect(group.title).toBe('Consistency over the run');
    const consistency = group.rows.find((r) => r.id === 'movement_consistency')!;
    expect(consistency.cells).toHaveLength(1);
    expect(consistency.cells[0]!.value).not.toBeNull();
    expect(consistency.help).toMatch(/strides/);
    expect(consistency.reportedOnly).toBe(true);
    expect(group.rows.find((r) => r.id === 'form_drift_overstride')!.reportedOnly).toBe(false);
    // The squat scores consistency and knee-in drift but not trunk drift.
    const squat = buildMetricGroups(squatValgus.features, squatValgus.risk.tags).find((g) => g.id === 'consistency')!;
    expect(squat.title).toBe('Consistency over the set');
    expect(squat.rows.filter((r) => r.reportedOnly).map((r) => r.id)).toEqual(['form_drift_trunk']);
  });

  it('describes jump-landing drift as a change between single landings', () => {
    const jump = recordFor({ type: 'jump_landing', reps: 3, seed: 1004, leadOutSec: 0.5, params: { landingFlexion: 70 } }, 'j1');
    const group = buildMetricGroups(jump.features, jump.risk.tags).find((g) => g.id === 'consistency')!;
    const knee = group.rows.find((r) => r.id === 'form_drift_knee_in')!;
    expect(knee.available).toBe(true);
    expect(knee.reportedOnly).toBe(false);
    expect(knee.help).toMatch(/first landing to your last/);
    expect(group.rows.find((r) => r.id === 'form_drift_trunk')!.reportedOnly).toBe(true);
  });

  it('builds left/right bars from per-side measurements only', () => {
    const items = buildSymmetryItems(squatValgus.features);
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]!.id).toBe('knee_in_angle_peak');
    expect(items[0]!.left).toBeGreaterThan(items[0]!.right!);
    // Values are rounded to the displayed precision so the stated difference matches the numbers shown.
    for (const it of items) if (it.unit === 'deg') expect(Number.isInteger(it.left ?? 0) && Number.isInteger(it.right ?? 0)).toBe(true);
  });

  it('rounds to the precision that formatMetricValue displays', () => {
    expect(roundForDisplay(42.4, 'deg')).toBe(42);
    expect(roundForDisplay(41.6, 'deg')).toBe(42);
    expect(roundForDisplay(0.123, 'll')).toBe(0.12);
    expect(roundForDisplay(null, 'deg')).toBeNull();
  });
});

describe('patterns', () => {
  it('lists each tag with side, severity wording, observation and related values', () => {
    const patterns = buildPatterns(squatValgus);
    const valgus = patterns.find((p) => p.id === 'knee_valgus')!;
    expect(valgus.sideText).toBe('Left side');
    expect(valgus.severity).toBe('Strong');
    expect(valgus.observation.toLowerCase()).toContain('left');
    expect(valgus.metrics.some((m) => m.text.endsWith('°'))).toBe(true);
    expect(patterns.find((p) => p.id === 'asymmetry')!.sideText).toBe('Both sides');
  });
});

describe('retake logic', () => {
  it('requires a retake for low-confidence tracking and explains why and how to fix it', () => {
    expect(isRetake(lowConfidence)).toBe(true);
    expect(lowConfidence.risk.score).toBeUndefined();
    const retake = buildRetake(lowConfidence)!;
    expect(retake.reasons.map((r) => r.id)).toEqual(['low_confidence']);
    expect(retake.factors.length).toBeGreaterThan(0);
    expect(retake.fixes.join(' ')).toMatch(/lighting|whole body/);
    expect(retake.cameraSetup.length).toBeGreaterThan(0);
    expect(buildPatterns(lowConfidence)).toEqual([]);
  });

  it('does not build a retake explanation for scored records', () => {
    expect(isRetake(squatValgus)).toBe(false);
    expect(buildRetake(squatValgus)).toBeNull();
  });

  it('names view mismatches and missing reps in the confidence factors', () => {
    const factors = confidenceFactors({ ...squatValgus.features.tracking, viewScore: 0, validReps: 2, requiredReps: 8 }, 'squat', 'frontal');
    expect(factors.join(' ')).toMatch(/directly in front of you/);
    expect(factors.join(' ')).toMatch(/2 of 8 requested repetitions/);
  });
});

describe('movements that were not counted', () => {
  /** A jump-landing rep as the analysis reports it (times in ms). */
  const landing = (index: number, flightStartT: number, initialContactT: number, invalidReason?: string): RepSegment => ({
    index,
    startT: flightStartT - 300,
    endT: initialContactT + 300,
    events: { flightStartT, initialContactT },
    valid: !invalidReason,
    ...(invalidReason ? { invalidReason } : {}),
  });
  // Jumps in place: take-offs 0.4 s after the first two landings (too soon), then a held last landing.
  const jumps = [landing(0, 1000, 1400, 'next_jump_too_soon'), landing(1, 1800, 2200, 'next_jump_too_soon'), landing(2, 2600, 3000)];

  it('says why landings were not counted and what to change, instead of only "1 of 3"', () => {
    expect(repFindings('jump_landing', jumps)).toEqual({
      seen: ['2 landings went straight into another jump within half a second, so they could not be measured.'],
      fixes: ['Land on both feet and hold the landing for about two seconds before the next jump.'],
    });
    expect(repFindings('jump_landing', [jumps[2]!])).toEqual({ seen: [], fixes: [] });
    const factors = confidenceFactors({ ...squatValgus.features.tracking, validReps: 1, requiredReps: 3 }, 'jump_landing', 'frontal', jumps);
    expect(factors).toContain('1 of 3 requested landings were complete enough to measure.');
    expect(factors).toContain('2 landings went straight into another jump within half a second, so they could not be measured.');
  });

  it('explains a squat assessment recorded while jumping, with the movement fix first', () => {
    const session = { ...synthesizeSession({ type: 'jump_landing', reps: 3, seed: 61 }), type: 'squat' as const, clientSessionId: 'test-jumping' };
    const record = processSessionOnDevice(session, null, { id: 'jumping', now: new Date('2026-12-15T09:00:00Z') }).record;
    expect(isRetake(record)).toBe(true);
    const retake = buildRetake(record)!;
    expect(retake.reasons.find((r) => r.id === 'no_valid_reps')!.detail).toMatch(/both feet on the floor/);
    expect(retake.factors.join(' ')).toMatch(/0 of 8 requested repetitions were complete enough to measure/);
    expect(retake.factors.join(' ')).toMatch(/Your feet left the floor during \d+ movements, as in a jump/);
    expect(retake.fixes[0]).toBe('Keep your heels on the floor and squat without jumping. This assessment measures squats.');
    expect(retake.movementFirst).toBe(true);
  });

  it('names landings and foot strikes in the no-complete-repetitions reason', () => {
    const asRetake = (type: AssessmentRecord['type']): AssessmentRecord => ({
      ...squatValgus,
      type,
      status: 'retake_required',
      risk: { ...squatValgus.risk, status: 'retake_required', retakeReasons: ['no_valid_reps'] },
    });
    expect(buildRetake(asRetake('jump_landing'))!.reasons[0]).toMatchObject({ title: 'Not enough complete landings', detail: expect.stringMatching(/half a second/) });
    expect(buildRetake(asRetake('running'))!.reasons[0]!.title).toBe('Not enough foot strikes');
  });

  it('says settling was not measured when every landing went straight into another jump', () => {
    const features = { assessmentType: 'jump_landing' as const, metrics: [{ id: 'time_to_stabilize' as const, value: null, unit: 's' as const, reason: 'not_detected' as const }] };
    const cell = (reps: RepSegment[]) => buildMetricGroups({ ...features, reps }).find((g) => g.id === 'landing')!.rows[0]!.cells[0]!;
    // Valid landings, each followed by a take-off 0.6 s later; the last one too (the recording ends with a jump).
    const rebounds = [landing(0, 1000, 1400), landing(1, 2000, 2400), landing(2, 3000, 3400), landing(3, 4000, 4400, 'too_short_after_contact')];
    expect(cell(rebounds).reason).toBe(NO_SETTLING_REASON);
    // A landing that was held but never settled keeps the general reason.
    expect(cell([landing(0, 1000, 1400), landing(1, 4000, 4400)]).reason).toBe(reasonText('not_detected'));
  });

  it('notes when running strides varied far more than steady running does', () => {
    const row = (value: number) =>
      buildMetricGroups({ assessmentType: 'running', metrics: [{ id: 'movement_consistency', value, unit: 'percent' }] }).find((g) => g.id === 'consistency')!.rows[0]!;
    expect(row(0).note).toBe(IRREGULAR_STRIDES_NOTE);
    expect(row(49).note).toBe(IRREGULAR_STRIDES_NOTE);
    expect(row(50).note).toBeUndefined();
    // The steady synthetic run reads high and carries no note.
    const steady = buildMetricGroups(running.features, running.risk.tags).find((g) => g.id === 'consistency')!.rows.find((r) => r.id === 'movement_consistency')!;
    expect(steady.note).toBeUndefined();
  });
});

describe('baseline display', () => {
  const baselineFor = (r: AssessmentRecord): Baseline => ({ type: r.type, assessmentId: r.id, setAt: '2026-12-01T00:00:00Z' });

  it('offers to set a first baseline, or reports that this is the baseline', () => {
    expect(buildBaselineView(squatValgus, [])).toEqual({ kind: 'can_set', hasOther: false });
    expect(buildBaselineView(squatValgus, [baselineFor(squatValgus)])).toEqual({ kind: 'is_baseline' });
  });

  it('shows a comparison with formatted values when the record was compared', () => {
    const later = recordFor({ type: 'squat', reps: 6, seed: 1001, leadOutSec: 0.5 }, 'a4', squatValgus);
    const view = buildBaselineView(later, [baselineFor(squatValgus)]);
    expect(view.kind).toBe('comparison');
    if (view.kind !== 'comparison') return;
    expect(view.rows.length).toBeGreaterThan(0);
    const knee = view.rows.find((r) => r.label.startsWith('Knee-in angle') && r.side === 'left')!;
    expect(knee.direction).toBe('improved');
    expect(knee.formatValue(12.4)).toBe('12°');
    // The shown change always equals the difference of the two shown values.
    for (const r of view.rows) expect(r.formatValue(Math.abs(r.delta))).toBe(r.formatValue(Math.abs(r.current - r.baseline)));
    for (const r of view.rows.filter((x) => x.formatValue(1).endsWith('°'))) expect(Number.isInteger(r.delta)).toBe(true);
    expect(typeof view.scoreDelta).toBe('number');
  });

  it('compares per-leg consistency and drift with a single-leg squat baseline, leg by leg', () => {
    const base = recordFor({ type: 'single_leg_squat', reps: 10, seed: 14, noise: 0.001 }, 'slb');
    const later = recordFor({ type: 'single_leg_squat', reps: 10, seed: 15, noise: 0.001, params: { fatigueDrift: 1 } }, 'sll', base);
    const view = buildBaselineView(later, [baselineFor(base)]);
    expect(view.kind).toBe('comparison');
    if (view.kind !== 'comparison') return;
    for (const id of ['movement_consistency', 'form_drift_knee_in', 'form_drift_depth', 'form_drift_trunk']) {
      expect(view.rows.filter((r) => r.id.startsWith(`${id}-`)).map((r) => r.side)).toEqual(['left', 'right']);
    }
    const row = (id: string) => view.rows.find((r) => r.id === id)!;
    // Fatigue drift lowers consistency by about 15 points (mdc 8) and adds about 3° of knee-in drift (mdc 2).
    expect(row('movement_consistency-left').direction).toBe('worsened');
    expect(row('form_drift_knee_in-left').direction).toBe('worsened');
    expect(row('movement_consistency-left').label).toBe('Movement consistency');
    for (const r of view.rows) expect(['improved', 'worsened', 'stable']).toContain(r.direction);
  });

  it('never offers a baseline for retake records', () => {
    expect(buildBaselineView(lowConfidence, [])).toEqual({ kind: 'unavailable' });
  });

  it('compares on the page when the assessment was recorded before the baseline was set', () => {
    const earlier = recordFor({ type: 'squat', reps: 6, seed: 1001, leadOutSec: 0.5 }, 'a5'); // stored without a comparison
    expect(earlier.baselineComparison?.items.length ?? 0).toBe(0);
    const view = buildBaselineView(earlier, [baselineFor(squatValgus)], squatValgus);
    expect(view.kind).toBe('comparison');
    if (view.kind === 'comparison') expect(view.rows.length).toBeGreaterThan(0);
  });

  it('gives the real reason when no comparison is possible', () => {
    const earlier = recordFor({ type: 'squat', reps: 6, seed: 1001, leadOutSec: 0.5 }, 'a6');
    const base = [baselineFor(squatValgus)];
    const reason = (baselineRecord: AssessmentRecord | null) => {
      const v = buildBaselineView(earlier, base, baselineRecord);
      return v.kind === 'can_set' ? v.reason : v.kind;
    };
    expect(reason({ ...squatValgus, createdAt: '2026-12-16T09:00:00Z' })).toBe('baseline_later');
    expect(reason({ ...squatValgus, view: 'sagittal' })).toBe('different_view');
    expect(reason(null)).toBe('baseline_unavailable');
    const notScored = buildBaselineView(earlier, [baselineFor(lowConfidence)], lowConfidence);
    expect(notScored).toMatchObject({ kind: 'can_set', hasOther: true, reason: 'baseline_not_scored' });
    expect(baselineGapText('baseline_later', 'squat')).toMatch(/recorded after this assessment/);
    expect(baselineGapText('different_view', 'squat')).toMatch(/different camera angle/);
    expect(baselineGapText(undefined, 'squat')).toBe('This assessment could not be compared with your current squat baseline.');
  });

  it('names the reviewer only as the API labels them', () => {
    expect(reviewedByText('Your physiotherapist')).toBe('Reviewed by your physiotherapist');
    expect(reviewedByText('Your clinician')).toBe('Reviewed by your clinician');
    expect(reviewedByText(undefined)).toBe('Reviewed by your clinician');
  });

  it('describes score changes with the direction spelled out', () => {
    expect(scoreDeltaText(-12)).toMatch(/12 points lower/);
    expect(scoreDeltaText(1)).toMatch(/1 point higher/);
    expect(scoreDeltaText(0)).toMatch(/same/);
  });
});

describe('simulation marker and replay annotations', () => {
  it('detects simulated records by their session id prefix', () => {
    expect(isSimulated({ clientSessionId: 'sim-squat-1' })).toBe(true);
    expect(isSimulated({ clientSessionId: 'abc' })).toBe(false);
  });

  it('measures more knee-in on the left than the right for a left knee-in squat and annotates frames', () => {
    const { replay } = squatValgus;
    const stills = pickKeyFrameStills(replay);
    expect(stills.length).toBeGreaterThan(0);
    expect(stills.length).toBeLessThanOrEqual(4);
    const peak = stills.find((s) => s.kind === 'peak_knee_in') ?? stills[0]!;
    const frame = replay.landmarks[peak.index]!;
    const left = kneeInAngle(frame, 'left', replay.video.width, replay.video.height)!;
    const right = kneeInAngle(frame, 'right', replay.video.width, replay.video.height)!;
    expect(left).toBeGreaterThan(right);
    const annotate = makeReplayAnnotator(replay, 'squat', 'frontal', squatValgus.risk.tags);
    const anns = annotate(peak.index);
    expect(anns.filter((a) => a.kind === 'angle')).toHaveLength(2);
    expect(anns.some((a) => a.kind === 'highlight')).toBe(true);
    expect(annotate(peak.index)).toBe(anns); // memoised
  });
});
