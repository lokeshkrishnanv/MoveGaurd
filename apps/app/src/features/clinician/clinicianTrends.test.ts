import { describe, expect, it } from 'vitest';
import type { AssessmentType, MetricValue, PassportReport } from '@moveguard/core';
import { scoreTrend } from '../progress/progressModel';
import { latestScoredType, reportMeasurementTrend, reportMetricOptions, reportSummaries, reportTypes, type ReportAssessment } from './clinicianTrends';

function item(
  id: string,
  createdAt: string,
  opts: { type?: AssessmentType; score?: number; status?: 'scored' | 'retake_required' | 'unavailable'; metrics?: MetricValue[] } = {},
): ReportAssessment {
  const status = opts.status ?? 'scored';
  return {
    id,
    type: opts.type ?? 'squat',
    view: 'frontal',
    createdAt,
    risk: {
      status,
      ...(status === 'scored' ? { score: opts.score ?? 40, category: 'moderate' as const } : {}),
      confidence: 0.8,
      confidenceLevel: 'high',
      source: 'heuristic-dev',
      limitations: [],
    },
    keyMeasurements: opts.metrics ?? [],
    tags: [{ id: 'knee_valgus', label: 'Knee moving inward', side: 'left' }],
    explanationSummary: '',
  };
}

const knee = (left: number | null, right: number | null): MetricValue[] => [
  ...(left === null ? [] : [{ id: 'knee_in_angle_peak' as const, side: 'left' as const, value: left, unit: 'deg' as const }]),
  ...(right === null ? [] : [{ id: 'knee_in_angle_peak' as const, side: 'right' as const, value: right, unit: 'deg' as const }]),
];

function report(assessments: ReportAssessment[]): Pick<PassportReport, 'assessments'> {
  return { assessments };
}

describe('score trends from a shared report', () => {
  it('maps report items to summaries so retakes are listed but never plotted', () => {
    const shared = report([
      item('a3', '2026-12-18T09:00:00.000Z', { score: 30 }),
      item('a2', '2026-12-10T09:00:00.000Z', { status: 'retake_required' }),
      item('a1', '2026-12-01T09:00:00.000Z', { score: 52 }),
      item('r1', '2026-12-05T09:00:00.000Z', { type: 'running', score: 20 }),
    ]);
    const summaries = reportSummaries(shared);
    expect(summaries.find((s) => s.id === 'a2')).toMatchObject({ status: 'retake_required', risk: { status: 'retake_required' } });
    expect(summaries[0]).toMatchObject({ status: 'completed', risk: { score: 30, category: 'moderate' }, tagIds: ['knee_valgus'] });

    const trend = scoreTrend(summaries, 'squat');
    expect(trend.points.map((p) => p.value)).toEqual([52, 30]); // oldest first, retake left out
    expect(trend).toMatchObject({ scoredCount: 2, retakeCount: 1, gapCount: 0 });
    expect(scoreTrend(summaries, 'running').scoredCount).toBe(1); // one point: not enough for a chart
    expect(reportTypes(shared)).toEqual(['squat', 'running']);
  });

  it('has nothing to chart for an empty share', () => {
    expect(reportTypes(report([]))).toEqual([]);
    expect(scoreTrend(reportSummaries(report([])), 'squat').points).toEqual([]);
    expect(latestScoredType(report([]))).toBeNull();
  });

  it('starts the measurement view with the newest assessment that has a result', () => {
    const shared = report([
      item('r', '2026-12-18T09:00:00.000Z', { type: 'running', status: 'retake_required' }),
      item('s', '2026-12-12T09:00:00.000Z', { type: 'squat' }),
      item('j', '2026-12-15T09:00:00.000Z', { type: 'jump_landing' }),
    ]);
    expect(latestScoredType(shared)).toBe('jump_landing');
  });
});

describe('measurement trends from a shared report', () => {
  it('offers only measurements recorded at least once, outside retakes', () => {
    const shared = report([
      item('a2', '2026-12-10T09:00:00.000Z', { metrics: knee(12, 6) }),
      item('a3', '2026-12-12T09:00:00.000Z', {
        status: 'retake_required',
        metrics: [{ id: 'squat_depth', value: 0.3, unit: 'll' }],
      }),
    ]);
    expect(reportMetricOptions(shared, 'squat').map((o) => o.id)).toEqual(['knee_in_angle_peak']);
    expect(reportMetricOptions(shared, 'running')).toEqual([]);
  });

  it('builds left and right series oldest first with labelled gaps, counting measured assessments', () => {
    const shared = report([
      item('a3', '2026-12-18T09:00:00.000Z', { metrics: knee(8, null) }),
      item('a2', '2026-12-10T09:00:00.000Z', { metrics: [] }),
      item('a1', '2026-12-01T09:00:00.000Z', { metrics: knee(14, 7) }),
    ]);
    const [option] = reportMetricOptions(shared, 'squat');
    expect(option).toMatchObject({ id: 'knee_in_angle_peak', sided: true, unit: 'deg' });
    const trend = reportMeasurementTrend(shared, 'squat', option!);
    expect(trend.measuredCount).toBe(2);
    expect(trend.series.map((s) => s.label)).toEqual(['Left', 'Right']);
    expect(trend.series[0]!.points.map((p) => p.value)).toEqual([14, null, 8]);
    expect(trend.series[1]!.points.map((p) => p.value)).toEqual([7, null, null]);
    expect(trend.series[1]!.points[2]).toMatchObject({ note: 'Not measured' });
  });

  it('uses one series for a measurement without sides', () => {
    const depth = (v: number): MetricValue[] => [{ id: 'squat_depth', value: v, unit: 'll' }];
    const shared = report([item('b', '2026-12-10T09:00:00.000Z', { metrics: depth(0.32) }), item('a', '2026-12-01T09:00:00.000Z', { metrics: depth(0.28) })]);
    const option = reportMetricOptions(shared, 'squat').find((o) => o.id === 'squat_depth')!;
    const trend = reportMeasurementTrend(shared, 'squat', option);
    expect(trend.series).toHaveLength(1);
    expect(trend.series[0]!.points.map((p) => p.value)).toEqual([0.28, 0.32]);
  });
});
