/**
 * TypeScript oracle for the Python API ports (services/api/app/risk/heuristic.py, app/explain/templates.py and
 * app/planner): it imports packages/core read-only, runs the TypeScript implementation on fixed inputs and writes the
 * outputs next to this file. services/api/tests/test_parity_*.py replay every case against the Python port.
 *
 * From the repository root:
 *   Write:  MG_WRITE_PARITY=1 npx vitest run --root services/api/tests/data/planner
 *           (PowerShell: $env:MG_WRITE_PARITY='1'; npx vitest run --root services/api/tests/data/planner)
 *   Check:  npx vitest run --root services/api/tests/data/planner   (fails when a file is out of date)
 *
 * Inputs are fixed (seeds, clocks, sample logs), so the files change only when packages/core or its data change.
 * Files: heuristic.json (scoreHeuristic), templates.json (buildTemplateExplanation), planner.json (planRoutine),
 * assigned.json (buildAssignedRoutine), adherence.json (computeAdherence, UTC and other time zones).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  AssessmentType,
  CameraView,
  ErrorTagId,
  FeatureSet,
  MetricId,
  MetricUnit,
  MetricValue,
  MovementTag,
  PlannerInput,
  RiskResult,
  RoutineLog,
  Side,
  TrackingSummary,
} from '../../../../../packages/core/src/types';
import { ERROR_TAGS_VERSION, THRESHOLDS_VERSION, buildTemplateExplanation, getThresholds, scoreHeuristic } from '../../../../../packages/core/src/risk/index';
import {
  PLANNER_RULES_VERSION,
  RoutineInputError,
  buildAssignedRoutine,
  computeAdherence,
  getLibraryVersion,
  listExercises,
  planRoutine,
} from '../../../../../packages/core/src/exercises/index';
import { hashSeed, mulberry32 } from '../../../../../packages/core/src/util/random';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(HERE, '..', '..', '..', '..', '..', 'packages', 'core', 'fixtures');
const WRITE = process.env.MG_WRITE_PARITY === '1';
const NOW = '2026-12-15T08:30:00.000Z';
const DAY_MS = 86_400_000;
const TYPES: AssessmentType[] = ['jump_landing', 'squat', 'single_leg_squat', 'running'];
const TAG_IDS: ErrorTagId[] = [
  'knee_valgus', 'stiff_landing', 'slow_stabilization', 'trunk_lean', 'asymmetry', 'limited_range',
  'form_drift', 'inconsistent_movement', 'pelvic_drop', 'overstride', 'low_cadence', 'vertical_oscillation',
];
const META = {
  generator: 'services/api/tests/data/planner/generate.test.ts',
  note: 'Generated from packages/core (TypeScript). Do not edit by hand; regenerate with MG_WRITE_PARITY=1.',
  thresholdsVersion: THRESHOLDS_VERSION,
  errorTagsVersion: ERROR_TAGS_VERSION,
  libraryVersion: getLibraryVersion(),
  plannerRulesVersion: PLANNER_RULES_VERSION,
};

type Json = unknown;
type Rng = () => number;

// ── Output ──────────────────────────────────────────────────────────────────────────────────────────

/** One case per line, so a change in the TypeScript implementation shows as a readable diff. */
function fileText(cases: Json[], extra: Record<string, Json> = {}): string {
  const head = [`"meta": ${JSON.stringify(META)}`];
  for (const [key, value] of Object.entries(extra)) {
    const entries = Object.entries(value as Record<string, Json>).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`);
    head.push(`${JSON.stringify(key)}: {\n${entries.join(',\n')}\n}`);
  }
  return `{\n${head.join(',\n')},\n"cases": [\n${cases.map((c) => JSON.stringify(c)).join(',\n')}\n]\n}\n`;
}

function emit(name: string, text: string): void {
  const path = join(HERE, name);
  if (WRITE) writeFileSync(path, text);
  const stored = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  expect(stored === text, `${name} is out of date: run MG_WRITE_PARITY=1 npx vitest run --root services/api/tests/data/planner`).toBe(true);
}

function errorOf(run: () => Json): Json {
  try {
    return run();
  } catch (e) {
    if (e instanceof RoutineInputError) return { error: e.code };
    throw e;
  }
}

const pick = <T,>(rng: Rng, items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
const round4 = (v: number) => Number(v.toFixed(4));

// ── Features ────────────────────────────────────────────────────────────────────────────────────────

const FIXTURE_NAMES = readdirSync(FIXTURES)
  .filter((f) => f.endsWith('.expected.json'))
  .map((f) => f.replace('.expected.json', ''))
  .sort();

/**
 * The parity fixture as a FeatureSet: its expected metrics and tracking (the scoring inputs, ANALYSIS_SPEC §14). The
 * file does not store the analysis `failure`; it is rebuilt with the analysis rule (analysis/features.ts): no valid
 * reps → `no_valid_reps`. services/api/tests/test_parity_risk.py builds the same FeatureSet.
 */
function fixtureFeatures(name: string): FeatureSet {
  const expected = JSON.parse(readFileSync(join(FIXTURES, `${name}.expected.json`), 'utf8'));
  const submission = JSON.parse(readFileSync(join(FIXTURES, `${name}.submission.json`), 'utf8'));
  const features: FeatureSet = {
    analysisVersion: expected.meta.analysisVersion,
    assessmentType: submission.type,
    view: submission.view,
    metrics: expected.metrics,
    reps: expected.reps ?? [],
    tracking: expected.tracking,
    scale: null,
  };
  if (expected.tracking.validReps === 0) features.failure = { reason: 'no_valid_reps', message: 'No complete repetitions were detected in this recording.' };
  return features;
}

const tracking = (over: Partial<TrackingSummary> = {}): TrackingSummary => ({
  frameCount: 300, durationMs: 10000, validFrameRatio: 1, meanVisibility: 0.95, lowerLimbVisibility: 0.95, longestGapMs: 0, jitter: 0.01,
  detectedView: 'frontal', viewScore: 1, validReps: 3, requiredReps: 3, confidence: 0.9, confidenceLevel: 'high', ...over,
});

const viewOf = (type: AssessmentType): CameraView => (type === 'running' ? 'sagittal' : 'frontal');

function features(type: AssessmentType, metrics: unknown[], over: Partial<TrackingSummary> = {}, extra: Record<string, Json> = {}): FeatureSet {
  const view = (extra.view as CameraView | undefined) ?? viewOf(type);
  return {
    analysisVersion: 'analysis-v2', assessmentType: type, view, metrics: metrics as MetricValue[], reps: [],
    tracking: tracking({ detectedView: view, ...over }), scale: null, ...extra,
  } as FeatureSet;
}

const M = (id: string, value: unknown, unit: string, side?: Side): MetricValue =>
  ({ id, value, unit, ...(side ? { side } : {}) }) as unknown as MetricValue;

/** Units of the scoring metrics, and which are per side (two values) or carry one direction, as the analysis reports them. */
const UNITS = new Map<string, MetricUnit>(
  Object.entries({
    knee_in_angle_peak: 'deg', knee_ankle_separation_ratio: 'ratio', knee_flexion_excursion: 'deg', knee_flexion_initial_contact: 'deg',
    time_to_stabilize: 's', trunk_lateral_lean_peak: 'deg', trunk_forward_lean_peak: 'deg', knee_in_angle_asymmetry: 'deg',
    knee_flexion_asymmetry: 'deg', landing_contact_asymmetry: 's', lateral_weight_shift: 'hw', squat_depth: 'll', form_drift_knee_in: 'deg',
    form_drift_depth: 'll', movement_consistency: 'percent', pelvic_drop_peak: 'deg', overstride: 'll', cadence: 'spm',
    vertical_oscillation: 'll', trunk_forward_lean_mean: 'deg', step_time_asymmetry: 'percent', form_drift_overstride: 'll',
  }) as [string, MetricUnit][],
);
const PER_SIDE: Record<AssessmentType, string[]> = {
  jump_landing: ['knee_in_angle_peak', 'knee_flexion_initial_contact', 'knee_flexion_excursion'],
  squat: ['knee_in_angle_peak'],
  single_leg_squat: ['knee_in_angle_peak', 'pelvic_drop_peak'],
  running: ['overstride'],
};
const DIRECTION = new Set(['lateral_weight_shift']);

/** Random scoring inputs around each threshold: values below, inside and above the concern range, some missing. */
function randomFeatures(rng: Rng, index: number): FeatureSet {
  const type = TYPES[index % TYPES.length]!;
  const view = viewOf(type);
  const metrics: MetricValue[] = [];
  const thresholds = getThresholds().filter((t) => t.types.includes(type));
  for (const id of [...new Set(thresholds.map((t) => t.metricId))]) {
    if (rng() < 0.1) continue;
    const t = thresholds.find((x) => x.metricId === id)!;
    const lo = Math.min(t.concernStart, t.concernFull), hi = Math.max(t.concernStart, t.concernFull), span = hi - lo;
    const draw = () => (rng() < 0.12 ? null : round4(lo - 0.6 * span + rng() * 2.2 * span));
    const unit = UNITS.get(id) ?? 'ratio';
    if (PER_SIDE[type].includes(id)) metrics.push(M(id, draw(), unit, 'left'), M(id, draw(), unit, 'right'));
    else metrics.push(M(id, draw(), unit, DIRECTION.has(id) ? pick(rng, ['left', 'right'] as const) : undefined));
  }
  if (rng() < 0.3) metrics.push(M('form_drift_trunk', round4(rng() * 6 - 1), 'deg'));
  const r = rng();
  const detectedView = r < 0.85 ? view : r < 0.95 ? 'ambiguous' : view === 'frontal' ? 'sagittal' : 'frontal';
  const c = rng();
  const level = c < 0.8 ? 'high' : c < 0.9 ? 'medium' : 'low';
  const confidence = round4(level === 'high' ? 0.8 + rng() * 0.2 : level === 'medium' ? 0.6 + rng() * 0.2 : rng() * 0.6);
  const extra: Record<string, Json> = rng() < 0.04 ? { failure: { reason: pick(rng, ['no_valid_reps', 'insufficient_tracking'] as const), message: 'Analysis failed.' } } : {};
  return features(type, metrics, { detectedView, confidence, confidenceLevel: level }, extra);
}

// ── Heuristic and templates ─────────────────────────────────────────────────────────────────────────

const JUMP_METRICS = [
  M('knee_in_angle_peak', 4, 'deg', 'left'), M('knee_in_angle_peak', 17, 'deg', 'right'),
  M('knee_flexion_excursion', 50, 'deg', 'left'), M('knee_flexion_excursion', 28, 'deg', 'right'),
  M('time_to_stabilize', 0.5, 's'), M('landing_contact_asymmetry', 0.01, 's'),
];

const SQUAT_ALL = [
  M('knee_in_angle_peak', 15, 'deg', 'left'), M('knee_in_angle_peak', 13, 'deg', 'right'), M('knee_ankle_separation_ratio', 0.6, 'ratio'),
  M('knee_in_angle_asymmetry', 10, 'deg'), M('knee_flexion_asymmetry', 7, 'deg'), M('lateral_weight_shift', 0.2, 'hw', 'right'),
  M('squat_depth', 0.1, 'll'), M('form_drift_knee_in', 9, 'deg'), M('form_drift_depth', 0.2, 'll'), M('movement_consistency', 40, 'percent'),
  M('trunk_lateral_lean_peak', 13, 'deg'), M('trunk_forward_lean_peak', 70, 'deg'), M('form_drift_trunk', 3, 'deg'),
];

/** Three squat metrics at the same concern c: score ≈ 100·c (for category boundaries and half-up rounding). */
const squatAt = (score: number) => [
  M('knee_in_angle_peak', 6 + (10 * score) / 100, 'deg', 'left'), M('knee_in_angle_peak', 6, 'deg', 'right'),
  M('knee_ankle_separation_ratio', 0.9 - (0.25 * score) / 100, 'ratio'), M('trunk_lateral_lean_peak', 5 + (7 * score) / 100, 'deg'),
];

function heuristicInputs(): { name: string; features: FeatureSet }[] {
  const cases: { name: string; features: FeatureSet }[] = [
    { name: 'jump_worse_side', features: features('jump_landing', JUMP_METRICS) },
    { name: 'jump_low_confidence', features: features('jump_landing', JUMP_METRICS, { confidence: 0.4, confidenceLevel: 'low' }) },
    { name: 'jump_too_few_metrics', features: features('jump_landing', JUMP_METRICS.slice(0, 2)) },
    { name: 'jump_view_mismatch', features: features('jump_landing', JUMP_METRICS, { detectedView: 'sagittal' }) },
    { name: 'jump_ambiguous_view_scores', features: features('jump_landing', JUMP_METRICS, { detectedView: 'ambiguous' }) },
    { name: 'running_view_mismatch', features: features('running', [M('cadence', 150, 'spm'), M('overstride', 0.3, 'll', 'left'), M('vertical_oscillation', 0.15, 'll')], { detectedView: 'frontal' }) },
    {
      name: 'failure_then_low_confidence_then_metrics',
      features: features('squat', [], { confidence: 0.2, confidenceLevel: 'low' }, { failure: { reason: 'no_valid_reps', message: 'No reps.' } }),
    },
    {
      name: 'failure_reason_repeated',
      features: features('squat', SQUAT_ALL, { confidence: 0.2, confidenceLevel: 'low' }, { failure: { reason: 'low_confidence', message: 'Low.' } }),
    },
    { name: 'failure_without_reason', features: features('squat', SQUAT_ALL, {}, { failure: {} }) },
    { name: 'tracking_missing', features: { ...features('squat', SQUAT_ALL), tracking: undefined } as unknown as FeatureSet },
    { name: 'tracking_confidence_null', features: features('squat', SQUAT_ALL, { confidence: null } as unknown as Partial<TrackingSummary>) },
    { name: 'unknown_type', features: features('yoga' as AssessmentType, SQUAT_ALL) },
    {
      name: 'ignores_null_text_and_boolean_values',
      features: features('squat', [
        M('knee_in_angle_peak', null, 'deg', 'left'), M('knee_in_angle_peak', '12', 'deg', 'right'), M('knee_ankle_separation_ratio', true, 'ratio'),
        M('squat_depth', 0.2, 'll'), M('trunk_lateral_lean_peak', 8, 'deg'), M('movement_consistency', 70, 'percent'),
      ]),
    },
    { name: 'squat_every_tag_merged_and_tied', features: features('squat', SQUAT_ALL) },
    {
      name: 'single_leg_both_sides',
      features: features('single_leg_squat', [
        M('knee_in_angle_peak', 16, 'deg', 'left'), M('knee_in_angle_peak', 14, 'deg', 'right'), M('pelvic_drop_peak', 9, 'deg', 'left'),
        M('pelvic_drop_peak', 11, 'deg', 'right'), M('trunk_lateral_lean_peak', 12, 'deg'), M('knee_flexion_asymmetry', 15, 'deg'),
      ]),
    },
    {
      name: 'running_all',
      features: features('running', [
        M('overstride', 0.3, 'll', 'left'), M('overstride', 0.25, 'll', 'right'), M('cadence', 150, 'spm'), M('vertical_oscillation', 0.14, 'll'),
        M('trunk_forward_lean_mean', 20, 'deg'), M('step_time_asymmetry', 12, 'percent'), M('form_drift_overstride', 0.08, 'll'),
      ]),
    },
  ];
  for (const score of [0, 34, 34.5, 35, 49.5, 64, 64.5, 65, 99.5, 100]) cases.push({ name: `squat_score_${score}`, features: features('squat', squatAt(score)) });
  const rng = mulberry32(hashSeed('heuristic-random'));
  for (let i = 0; i < 60; i++) cases.push({ name: `random_${i}`, features: randomFeatures(rng, i) });
  return cases;
}

/** A model-style risk (tags without metric ids) to cover every observation template with and without a side. */
function modelRisk(tags: MovementTag[]): RiskResult {
  return {
    status: 'scored', score: 52, category: 'moderate', confidence: 0.8, confidenceLevel: 'high', tags, source: 'model', modelVersion: 'model-test',
    limitations: ['Model limitations.'],
  };
}

const FORMAT_METRICS = [
  M('knee_in_angle_peak', 14.5, 'deg', 'left'), M('knee_ankle_separation_ratio', 0.125, 'ratio'), M('time_to_stabilize', 2.675, 's'),
  M('movement_consistency', 72.5, 'percent'), M('cadence', 168.5, 'spm'), M('trunk_lateral_lean_peak', -0.2, 'deg'),
  M('form_drift_depth', -0.004, 'll'), M('lateral_weight_shift', 0.015, 'hw', 'right'), M('knee_flexion_excursion', 40, 'deg', 'right'),
  M('overstride', null, 'll', 'left'), M('pelvic_drop_peak', 7.5, 'deg'), M('vertical_oscillation', 1.005, 'tl_per_s2'),
  M('step_time_asymmetry', 3.14159, 'xyz'), M('squat_depth', 1e21, 'll'), M('knee_flexion_initial_contact', -2.5, 'deg', 'left'),
  { id: 'form_drift_knee_in', unit: 'deg' } as unknown as MetricValue, M('knee_flexion_asymmetry', 123456789.125, 'deg'),
  M('knee_medial_offset', 0.31, 'ratio', 'left'), M('knee_medial_offset', 0.12, 'ratio', 'right'),
];

const FORMAT_TAGS = [
  { id: 'knee_valgus', side: 'left', severity: 0.9, metricIds: ['knee_in_angle_peak'] },
  { id: 'knee_valgus', severity: 0.9, metricIds: ['knee_ankle_separation_ratio'] },
  { id: 'slow_stabilization', severity: 0.8, metricIds: ['time_to_stabilize'] },
  { id: 'inconsistent_movement', severity: 0.8, metricIds: ['movement_consistency'] },
  { id: 'low_cadence', severity: 0.8, metricIds: ['cadence'] },
  { id: 'trunk_lean', severity: 0.7, metricIds: ['trunk_lateral_lean_peak'] },
  { id: 'form_drift', severity: 0.7, metricIds: ['form_drift_depth'] },
  { id: 'asymmetry', side: 'right', severity: 0.7, metricIds: ['lateral_weight_shift'] },
  { id: 'stiff_landing', side: 'left', severity: 0.6, metricIds: ['knee_flexion_excursion'] },
  { id: 'overstride', severity: 0.6, metricIds: ['overstride', 'cadence'] },
  { id: 'pelvic_drop', side: 'left', severity: 0.6, metricIds: ['pelvic_drop_peak'] },
  { id: 'vertical_oscillation', severity: 0.6, metricIds: ['vertical_oscillation'] },
  { id: 'asymmetry', severity: 0.55, metricIds: ['step_time_asymmetry'] },
  { id: 'limited_range', severity: 0.55, metricIds: ['squat_depth'] },
  { id: 'stiff_landing', side: 'left', severity: 0.55, metricIds: ['knee_flexion_initial_contact'] },
  { id: 'form_drift', severity: 0.5, metricIds: ['form_drift_knee_in'] },
  { id: 'asymmetry', severity: 0.5, metricIds: ['knee_flexion_asymmetry'] },
  { id: 'knee_valgus', severity: 0.5, metricIds: ['knee_medial_offset'] },
  { id: 'knee_valgus', side: 'right', severity: 0.5, metricIds: ['not_measured_here', 'knee_medial_offset'] },
] as unknown as MovementTag[];

function retake(reasons: string[], over: Partial<RiskResult> = {}): RiskResult {
  return {
    status: 'retake_required', confidence: 0.3, confidenceLevel: 'low', tags: [], source: 'heuristic-dev', modelVersion: THRESHOLDS_VERSION,
    limitations: [], retakeReasons: reasons, ...over,
  } as RiskResult;
}

// ── Planner ─────────────────────────────────────────────────────────────────────────────────────────

const tag = (id: string, severity: unknown, side?: unknown): MovementTag =>
  ({ id, severity, metricIds: [], ...(side !== undefined ? { side } : {}) }) as unknown as MovementTag;

interface PlannerCase {
  name: string;
  input: Record<string, Json>;
}

function plannerInputs(fixtureTags: Map<string, MovementTag[]>): PlannerCase[] {
  const out: PlannerCase[] = [];
  const add = (name: string, input: Record<string, Json>) => out.push({ name, input: { now: NOW, ...input } });
  const levels = ['new', 'regular', 'competitive', null];
  for (const [name, tags] of fixtureTags) {
    for (const level of levels) {
      for (const pain of [false, true]) {
        add(`fixture_${name}_${level ?? 'no_level'}${pain ? '_pain' : ''}`, { tags, painReported: pain, experienceLevel: level, seed: `asm-${name}`, sourceAssessmentId: `asm-${name}` });
      }
    }
  }
  TAG_IDS.forEach((id, i) => {
    add(`single_${id}`, { tags: [tag(id, 0.7)], painReported: false, experienceLevel: 'new', seed: `single-${i}` });
    add(`single_${id}_left_regular`, { tags: [tag(id, 0.9, 'left')], painReported: false, experienceLevel: 'regular', seed: `single-l-${i}` });
    add(`single_${id}_both_competitive`, { tags: [tag(id, 0.9, 'left'), tag(id, 0.6, 'right')], painReported: false, experienceLevel: 'competitive', seed: `single-b-${i}` });
    add(`single_${id}_no_level`, { tags: [tag(id, 0.55, 'right')], painReported: false, seed: `single-n-${i}` });
  });
  TAG_IDS.forEach((a, i) => {
    TAG_IDS.slice(i + 1).forEach((b, j) => {
      add(`pair_${a}_${b}`, {
        tags: [tag(a, 0.5 + (i % 5) / 10), tag(b, 0.55 + (j % 4) / 10, j % 2 ? 'left' : undefined)],
        painReported: false, experienceLevel: levels[(i + j) % 3], targetSec: [360, 300, 480][(i + j) % 3], seed: `pair-${i}-${j}`,
      });
    });
  });
  for (let i = 0; i + 5 < TAG_IDS.length; i++) {
    for (const level of ['new', 'regular', 'competitive']) {
      add(`run6_${i}_${level}`, { tags: TAG_IDS.slice(i, i + 6).map((id, k) => tag(id, 1 - k * 0.1)), painReported: false, experienceLevel: level, seed: `run6-${i}` });
    }
  }
  const all = TAG_IDS.map((id, k) => tag(id, 1 - k * 0.05));
  add('all_tags_regular_with_unknown', { tags: [...all, tag('not_a_tag', 1)], painReported: false, experienceLevel: 'regular', seed: 'all' });
  add('all_tags_new', { tags: all, painReported: false, experienceLevel: 'new', seed: 'all' });
  const pair = [tag('knee_valgus', 0.9, 'left'), tag('stiff_landing', 0.6)];
  for (const targetSec of [120, 150, 240, 300, 330, 420, 480, 600, 900, 1200, 1800, 360.5, null]) {
    add(`target_${targetSec}`, { tags: pair, painReported: false, experienceLevel: 'regular', targetSec, seed: 'target' });
  }
  for (const targetSec of [120, 900, 1800]) add(`target_${targetSec}_no_tags`, { tags: [], painReported: false, targetSec, seed: 'target' });
  for (const targetSec of [119, 1801, 30, '360', true, -360]) add(`target_invalid_${String(targetSec)}`, { tags: pair, painReported: false, targetSec, seed: 'x' });
  add('target_invalid_but_pain_first', { tags: pair, painReported: true, targetSec: 30 });
  add('exclude_foundation', { tags: [], painReported: false, excludeExerciseIds: ['dead_bug'], seed: 'ex' });
  add('exclude_snap_down_beginner', { tags: [tag('stiff_landing', 0.9), tag('knee_valgus', 0.8, 'right'), tag('asymmetry', 0.7)], painReported: false, experienceLevel: 'new', excludeExerciseIds: ['snap_down_soft_landing'], seed: 'ex' });
  add('exclude_snap_down_regular', { tags: [tag('stiff_landing', 0.9), tag('knee_valgus', 0.8, 'right'), tag('asymmetry', 0.7)], painReported: false, experienceLevel: 'regular', excludeExerciseIds: ['snap_down_soft_landing'], seed: 'ex' });
  add('exclude_warm_up_is_ignored', { tags: [tag('overstride', 0.9)], painReported: false, excludeExerciseIds: ['marching_warm_up'], seed: 'ex' });
  add('exclude_everything_else', { tags: [tag('knee_valgus', 0.9)], painReported: false, excludeExerciseIds: listExercises().map((e) => e.id).filter((id) => id !== 'marching_warm_up'), seed: 'ex' });
  add('exclude_not_a_list', { tags: [], painReported: false, excludeExerciseIds: 'dead_bug', seed: 'ex' });
  add('exclude_mixed_values', { tags: [tag('knee_valgus', 0.9)], painReported: false, excludeExerciseIds: ['clamshell', 5, null, { id: 'x' }], seed: 'ex' });
  add('clean_duplicates_keep_max', { tags: [tag('trunk_lean', 0.6), tag('trunk_lean', 0.9), tag('trunk_lean', 0.7, 'left'), tag('trunk_lean', 0.95, 'left')], painReported: false, seed: 'clean' });
  add('clean_severity_out_of_range', { tags: [tag('knee_valgus', 1.7, 'right'), tag('pelvic_drop', -0.4), tag('asymmetry', 0.99)], painReported: false, experienceLevel: 'regular', seed: 'clean' });
  add('clean_severity_not_numbers', { tags: [tag('knee_valgus', null), tag('trunk_lean', '0.9'), tag('overstride', true), tag('form_drift', 0.1)], painReported: false, seed: 'clean' });
  add('clean_invalid_sides', { tags: [tag('knee_valgus', 0.8, 'both'), tag('knee_valgus', 0.7, 'LEFT'), tag('knee_valgus', 0.6, null), tag('stiff_landing', 0.6, 'right')], painReported: false, seed: 'clean' });
  add('clean_equal_severity_order', { tags: [tag('trunk_lean', 0.8, 'right'), tag('knee_valgus', 0.8, 'right'), tag('trunk_lean', 0.8), tag('knee_valgus', 0.8, 'left'), tag('knee_valgus', 0.8)], painReported: false, experienceLevel: 'regular', seed: 'clean' });
  add('clean_non_objects', { tags: [null, 'knee_valgus', 5, [], { severity: 0.9 }, tag('limited_range', 0.8)], painReported: false, seed: 'clean' });
  add('tags_not_a_list', { tags: null, painReported: false, seed: 'clean' });
  add('tags_an_object', { tags: { id: 'knee_valgus', severity: 0.9 }, painReported: false, seed: 'clean' });
  add('level_unknown_allows_all', { tags: [tag('stiff_landing', 0.9)], painReported: false, experienceLevel: 'expert', excludeExerciseIds: ['snap_down_soft_landing'], seed: 'lvl' });
  add('level_empty_allows_all', { tags: [tag('stiff_landing', 0.9)], painReported: false, experienceLevel: '', excludeExerciseIds: ['snap_down_soft_landing'], seed: 'lvl' });
  for (const seed of ['', 'a-1', 'séance-✓-𝄞', '\ud800lone', 'x'.repeat(300)]) add(`seed_${hashSeed(seed)}`, { tags: pair, painReported: false, seed });
  add('seed_missing_random_id', { tags: pair, painReported: false });
  add('seed_null_random_id', { tags: [], painReported: false, seed: null, sourceAssessmentId: null });
  add('now_with_milliseconds', { tags: pair, painReported: false, seed: 'now', now: '2027-01-01T00:00:00.123Z' });
  add('source_assessment_id_kept', { tags: pair, painReported: false, seed: 'src', sourceAssessmentId: 'asm-123' });
  return out;
}

function runPlanner(input: Record<string, Json>): Json {
  const now = new Date(input.now as string);
  const plannerInput = { ...input, now: () => now } as unknown as PlannerInput;
  if (input.seed === null) delete (plannerInput as { seed?: unknown }).seed;
  if (input.sourceAssessmentId === null) delete (plannerInput as { sourceAssessmentId?: unknown }).sourceAssessmentId;
  return errorOf(() => {
    const result = planRoutine(plannerInput);
    if (result.plan && (input.seed === undefined || input.seed === null)) return { ...result, plan: { ...result.plan, id: null } };
    return result;
  });
}

// ── Clinician-assigned routines ─────────────────────────────────────────────────────────────────────

function assignedInputs(): { name: string; input: Record<string, Json> }[] {
  const ids = listExercises().map((e) => e.id);
  const out: { name: string; input: Record<string, Json> }[] = [];
  const add = (name: string, input: Record<string, Json>) => out.push({ name, input: { now: NOW, id: `assigned-${out.length}`, ...input } });
  add('two_with_note', { exerciseIds: ['clamshell', 'glute_bridge'], note: '  Twice a day.  ' });
  ids.forEach((id) => add(`one_${id}`, { exerciseIds: [id] }));
  add('eight_with_warm_up', { exerciseIds: ids.slice(0, 8) });
  add('eight_reversed', { exerciseIds: ids.slice(-8).reverse(), note: 'Keep it slow.\nStop if it hurts.' });
  add('note_blank', { exerciseIds: ['calf_raise'], note: '   ' });
  add('note_null', { exerciseIds: ['calf_raise'], note: null });
  add('note_not_text', { exerciseIds: ['calf_raise'], note: 42 });
  add('note_js_whitespace_trimmed', { exerciseIds: ['calf_raise'], note: '\ufeff\u00a0\u2003 Easy pace. \u3000\n' });
  add('note_500', { exerciseIds: ['calf_raise'], note: 'x'.repeat(500) });
  add('note_501', { exerciseIds: ['calf_raise'], note: 'x'.repeat(501) });
  add('note_250_emoji_is_500_units', { exerciseIds: ['calf_raise'], note: '🙂'.repeat(250) });
  add('note_251_emoji_is_too_long', { exerciseIds: ['calf_raise'], note: '🙂'.repeat(251) });
  add('empty', { exerciseIds: [] });
  add('not_a_list', { exerciseIds: 'clamshell' });
  add('too_many', { exerciseIds: ids.slice(0, 9) });
  add('too_many_beats_duplicates', { exerciseIds: Array(9).fill('clamshell') });
  add('duplicate', { exerciseIds: ['clamshell', 'clamshell'] });
  add('duplicate_beats_unknown', { exerciseIds: ['made_up', 'made_up'] });
  add('unknown', { exerciseIds: ['clamshell', 'made_up_stretch'] });
  add('unknown_not_text', { exerciseIds: [5] });
  add('unknown_beats_long_note', { exerciseIds: ['made_up'], note: 'x'.repeat(600) });
  add('no_id_random', { exerciseIds: ['dead_bug'], id: null });
  return out;
}

function runAssigned(input: Record<string, Json>): Json {
  const now = new Date(input.now as string);
  const opts: { note?: string; now: () => Date; id?: string } = { now: () => now };
  if (input.note !== undefined) opts.note = input.note as string;
  if (input.id !== null && input.id !== undefined) opts.id = input.id as string;
  return errorOf(() => {
    const plan = buildAssignedRoutine(input.exerciseIds as string[], opts);
    return input.id === null ? { ...plan, id: null } : plan;
  });
}

// ── Adherence ───────────────────────────────────────────────────────────────────────────────────────

const pad = (n: number, w = 2) => String(Math.abs(n)).padStart(w, '0');

/** ISO text of an instant in a fixed offset (minutes east of UTC), with or without the colon. */
function atOffset(ms: number, offsetMin: number, colon = true): string {
  const d = new Date(ms + offsetMin * 60_000);
  const sign = offsetMin < 0 ? '-' : '+';
  const off = `${sign}${pad(Math.trunc(Math.abs(offsetMin) / 60))}${colon ? ':' : ''}${pad(Math.abs(offsetMin) % 60)}`;
  return `${d.toISOString().slice(0, 19)}${off}`;
}

/** Sample logs: 0-3 per day at random times and statuses, in the timestamp forms both runtimes read the same way. */
function sampleLogs(seed: string, firstDay: string, numDays: number, completedOnly = false): Json[] {
  const rng = mulberry32(hashSeed(seed));
  const start = Date.parse(`${firstDay}T00:00:00Z`);
  const logs: Json[] = [];
  for (let d = 0; d < numDays; d++) {
    const u = rng();
    const count = completedOnly ? 1 : u < 0.25 ? 0 : u < 0.65 ? 1 : u < 0.9 ? 2 : 3;
    for (let k = 0; k < count; k++) {
      const ms = start + d * DAY_MS + Math.floor(rng() * DAY_MS);
      const status = completedOnly ? 'completed' : pick(rng, ['completed', 'completed', 'completed', 'partial', 'partial', 'skipped'] as const);
      const form = Math.floor(rng() * 7);
      const iso = new Date(ms).toISOString();
      const startedAt =
        form === 0 ? iso
          : form === 1 ? `${iso.slice(0, 19)}Z`
            : form === 2 ? atOffset(ms, pick(rng, [330, -480, 840, -720, 0, 345, -210, 765]))
              : form === 3 ? atOffset(ms, pick(rng, [330, -300, 60]), false)
                : form === 4 ? `${iso.slice(0, 19)}.${String(Math.floor(rng() * 1e6)).padStart(6, '0')}Z`
                  : form === 5 ? `${iso.slice(0, 10)} ${iso.slice(11, 19)}Z`
                    : iso;
      logs.push({ startedAt, status });
    }
  }
  return logs;
}

const ODD_LOGS: Json[] = [
  { startedAt: 'not a date', status: 'completed' }, { startedAt: '', status: 'completed' }, { startedAt: 12345, status: 'completed' },
  { startedAt: null, status: 'completed' }, { status: 'completed' }, null, 'x', [], { startedAt: '2026-04-02T10:00:00Z', status: 'done' },
  { startedAt: '2026-04-03T10:00:00Z' }, { startedAt: '2026-04-04', status: 'partial' }, { startedAt: '2026-05', status: 'completed' },
];

const LOG_SETS: Record<string, Json[]> = {
  spring: [...sampleLogs('spring', '2026-02-20', 75), ...ODD_LOGS],
  autumn: sampleLogs('autumn', '2026-09-20', 62),
  year_end: [...sampleLogs('year-end', '2026-12-01', 42), ...sampleLogs('leap', '2028-02-20', 14)],
  streak: sampleLogs('streak', '2026-10-15', 40, true),
};

const ZONES: (string | null)[] = [
  null, 'UTC', '', 'America/Los_Angeles', 'America/New_York', 'America/St_Johns', 'America/Sao_Paulo', 'Europe/London', 'Europe/Berlin',
  'Asia/Kolkata', 'Asia/Kathmandu', 'Asia/Tokyo', 'Australia/Lord_Howe', 'Australia/Sydney', 'Pacific/Chatham', 'Pacific/Kiritimati',
  'Pacific/Pago_Pago', 'america/los_angeles', 'ASIA/KOLKATA', 'Asia/Calcutta', 'US/Pacific', 'Etc/GMT+12', 'Etc/UTC', '+05:30', '-0800',
  '+14', '\u221203:30', '+24:00', '+5:30', 'Not/A_Zone', 'Factory',
];

/** Zones for every clock after the first of each log set (the first runs the whole list). */
const CORE_ZONES: (string | null)[] = [
  null, 'America/Los_Angeles', 'America/New_York', 'Europe/Berlin', 'Asia/Kolkata', 'Asia/Kathmandu', 'Australia/Lord_Howe',
  'Pacific/Chatham', 'Pacific/Kiritimati', 'Pacific/Pago_Pago', 'america/los_angeles', '+05:30', 'Not/A_Zone',
];

const NOWS: Record<string, string[]> = {
  spring: ['2026-03-08T09:30:00Z', '2026-03-29T00:45:00Z', '2026-04-05T15:20:00Z', '2026-05-05T23:30:00Z'],
  autumn: ['2026-10-04T13:00:00Z', '2026-10-25T00:30:00Z', '2026-11-01T07:30:00Z', '2026-11-20T11:00:00Z'],
  year_end: ['2027-01-01T10:00:00Z', '2026-12-31T23:59:59.999Z', '2028-03-01T09:00:00Z'],
  streak: ['2026-11-23T12:00:00Z', '2026-11-24T00:30:00Z'],
};

/** Whether the case needs IANA zone data in the runtime (an offset, UTC or an unknown name does not). */
function needsZoneData(timeZone: unknown): boolean {
  if (typeof timeZone !== 'string' || !timeZone || timeZone === 'UTC') return false;
  if (/^[+\-\u2212]\d{2}(:?\d{2})?$/.test(timeZone)) return false;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone }).resolvedOptions().timeZone !== 'UTC';
  } catch {
    return false;
  }
}

function adherenceInputs(): { name: string; input: Record<string, Json> }[] {
  const out: { name: string; input: Record<string, Json> }[] = [];
  const daysCycle = [7, 28, 1, 14];
  let n = 0;
  for (const [set, nows] of Object.entries(NOWS)) {
    nows.forEach((now, i) => {
      for (const timeZone of i === 0 ? ZONES : CORE_ZONES) {
        const days = daysCycle[n++ % daysCycle.length]!;
        out.push({ name: `${set}_${i}_${timeZone ?? 'none'}_${days}d`, input: { logSet: set, days, now, timeZone } });
      }
    });
  }
  for (const days of [366, 90, 60]) out.push({ name: `spring_${days}d_kolkata`, input: { logSet: 'spring', days, now: '2026-05-05T23:30:00Z', timeZone: 'Asia/Kolkata' } });
  out.push({ name: 'streak_60d_utc', input: { logSet: 'streak', days: 60, now: '2026-11-23T12:00:00Z' } });
  for (const days of [0, 367, 2.5, true, '28', null, -1]) out.push({ name: `invalid_days_${String(days)}`, input: { logSet: 'streak', days, now: '2026-11-23T12:00:00Z' } });
  // The packages/core unit-test scenarios, inline.
  const inline = (name: string, logs: Json[], days: number, now: string, timeZone?: string) =>
    out.push({ name, input: { logs, days, now, ...(timeZone !== undefined ? { timeZone } : {}) } });
  const log = (startedAt: string, status = 'completed') => ({ startedAt, status });
  inline('utc_month_boundary', [log('2026-02-27T23:59:59Z'), log('2026-02-28T10:00:00Z', 'partial'), log('2026-03-01T00:00:01Z'), log('2026-02-26T08:00:00Z', 'skipped')], 5, '2026-03-01T05:00:00Z');
  inline('utc_not_local', [log('2026-12-14T23:30:00-05:00')], 2, '2026-12-15T12:00:00Z');
  inline('los_angeles_utc', [log('2026-12-14T18:00:00-08:00'), log('2026-12-15T08:00:00-08:00')], 2, '2026-12-15T17:00:00Z');
  inline('los_angeles_local', [log('2026-12-14T18:00:00-08:00'), log('2026-12-15T08:00:00-08:00')], 2, '2026-12-15T17:00:00Z', 'America/Los_Angeles');
  inline('kolkata_after_midnight', [log('2026-12-16T00:30:00+05:30')], 2, '2026-12-16T04:30:00Z', 'Asia/Kolkata');
  inline('new_york_dst_end', [log('2026-10-31T21:00:00-04:00'), log('2026-11-01T21:00:00-05:00'), log('2026-11-02T07:00:00-05:00')], 3, '2026-11-02T17:00:00Z', 'America/New_York');
  inline('berlin_month_end', [log('2026-03-31T23:30:00+02:00'), log('2026-04-01T00:15:00+02:00', 'partial')], 2, '2026-04-01T10:00:00Z', 'Europe/Berlin');
  inline('unknown_zone_is_utc', [log('2026-12-14T23:30:00-05:00')], 2, '2026-12-15T12:00:00Z', 'Not/A_Zone');
  inline('streak_beyond_window_leap_day', ['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02'].map((d) => log(`${d}T07:00:00Z`)), 3, '2028-03-02T21:00:00Z');
  inline('streak_new_year', [log('2026-12-30T09:00:00Z'), log('2026-12-31T09:00:00Z'), log('2027-01-01T09:00:00Z')], 28, '2027-01-01T10:00:00Z');
  inline('one_per_day_and_partial_breaks', [log('2026-12-15T08:00:00Z'), log('2026-12-15T17:00:00Z'), log('2026-12-14T08:00:00Z', 'partial'), log('2026-12-13T08:00:00Z')], 7, '2026-12-15T18:00:00Z');
  inline('nothing_today_no_streak', [log('2026-12-14T08:00:00Z'), log('2026-12-13T08:00:00Z')], 7, '2026-12-15T18:00:00Z');
  inline('future_and_unparseable_ignored', [log('not a date'), log('2026-12-16T01:00:00Z'), log('2026-12-15T09:00:00Z')], 1, '2026-12-15T10:00:00Z');
  inline('future_in_utc_but_today_locally', [log('2026-12-16T01:00:00Z')], 1, '2026-12-15T20:00:00Z', 'Asia/Tokyo');
  inline('no_logs', [], 28, '2026-12-15T10:00:00Z');
  out.push({ name: 'logs_not_a_list', input: { logs: { startedAt: '2026-12-15T09:00:00Z', status: 'completed' }, days: 3, now: '2026-12-15T10:00:00Z' } });
  return out;
}

function runAdherence(input: Record<string, Json>): Json {
  const logs = (input.logSet !== undefined ? LOG_SETS[input.logSet as string] : input.logs) as RoutineLog[];
  return errorOf(() => computeAdherence(logs, input.days as number, new Date(input.now as string), (input.timeZone ?? undefined) as string | undefined));
}

// ── Files ───────────────────────────────────────────────────────────────────────────────────────────

describe('TypeScript oracle for the Python API', () => {
  const fixtureRisk = new Map<string, RiskResult>();
  for (const name of FIXTURE_NAMES) fixtureRisk.set(name, scoreHeuristic(fixtureFeatures(name)));
  const heuristic = heuristicInputs().map((c) => ({ ...c, expected: scoreHeuristic(c.features) }));

  it('heuristic.json', () => {
    const cases: Json[] = [
      ...FIXTURE_NAMES.map((name) => ({ name: `fixture_${name}`, fixture: name, expected: fixtureRisk.get(name) })),
      ...heuristic,
    ];
    emit('heuristic.json', fileText(cases));
  });

  it('templates.json', () => {
    const cases: Json[] = [];
    const add = (name: string, f: FeatureSet | { fixture: string }, risk: RiskResult, painReported: unknown, retestWeeks?: unknown) => {
      const featureSet = 'fixture' in f ? fixtureFeatures(f.fixture) : f;
      const opts = { painReported, ...(retestWeeks !== undefined ? { retestWeeks } : {}) } as { painReported: boolean; retestWeeks?: number };
      cases.push({
        name,
        ...('fixture' in f ? { fixture: f.fixture } : { features: f }),
        risk,
        painReported,
        ...(retestWeeks !== undefined ? { retestWeeks } : {}),
        expected: buildTemplateExplanation(featureSet, risk, opts),
      });
    };
    for (const name of FIXTURE_NAMES) {
      for (const pain of [false, true]) add(`fixture_${name}${pain ? '_pain' : ''}`, { fixture: name }, fixtureRisk.get(name)!, pain);
    }
    // Every heuristic.json case, by name (its features, and its TypeScript risk as the input).
    const weeks = [undefined, 6, 2.5, 2.4999, 0, -3, null, 52.5];
    heuristic.forEach((c, i) => {
      const painReported = i % 3 === 0, retestWeeks = weeks[i % weeks.length];
      const opts = { painReported, ...(retestWeeks !== undefined ? { retestWeeks } : {}) } as { painReported: boolean; retestWeeks?: number };
      cases.push({
        name: `heuristic_${c.name}`,
        heuristicCase: c.name,
        painReported,
        ...(retestWeeks !== undefined ? { retestWeeks } : {}),
        expected: buildTemplateExplanation(c.features, c.expected, opts),
      });
    });
    const squat = features('squat', FORMAT_METRICS);
    add('formatting_and_value_choice', squat, modelRisk(FORMAT_TAGS), false);
    add('formatting_unknown_type', features('yoga' as AssessmentType, FORMAT_METRICS), modelRisk(FORMAT_TAGS), false);
    for (const type of TYPES) {
      add(`model_tags_no_values_${type}`, features(type, []), modelRisk(TAG_IDS.map((id, k) => tag(id, 0.9 - k * 0.01, k % 3 === 0 ? undefined : k % 3 === 1 ? 'left' : 'right'))), false);
      add(`model_tags_no_values_no_sides_${type}`, features(type, []), modelRisk(TAG_IDS.map((id) => tag(id, 0.7))), true);
    }
    for (const reason of ['low_confidence', 'insufficient_metrics', 'insufficient_tracking', 'no_valid_reps', 'view_mismatch']) {
      add(`retake_${reason}`, features('squat', []), retake([reason]), false);
    }
    add('retake_three_reasons', features('squat', []), retake(['no_valid_reps', 'view_mismatch', 'low_confidence']), false);
    add('retake_view_mismatch_side_on', features('running', []), retake(['view_mismatch']), false);
    add('retake_with_pain', features('jump_landing', []), retake(['low_confidence', 'insufficient_metrics']), true);
    add('retake_unknown_reason_and_none', features('squat', []), retake(['unexpected', 'no_valid_reps']), false);
    add('retake_without_reasons', features('squat', []), retake([], { retakeReasons: undefined }), false);
    add('unavailable', features('squat', SQUAT_ALL), { ...modelRisk([]), status: 'unavailable', score: undefined, category: undefined } as RiskResult, false);
    add('scored_without_score', features('squat', SQUAT_ALL), { ...modelRisk(FORMAT_TAGS.slice(0, 2)), score: undefined }, false);
    add('scored_without_category', features('squat', FORMAT_METRICS), { ...modelRisk(FORMAT_TAGS.slice(0, 2)), category: undefined }, true);
    add('scored_one_tag_pain', features('squat', FORMAT_METRICS), modelRisk(FORMAT_TAGS.slice(0, 1)), true, 8);
    add('scored_no_tags', features('running', []), modelRisk([]), false, 12);
    emit('templates.json', fileText(cases));
  });

  it('planner.json', () => {
    const tagsByFixture = new Map<string, MovementTag[]>();
    for (const [name, risk] of fixtureRisk) tagsByFixture.set(name, risk.tags);
    const cases = plannerInputs(tagsByFixture).map((c) => ({ ...c, expected: runPlanner(c.input) }));
    emit('planner.json', fileText(cases));
  });

  it('assigned.json', () => {
    const cases = assignedInputs().map((c) => ({ ...c, expected: runAssigned(c.input) }));
    emit('assigned.json', fileText(cases));
  });

  it('adherence.json', () => {
    const cases = adherenceInputs().map((c) => ({ ...c, needsZoneData: needsZoneData(c.input.timeZone), expected: runAdherence(c.input) }));
    emit('adherence.json', fileText(cases, { logSets: LOG_SETS }));
  });
});
