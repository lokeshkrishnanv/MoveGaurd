/** Progress view-model: series for the charts, baseline rows and reminders. Pure and unit-tested. */
import {
  ASSESSMENT_TYPES,
  METRIC_LAYOUT,
  compareToBaseline,
  formatMetricValue,
  metricLabel,
  type AssessmentRecord,
  type AssessmentSummary,
  type AssessmentType,
  type Baseline,
  type MetricId,
  type MetricReason,
  type MetricUnit,
} from '@moveguard/core';
import type { BaselineCompareItem, TrendPoint, TrendSeries } from '@moveguard/ui';
import { isRetake, isScored, newestFirst, oldestFirst, reassessmentFor, typeLabel, type ReassessmentState } from '../dashboard/records';

/** Records loaded per type for measurement trends (newest first). */
export const MAX_TREND_RECORDS = 30;

// ───────────────────────────── risk score trend ─────────────────────────────

export interface ScoreTrend {
  points: TrendPoint[];
  scoredCount: number;
  /** Retake records are listed in the history but never plotted */
  retakeCount: number;
  /** Completed assessments without a score (plotted as labelled gaps) */
  gapCount: number;
}

export function scoreTrend(summaries: readonly AssessmentSummary[], type: AssessmentType): ScoreTrend {
  const ofType = summaries.filter((s) => s.type === type).sort(oldestFirst);
  const points: TrendPoint[] = [];
  let scoredCount = 0;
  let retakeCount = 0;
  let gapCount = 0;
  for (const s of ofType) {
    if (isRetake(s)) {
      retakeCount += 1;
    } else if (isScored(s)) {
      scoredCount += 1;
      points.push({ date: s.createdAt, value: Math.round(s.risk.score as number) });
    } else {
      gapCount += 1;
      points.push({ date: s.createdAt, value: null, note: 'Score unavailable' });
    }
  }
  return { points, scoredCount, retakeCount, gapCount };
}

// ───────────────────────────── measurement trends ─────────────────────────────

export interface MetricOption {
  id: MetricId;
  unit: MetricUnit;
  sided: boolean;
  label: string;
}

const UNIT_AXIS: Record<MetricUnit, string> = {
  deg: 'Degrees',
  ratio: 'Ratio',
  percent: 'Percent',
  s: 'Seconds',
  spm: 'Steps per minute',
  tl_per_s2: 'Torso lengths per s²',
  ll: 'Leg lengths (LL)',
  hw: 'Hip widths (HW)',
};

export function unitAxisLabel(unit: MetricUnit): string {
  return UNIT_AXIS[unit] ?? '';
}

/** Short value with unit for chart labels: 14°, 0.45 s, 72%, 168 spm, 0.12 LL. */
export function compactMetricValue(value: number, unit: MetricUnit): string {
  switch (unit) {
    case 'll':
      return `${value.toFixed(2)} LL`;
    case 'hw':
      return `${value.toFixed(2)} HW`;
    case 'tl_per_s2':
      return value.toFixed(2);
    default:
      return formatMetricValue(value, unit);
  }
}

const REASON_TEXT: Record<MetricReason, string> = {
  insufficient_tracking: 'Not measured: body not tracked clearly',
  not_applicable_for_view: 'Not measured from this camera view',
  not_detected: 'Not measured: movement not detected',
  insufficient_reps: 'Not measured: too few repetitions',
};

const usable = (r: AssessmentRecord) => r.status === 'completed' && r.risk.status !== 'retake_required';

/**
 * Measurements available for a type, only those measured at least once. Movement consistency and form drift over the
 * set (fatigue-related form breakdown) are included, so they can be followed across assessments too; the single-leg
 * squat reports them per leg (left and right series), following the analysis metric layout.
 */
export function metricOptions(type: AssessmentType, records: readonly AssessmentRecord[]): MetricOption[] {
  const ofType = records.filter((r) => r.type === type && usable(r));
  return (METRIC_LAYOUT[type] ?? [])
    .filter(([id]) => ofType.some((r) => r.features.metrics.some((m) => m.id === id && typeof m.value === 'number' && Number.isFinite(m.value))))
    .map(([id, unit, sided]) => ({ id, unit, sided, label: metricLabel(id) }));
}

export interface MeasurementTrend {
  series: TrendSeries[];
  /** Assessments with at least one measured value for this metric */
  measuredCount: number;
}

