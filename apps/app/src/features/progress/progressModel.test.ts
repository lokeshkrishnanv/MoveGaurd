import { describe, expect, it } from 'vitest';
import type { MetricValue } from '@moveguard/core';
import { record, summary } from '../dashboard/testFixtures';
import {
  baselineView,
  filterHistory,
  measurementTrend,
  metricOptions,
  reminderRows,
  scoreTrend,
  trendRecordIds,
  typesWithRecords,
} from './progressModel';

const NOW = new Date('2026-12-15T12:00:00Z');

const kneeIn = (left: number | null, right: number | null): MetricValue[] => [
  { id: 'knee_in_angle_peak', side: 'left', value: left, unit: 'deg', ...(left === null ? { reason: 'insufficient_tracking' as const } : {}) },
  { id: 'knee_in_angle_peak', side: 'right', value: right, unit: 'deg' },
  { id: 'squat_depth', value: 0.3, unit: 'll' },
];

describe('scoreTrend', () => {
  it('plots scored assessments in time order, leaves labelled gaps for unscored ones and excludes retakes', () => {
    const list = [
      summary({ id: 'c', createdAt: '2026-12-10T12:00:00Z', score: 38 }),
      summary({ id: 'a', createdAt: '2026-11-01T12:00:00Z', score: 55.6 }),
      summary({ id: 'r', createdAt: '2026-11-15T12:00:00Z', status: 'retake_required' }),
      summary({ id: 'u', createdAt: '2026-11-20T12:00:00Z', status: 'unavailable' }),
      summary({ id: 'other', type: 'running', createdAt: '2026-11-25T12:00:00Z', score: 10 }),
    ];
    const trend = scoreTrend(list, 'squat');
    expect(trend.points).toEqual([
      { date: '2026-11-01T12:00:00Z', value: 56 },
      { date: '2026-11-20T12:00:00Z', value: null, note: 'Score unavailable' },
      { date: '2026-12-10T12:00:00Z', value: 38 },
    ]);
    expect(trend).toMatchObject({ scoredCount: 2, retakeCount: 1, gapCount: 1 });
  });
});

describe('measurement trends', () => {
  const records = [
    record({ id: 'm1', createdAt: '2026-11-01T12:00:00Z', score: 50, metrics: kneeIn(12, 10) }),
    record({ id: 'm2', createdAt: '2026-11-10T12:00:00Z', score: 45, metrics: kneeIn(null, 9) }),
    record({ id: 'm3', createdAt: '2026-11-12T12:00:00Z', status: 'retake_required', metrics: kneeIn(30, 30) }),
    record({ id: 'm4', createdAt: '2026-12-01T12:00:00Z', score: 40, metrics: kneeIn(8, 7) }),
  ];

  it('offers only measured metrics of the type', () => {
    const ids = metricOptions('squat', records).map((o) => o.id);
    expect(ids).toEqual(['knee_in_angle_peak', 'squat_depth']);
    expect(metricOptions('running', records)).toEqual([]);
  });

  it('charts form drift over the set across assessments once it was measured', () => {
    const drift = (v: number | null): MetricValue[] => [
      ...kneeIn(10, 10),
      { id: 'form_drift_knee_in', value: v, unit: 'deg', ...(v === null ? { reason: 'insufficient_reps' as const } : {}) },
    ];
    const withDrift = [
      record({ id: 'd1', createdAt: '2026-11-01T12:00:00Z', score: 50, metrics: drift(6) }),
      record({ id: 'd2', createdAt: '2026-12-01T12:00:00Z', score: 45, metrics: drift(2) }),
    ];
    const option = metricOptions('squat', withDrift).find((o) => o.id === 'form_drift_knee_in');
    expect(option).toBeDefined();
    const trend = measurementTrend(withDrift, 'squat', option!);
    expect(trend.series[0]!.points.map((p) => p.value)).toEqual([6, 2]);
    // never measured (e.g. too few reps every time): not offered
    const never = [record({ id: 'n1', createdAt: '2026-11-01T12:00:00Z', score: 50, metrics: drift(null) })];
    expect(metricOptions('squat', never).map((o) => o.id)).not.toContain('form_drift_knee_in');
  });

  it('builds left/right series with labelled gaps and without retakes', () => {
    const option = metricOptions('squat', records)[0];
    expect(option.sided).toBe(true);
    const trend = measurementTrend(records, 'squat', option);
    expect(trend.series.map((s) => [s.label, s.tone])).toEqual([
      ['Left', 'left'],
      ['Right', 'right'],
    ]);
    expect(trend.series[0].points).toEqual([
      { date: '2026-11-01T12:00:00Z', value: 12 },
      { date: '2026-11-10T12:00:00Z', value: null, note: 'Not measured: body not tracked clearly' },
      { date: '2026-12-01T12:00:00Z', value: 8 },
    ]);
    expect(trend.series[1].points.map((p) => p.value)).toEqual([10, 9, 7]);
    expect(trend.measuredCount).toBe(3);
  });

  it('uses one series for unsided metrics', () => {
    const option = metricOptions('squat', records)[1];
    const trend = measurementTrend(records, 'squat', option);
    expect(trend.series).toHaveLength(1);
    expect(trend.series[0].points.map((p) => p.value)).toEqual([0.3, 0.3, 0.3]);
  });
});

describe('baseline comparison', () => {
  it('compares the latest scored assessment after the baseline', () => {
    const base = record({ id: 'b', createdAt: '2026-11-01T12:00:00Z', score: 50, metrics: kneeIn(14, 12) });
    const later = record({ id: 'l', createdAt: '2026-12-01T12:00:00Z', score: 38, metrics: kneeIn(6, 12) });
    const view = baselineView(base, [base, later]);
    expect(view.latest?.id).toBe('l');
    expect(view.scoreDelta).toBe(-12);
    const left = view.items.find((i) => i.id === 'knee_in_angle_peak-left');
    expect(left).toMatchObject({ baseline: 14, current: 6, direction: 'improved' });
  });

  it('has nothing to compare when the baseline is the latest', () => {
    const base = record({ id: 'b', createdAt: '2026-12-01T12:00:00Z', score: 50, metrics: kneeIn(14, 12) });
    expect(baselineView(base, [base])).toMatchObject({ latest: null, items: [], scoreDelta: null });
  });
});

describe('history and reminders', () => {
  const list = [
    summary({ id: 'q1', createdAt: '2026-11-10T12:00:00Z', score: 40 }),
    summary({ id: 'q2', createdAt: '2026-12-01T12:00:00Z', status: 'retake_required' }),
    summary({ id: 'r1', type: 'running', createdAt: '2026-12-05T12:00:00Z', status: 'retake_required' }),
  ];

  it('filters history by type, newest first, keeping retakes listed', () => {
    expect(filterHistory(list, 'all').map((s) => s.id)).toEqual(['r1', 'q2', 'q1']);
    expect(filterHistory(list, 'squat').map((s) => s.id)).toEqual(['q2', 'q1']);
    expect(typesWithRecords(list)).toEqual(['squat', 'running']);
  });

  it('gives a due date per type from the latest scored assessment only', () => {
    const rows = reminderRows(list, 28, NOW);
    expect(rows.map((r) => [r.type, r.state.status])).toEqual([
      ['squat', 'overdue'],
      ['running', 'none'],
    ]);
  });

  it('loads full records only for usable assessments of the type', () => {
    expect(trendRecordIds(list, 'squat')).toEqual(['q1']);
  });
});
