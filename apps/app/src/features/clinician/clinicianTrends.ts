/**
 * Movement trends of a shared Risk Passport (clinician view), built only from the report's own assessments, so no
 * extra data is requested. The rules are the athlete's progress page rules (features/progress/progressModel.ts): the
 * score is charted per assessment type, retakes are never plotted, missing values are labelled gaps, and a trend needs
 * at least two values.
 */
import {
  ASSESSMENT_TYPES,
  METRIC_LAYOUT,
  metricLabel,
  type AssessmentSummary,
  type AssessmentType,
  type PassportReport,
} from '@moveguard/core';
import type { TrendPoint, TrendSeries } from '@moveguard/ui';
import { oldestFirst } from '../dashboard/records';
import type { MetricOption } from '../progress/progressModel';

export type ReportAssessment = PassportReport['assessments'][number];
type ReportLike = Pick<PassportReport, 'assessments'>;

/** A chart needs at least this many values. */
export const MIN_TREND_POINTS = 2;

/** The report's assessments as summaries (same order), so the progress page's score-trend rules apply unchanged. */
export function reportSummaries(report: ReportLike): AssessmentSummary[] {
  return report.assessments.map((a) => ({
    id: a.id,
    type: a.type,
    view: a.view,
    createdAt: a.createdAt,
    status: a.risk.status === 'retake_required' ? 'retake_required' : 'completed',
    risk: {
      status: a.risk.status,
      ...(typeof a.risk.score === 'number' ? { score: a.risk.score } : {}),
      ...(a.risk.category ? { category: a.risk.category } : {}),
      confidence: a.risk.confidence,
      confidenceLevel: a.risk.confidenceLevel,
      source: a.risk.source,
    },
    tagIds: [...new Set(a.tags.map((t) => t.id))],
  }));
}

/** Assessment types present in the report, in the usual order. */
export function reportTypes(report: ReportLike): AssessmentType[] {
  return ASSESSMENT_TYPES.filter((type) => report.assessments.some((a) => a.type === type));
}

const usable = (a: ReportAssessment): boolean => a.risk.status !== 'retake_required';

/** The type of the newest shared assessment that is not a retake (null when there is none). */
export function latestScoredType(report: ReportLike): AssessmentType | null {
  const newest = report.assessments.filter(usable).sort((a, b) => -oldestFirst(a, b))[0];
  return newest?.type ?? null;
}

const measured = (value: number | null): value is number => typeof value === 'number' && Number.isFinite(value);

/** Measurements of one type that were recorded at least once, in the analysis layout order. */
export function reportMetricOptions(report: ReportLike, type: AssessmentType): MetricOption[] {
  const ofType = report.assessments.filter((a) => a.type === type && usable(a));
  return (METRIC_LAYOUT[type] ?? [])
    .filter(([id]) => ofType.some((a) => a.keyMeasurements.some((m) => m.id === id && measured(m.value))))
    .map(([id, unit, sided]) => ({ id, unit, sided, label: metricLabel(id) }));
}

export interface ReportMeasurementTrend {
  series: TrendSeries[];
  /** Shared assessments with at least one value for this measurement */
  measuredCount: number;
}

/** Per-side series (left and right) for sided measurements; a missing value is a labelled gap. Retakes are excluded. */
export function reportMeasurementTrend(report: ReportLike, type: AssessmentType, option: MetricOption): ReportMeasurementTrend {
  const ofType = report.assessments.filter((a) => a.type === type && usable(a)).sort(oldestFirst);
  const sides = option.sided ? (['left', 'right'] as const) : ([undefined] as const);
  const pointsBySide: TrendPoint[][] = sides.map(() => []);
  let measuredCount = 0;
  for (const a of ofType) {
    let any = false;
    sides.forEach((side, i) => {
      const m = a.keyMeasurements.find((x) => x.id === option.id && (side ? x.side === side : !x.side));
      const value = m && measured(m.value) ? m.value : null;
      if (value !== null) any = true;
      pointsBySide[i]!.push(value === null ? { date: a.createdAt, value: null, note: 'Not measured' } : { date: a.createdAt, value });
    });
    if (any) measuredCount += 1;
  }
  const series: TrendSeries[] = sides.map((side, i) => ({
    id: side ?? option.id,
    label: side === 'left' ? 'Left' : side === 'right' ? 'Right' : option.label,
    ...(side ? { tone: side, marker: side === 'left' ? ('circle' as const) : ('square' as const) } : {}),
    points: pointsBySide[i]!,
  }));
  return { series, measuredCount };
}
