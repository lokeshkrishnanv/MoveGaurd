import { describe, expect, it } from 'vitest';
import type { FeatureSet, MetricValue, TrackingSummary } from '../types';
import thresholdFile from '../../data/thresholds.json';
import { ASSESSMENT_TYPES, getProtocol, listProtocols } from '../protocols/index';
import { getCue, listCues } from '../cues';
import { LIMITATIONS_HEURISTIC, scoreHeuristic } from './heuristic';
import { concernFor, getThresholds } from './thresholds';
import { getErrorTag, listErrorTags } from './tags';
import { buildTemplateExplanation } from './explain';
import { formatMetricValue, metricLabel } from './format';

const CANONICAL = [
  'marching_warm_up', 'ankle_knee_to_wall', 'hip_flexor_kneeling_stretch', 'glute_bridge', 'side_lying_hip_abduction', 'clamshell',
  'banded_lateral_walk', 'dead_bug', 'side_plank_knees', 'bodyweight_box_squat', 'tempo_squat_pause', 'split_squat_supported',
  'lateral_step_down', 'single_leg_balance', 'snap_down_soft_landing', 'drop_landing_stick', 'calf_raise', 'a_march_posture',
  'quick_step_cadence_drill',
];

const tracking = (over: Partial<TrackingSummary> = {}): TrackingSummary => ({
  frameCount: 300, durationMs: 10000, validFrameRatio: 1, meanVisibility: 0.95, lowerLimbVisibility: 0.95, longestGapMs: 0, jitter: 0.01,
  detectedView: 'frontal', viewScore: 1, validReps: 3, requiredReps: 3, confidence: 0.9, confidenceLevel: 'high', ...over,
});

const jump = (metrics: MetricValue[], over: Partial<TrackingSummary> = {}): FeatureSet => ({
  analysisVersion: 'analysis-v1', assessmentType: 'jump_landing', view: 'frontal', metrics, reps: [], tracking: tracking(over), scale: null,
});

const M = (id: MetricValue['id'], value: number | null, unit: MetricValue['unit'], side?: 'left' | 'right'): MetricValue =>
  ({ id, value, unit, ...(side ? { side } : {}) }) as MetricValue;

describe('thresholds and error tags', () => {
  it('stores exactly the §9 table with version and status', () => {
    expect(thresholdFile.version).toBe('thresholds-dev-1');
    expect(thresholdFile.status).toBe('development_defaults_not_validated');
    const t = getThresholds();
    expect(t).toHaveLength(27);
    expect(t.find((x) => x.metricId === 'knee_in_angle_peak' && x.types.includes('squat'))).toMatchObject({ concernStart: 6, concernFull: 16, weight: 1, tag: 'knee_valgus', mdc: 3 });
    expect(t.filter((x) => x.metricId === 'lateral_weight_shift').map((x) => x.weight)).toEqual([0.5, 0.6]);
  });

  it('computes concern for both polarities', () => {
    expect(concernFor({ polarity: 'higher_is_worse', concernStart: 8, concernFull: 20 }, 14)).toBeCloseTo(0.5);
    expect(concernFor({ polarity: 'lower_is_worse', concernStart: 55, concernFull: 30 }, 25)).toBe(1);
    expect(concernFor({ polarity: 'lower_is_worse', concernStart: 55, concernFull: 30 }, 60)).toBe(0);
  });

  it('defines all 12 tags with canonical exercise targets only', () => {
    const tags = listErrorTags();
    expect(tags).toHaveLength(12);
    for (const t of tags) {
      expect(t.exerciseTargets.length).toBeGreaterThan(0);
      expect(t.exerciseTargets.every((e) => CANONICAL.includes(e))).toBe(true);
      expect(t.context).not.toMatch(/diagnos|injur|tear|ruptur|disease|guarantee|cure|treat/i);
    }
    expect(getErrorTag('knee_valgus').observation).toContain('{side}');
  });
});

describe('scoreHeuristic', () => {
  const metrics = [
    M('knee_in_angle_peak', 4, 'deg', 'left'), M('knee_in_angle_peak', 17, 'deg', 'right'),
    M('knee_flexion_excursion', 50, 'deg', 'left'), M('knee_flexion_excursion', 28, 'deg', 'right'),
    M('time_to_stabilize', 0.5, 's'), M('landing_contact_asymmetry', 0.01, 's'),
  ];

  it('scores with the worse side, tags concern ≥ 0.5 and attaches limitations', () => {
    const r = scoreHeuristic(jump(metrics));
    expect(r.status).toBe('scored');
    expect(r.source).toBe('heuristic-dev');
    // knee_in right c=0.75 (w1), excursion right c=1 (w0.8), stabilize 0 (w0.5), contact 0 (w0.5)
    expect(r.score).toBe(Math.floor((100 * (0.75 + 0.8)) / 2.8 + 0.5));
    expect(r.category).toBe('moderate');
    expect(r.tags.map((t) => `${t.id}:${t.side}`)).toEqual(['stiff_landing:right', 'knee_valgus:right']);
    expect(r.limitations).toEqual([...LIMITATIONS_HEURISTIC]);
    expect(LIMITATIONS_HEURISTIC).toHaveLength(3);
  });

  it('requires a retake for low confidence, too few metrics or a view mismatch', () => {
    expect(scoreHeuristic(jump(metrics, { confidence: 0.4, confidenceLevel: 'low' }))).toMatchObject({ status: 'retake_required', retakeReasons: ['low_confidence'], tags: [] });
    expect(scoreHeuristic(jump(metrics.slice(0, 2))).retakeReasons).toEqual(['insufficient_metrics']);
    expect(scoreHeuristic(jump(metrics, { detectedView: 'sagittal' })).retakeReasons).toEqual(['view_mismatch']);
    expect(scoreHeuristic(jump(metrics, { confidence: 0.4, confidenceLevel: 'low' })).score).toBeUndefined();
  });
});