/** Per-side series (left/right) for sided metrics; missing values become labelled gaps. Retakes are excluded. */
export function measurementTrend(records: readonly AssessmentRecord[], type: AssessmentType, option: MetricOption): MeasurementTrend {
  const ofType = records.filter((r) => r.type === type && usable(r)).sort(oldestFirst);
  const sides = option.sided ? (['left', 'right'] as const) : ([undefined] as const);
  let measuredCount = 0;
  const pointsBySide: TrendPoint[][] = sides.map(() => []);
  for (const r of ofType) {
    let measured = false;
    sides.forEach((side, i) => {
      const m = r.features.metrics.find((x) => x.id === option.id && (side ? x.side === side : !x.side));
      const value = m && typeof m.value === 'number' && Number.isFinite(m.value) ? m.value : null;
      if (value !== null) measured = true;
      pointsBySide[i].push(
        value === null ? { date: r.createdAt, value: null, note: m?.reason ? REASON_TEXT[m.reason] : 'Not measured' } : { date: r.createdAt, value },
      );
    });
    if (measured) measuredCount += 1;
  }
  const series: TrendSeries[] = sides.map((side, i) => ({
    id: side ?? option.id,
    label: side === 'left' ? 'Left' : side === 'right' ? 'Right' : option.label,
    ...(side ? { tone: side, marker: side === 'left' ? ('circle' as const) : ('square' as const) } : {}),
    points: pointsBySide[i],
  }));
  return { series, measuredCount };
}

// ───────────────────────────── baseline ─────────────────────────────

export interface BaselineView {
  baseline: AssessmentRecord;
  latest: AssessmentRecord | null;
  items: BaselineCompareItem[];
  scoreDelta: number | null;
}

/** Fresh comparison of the latest scored assessment against the chosen baseline (same type and view only). */
export function baselineView(baseline: AssessmentRecord, records: readonly AssessmentRecord[]): BaselineView {
  const latest =
    records
      .filter((r) => r.type === baseline.type && r.id !== baseline.id && isScored(r) && r.createdAt > baseline.createdAt)
      .sort(newestFirst)[0] ?? null;
  if (!latest) return { baseline, latest: null, items: [], scoreDelta: null };
  const comparison = compareToBaseline(latest.features, latest.risk.score, {
    assessmentId: baseline.id,
    date: baseline.createdAt,
    features: baseline.features,
    score: baseline.risk.score,
  });
  const items: BaselineCompareItem[] = comparison.items.map((i) => ({
    id: `${i.metricId}-${i.side ?? 'both'}`,
    label: metricLabel(i.metricId),
    ...(i.side ? { side: i.side } : {}),
    baseline: i.baseline,
    current: i.current,
    delta: i.delta,
    direction: i.direction,
    formatValue: (v: number) => compactMetricValue(v, i.unit),
  }));
  return { baseline, latest, items, scoreDelta: typeof comparison.scoreDelta === 'number' ? Math.round(comparison.scoreDelta) : null };
}

/** The baseline entry for a type, if any. */
export function baselineFor(baselines: readonly Baseline[], type: AssessmentType): Baseline | null {
  return baselines.find((b) => b.type === type) ?? null;
}

// ───────────────────────────── history and reminders ─────────────────────────────

export type TypeFilter = AssessmentType | 'all';

export function typesWithRecords(summaries: readonly AssessmentSummary[]): AssessmentType[] {
  return ASSESSMENT_TYPES.filter((t) => summaries.some((s) => s.type === t));
}

export function filterHistory(summaries: readonly AssessmentSummary[], filter: TypeFilter): AssessmentSummary[] {
  return summaries.filter((s) => filter === 'all' || s.type === filter).sort(newestFirst);
}

export interface ReminderRow {
  type: AssessmentType;
  label: string;
  state: ReassessmentState;
}

export function reminderRows(summaries: readonly AssessmentSummary[], intervalDays: number, now: Date): ReminderRow[] {
  return typesWithRecords(summaries).map((type) => ({
    type,
    label: typeLabel(type),
    state: reassessmentFor(summaries, intervalDays, now, type),
  }));
}

/** Ids of the newest usable (non-retake) records of a type, for loading full records. */
export function trendRecordIds(summaries: readonly AssessmentSummary[], type: AssessmentType, max = MAX_TREND_RECORDS): string[] {
  return summaries
    .filter((s) => s.type === type && !isRetake(s) && s.status === 'completed')
    .sort(newestFirst)
    .slice(0, max)
    .map((s) => s.id);
}