describe('template explanation and formatting', () => {
  it('grounds observations in tags and measured values', () => {
    const f = jump([M('knee_in_angle_peak', 14.2, 'deg', 'left'), M('knee_in_angle_peak', 3, 'deg', 'right'), M('knee_flexion_excursion', 60, 'deg', 'left'), M('time_to_stabilize', 0.5, 's')]);
    const risk = scoreHeuristic(f);
    const e = buildTemplateExplanation(f, risk, { painReported: false });
    expect(e.observations[0]).toEqual({ tagId: 'knee_valgus', side: 'left', text: 'Your left knee moved inward during landing (peak 14°).' });
    expect(e.summary).toContain(`scored ${risk.score}`);
    expect(e.nextSteps.join(' ')).toMatch(/replay/);
    expect(e.nextSteps.join(' ')).toMatch(/routine/);
    expect(e.nextSteps.join(' ')).toMatch(/Re-test in 4 weeks/);
    expect(e.disclaimer).toMatch(/not a diagnosis/);
  });

  it('leads with professional advice when pain is reported and generates no routine', () => {
    const f = jump([M('knee_in_angle_peak', 14, 'deg', 'left'), M('knee_flexion_excursion', 60, 'deg', 'left'), M('time_to_stabilize', 0.5, 's')]);
    const e = buildTemplateExplanation(f, scoreHeuristic(f), { painReported: true });
    expect(e.nextSteps[0]).toMatch(/qualified healthcare professional/);
    expect(e.nextSteps[1]).toMatch(/No exercise routine was generated/);
    expect(e.nextSteps.join(' ')).not.toMatch(/recommended routine/);
  });

  it('explains a retake calmly without observations', () => {
    const f = jump([], { confidence: 0.3, confidenceLevel: 'low' });
    const e = buildTemplateExplanation(f, scoreHeuristic(f), { painReported: false });
    expect(e.observations).toEqual([]);
    expect(e.summary).toMatch(/could not produce a reliable result/);
  });

  it('formats values by unit', () => {
    expect(formatMetricValue(14.4, 'deg')).toBe('14°');
    expect(formatMetricValue(-0.2, 'deg')).toBe('0°');
    expect(formatMetricValue(0.456, 's')).toBe('0.46 s');
    expect(formatMetricValue(72.4, 'percent')).toBe('72%');
    expect(formatMetricValue(168.6, 'spm')).toBe('169 spm');
    expect(formatMetricValue(0.876, 'ratio')).toBe('0.88');
    expect(formatMetricValue(0.311, 'll')).toBe('0.31 leg lengths');
    expect(formatMetricValue(null, 'deg')).toBe('Not measured');
    expect(metricLabel('knee_in_angle_peak')).toBe('Knee-in angle (peak)');
  });
});

describe('protocols and cues', () => {
  it('defines the four p1 protocols', () => {
    expect(listProtocols().map((p) => p.type)).toEqual([...ASSESSMENT_TYPES]);
    expect(getProtocol('jump_landing')).toMatchObject({ version: 'p1', requiredReps: 3, maxDurationSec: 60 });
    expect(getProtocol('squat')).toMatchObject({ requiredReps: 8, maxDurationSec: 60 });
    expect(getProtocol('single_leg_squat')).toMatchObject({ requiredReps: 10, maxDurationSec: 90 });
    expect(getProtocol('running')).toMatchObject({ requiredReps: 16, maxDurationSec: 60 });
    expect(getProtocol('running').cameraSetup.view).toBe('sagittal');
    expect(getProtocol('squat').cameraSetup.secondViewNote).toMatch(/side/);
    // single view per protocol: the notes name what is not measured and never promise another recording
    for (const p of listProtocols()) {
      expect(p.cameraSetup.secondViewNote, p.type).toMatch(/not measured/);
      expect(p.cameraSetup.secondViewNote, p.type).not.toMatch(/second recording|add a/i);
    }
    for (const p of listProtocols()) {
      expect(p.safety.length).toBeGreaterThanOrEqual(3);
      for (const id of p.liveCues) expect(getCue(id), `${p.type}: ${id}`).toBeDefined();
    }
  });

  it('catalogues cues with unique snake_case ids, short text and system priority highest', () => {
    const cues = listCues();
    expect(new Set(cues.map((c) => c.id)).size).toBe(cues.length);
    for (const c of cues) {
      expect(c.id).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(c.text.length).toBeLessThanOrEqual(120);
    }
    const texts = cues.map((c) => c.text);
    for (const t of [
      'Keep your knees aligned.', 'Maintain a controlled movement.', 'Try a softer landing.', 'Good, that movement was more consistent.',
      'Step back a little.', 'Come a little closer.', 'Hold still for a moment.', 'Recording starts in three, two, one.', "That's one.",
      'Next exercise.', 'Switch sides.', 'Routine complete. Nice work.', 'Assessment paused. The camera is unavailable.', 'Tracking lost. Step back into view.',
    ]) expect(texts).toContain(t);
    const minSystem = Math.min(...cues.filter((c) => c.category === 'system').map((c) => c.priority));
    expect(Math.max(...cues.filter((c) => c.category !== 'system').map((c) => c.priority))).toBeLessThan(minSystem);
  });
});
