import { describe, expect, it } from 'vitest';
import type { AdherenceSummary, RoutinePlan } from '@moveguard/core';
import { buildDashboardModel, changeText, greetingFor, progressByType, recentActivity, routineSummary, type DashboardInput } from './dashboardModel';
import { currentStreak, reassessmentFor, reassessmentText } from './records';
import { routineLog, summary } from './testFixtures';

// Noon UTC keeps every date on the same local calendar day in time zones from UTC-11 to UTC+11.
const NOW = new Date('2026-12-15T12:00:00Z');

const adherence: AdherenceSummary = {
  days: 28,
  plannedSessions: 28,
  completedSessions: 3,
  partialSessions: 1,
  streakDays: 2,
  byDay: [],
};

const plan: RoutinePlan = {
  id: 'routine-1',
  createdAt: '2026-12-10T12:00:00Z',
  source: 'planner',
  rulesVersion: 'planner-v1',
  libraryVersion: 'library-2026-12-dev',
  totalSec: 370,
  targetSec: 360,
  items: [
    { exerciseId: 'a', sets: 2, reps: 10, perSide: false, restSec: 30, estimatedSec: 120, reason: 'warm_up' },
    { exerciseId: 'b', sets: 2, reps: 8, perSide: true, restSec: 30, estimatedSec: 250, reason: 'knee_valgus' },
  ],
  rationale: [],
};

function input(overrides: Partial<DashboardInput> = {}): DashboardInput {
  return {
    displayName: 'Sam',
    summaries: [],
    routine: null,
    adherence: null,
    logs: [],
    intervalDays: 28,
    unfinishedCount: 0,
    now: NOW,
    ...overrides,
  };
}

describe('buildDashboardModel', () => {
  it('describes an empty dashboard without inventing anything', () => {
    const m = buildDashboardModel(input());
    expect(m.isEmpty).toBe(true);
    expect(m.greeting).toBe('Welcome to MoveGuard, Sam');
    expect(m.last).toBeNull();
    expect(m.latestScored).toBeNull();
    expect(m.progress).toEqual([]);
    expect(m.activity).toEqual([]);
    expect(m.reassessment).toEqual({ status: 'none' });
    expect(m.routine).toEqual({ kind: 'none', reason: 'Your routine is planned from your first scored assessment.' });
    expect(m.showRecovery).toBe(false);
  });

  it('uses real records: latest, latest scored, retake flag, routine and adherence', () => {
    const summaries = [
      summary({ id: 'a1', createdAt: '2026-12-01T12:00:00Z', score: 52, category: 'moderate' }),
      summary({ id: 'a2', createdAt: '2026-12-10T12:00:00Z', score: 31, category: 'low' }),
      summary({ id: 'a3', createdAt: '2026-12-14T12:00:00Z', status: 'retake_required' }),
    ];
    const m = buildDashboardModel(input({ summaries, routine: plan, adherence, logs: [routineLog('1', '2026-12-13T08:00:00Z')], unfinishedCount: 2 }));
    expect(m.isEmpty).toBe(false);
    expect(m.greeting).toBe('Welcome back, Sam');
    expect(m.last?.id).toBe('a3');
    expect(m.lastIsRetake).toBe(true);
    expect(m.latestScored?.id).toBe('a2');
    expect(m.routine).toEqual({ kind: 'plan', itemCount: 2, minutes: 6, sourceLabel: 'Planned from your assessment results' });
    expect(m.adherence).toEqual({ days: 28, completed: 3, partial: 1, streak: 2, hasAny: true });
    expect(m.showRecovery).toBe(true);
    expect(m.unfinishedCount).toBe(2);
    // Next reassessment counts from the latest *scored* assessment (10 Dec + 28 days).
    expect(m.reassessment.status).toBe('upcoming');
  });

  it('keeps the greeting natural for the default placeholder name', () => {
    expect(greetingFor('Athlete', false)).toBe('Welcome back');
    expect(greetingFor('  athlete ', true)).toBe('Welcome to MoveGuard');
    expect(greetingFor('', false)).toBe('Welcome back');
    expect(greetingFor('Priya  K', false)).toBe('Welcome back, Priya K');
  });
});

describe('reassessment due date', () => {
  const scoredOn = (iso: string) => [summary({ id: 's', createdAt: iso, score: 40 })];

  it('is upcoming before the interval has passed', () => {
    const r = reassessmentFor(scoredOn('2026-12-10T12:00:00Z'), 28, NOW);
    expect(r.status).toBe('upcoming');
    if (r.status === 'upcoming') {
      expect(r.days).toBe(23);
      expect(r.dueDate.getFullYear()).toBe(2027);
      expect(r.dueDate.getMonth()).toBe(0);
      expect(r.dueDate.getDate()).toBe(7);
    }
    expect(reassessmentText(r)).toBe('Due in 23 days');
  });

  it('is due today exactly on the interval and says tomorrow one day before', () => {
    expect(reassessmentFor(scoredOn('2026-11-17T12:00:00Z'), 28, NOW).status).toBe('due_today');
    expect(reassessmentText(reassessmentFor(scoredOn('2026-11-18T12:00:00Z'), 28, NOW))).toBe('Due tomorrow');
  });

  it('is overdue after the interval and counts the days', () => {
    const r = reassessmentFor(scoredOn('2026-11-10T12:00:00Z'), 28, NOW);
    expect(r).toMatchObject({ status: 'overdue', days: 7 });
    expect(reassessmentText(r)).toBe('Overdue by 7 days');
    expect(reassessmentText(reassessmentFor(scoredOn('2026-11-16T12:00:00Z'), 28, NOW))).toBe('Overdue by 1 day');
  });

  it('ignores retakes and unscored records, and can be limited to one type', () => {
    const list = [
      summary({ id: 'old', createdAt: '2026-11-01T12:00:00Z', score: 40 }),
      summary({ id: 'retake', createdAt: '2026-12-14T12:00:00Z', status: 'retake_required' }),
      summary({ id: 'na', createdAt: '2026-12-13T12:00:00Z', status: 'unavailable' }),
      summary({ id: 'run', type: 'running', createdAt: '2026-12-12T12:00:00Z', score: 20, category: 'low' }),
    ];
    expect(reassessmentFor(list, 28, NOW, 'squat')).toMatchObject({ status: 'overdue', days: 16, lastId: 'old' });
    expect(reassessmentFor(list, 28, NOW)).toMatchObject({ status: 'upcoming', days: 25, lastId: 'run' });
    expect(reassessmentFor(list, 28, NOW, 'jump_landing')).toEqual({ status: 'none' });
  });
});

describe('progress overview and activity', () => {
  it('needs two scored assessments of a type for a sparkline; retakes never count', () => {
    const list = [
      summary({ id: 'q1', createdAt: '2026-11-01T12:00:00Z', score: 60, category: 'moderate' }),
      summary({ id: 'q2', createdAt: '2026-11-20T12:00:00Z', status: 'retake_required' }),
      summary({ id: 'q3', createdAt: '2026-12-01T12:00:00Z', score: 48, category: 'moderate' }),
      summary({ id: 'j1', type: 'jump_landing', createdAt: '2026-12-02T12:00:00Z', score: 30, category: 'low' }),
      summary({ id: 'r1', type: 'running', createdAt: '2026-12-03T12:00:00Z', status: 'retake_required' }),
    ];
    const byType = Object.fromEntries(progressByType(list).map((p) => [p.type, p]));
    expect(byType.squat).toMatchObject({ count: 3, scoredCount: 2, values: [60, 48], latest: 48, change: -12, explanation: null });
    expect(byType.jump_landing).toMatchObject({ scoredCount: 1, values: [30], change: null });
    expect(byType.jump_landing.explanation).toContain('Take another');
    expect(byType.running).toMatchObject({ scoredCount: 0, latest: null });
    expect(byType.running.explanation).toBe('No scored running assessment yet. 1 attempt needed a retake.');
    expect(changeText(-12, '2026-11-01T12:00:00Z')).toMatch(/^Down 12 points since /);
    expect(changeText(0, '2026-11-01T12:00:00Z')).toMatch(/^No change since /);
    expect(changeText(null, null)).toBeNull();
  });

  it('merges assessments and routine logs newest first with real details', () => {
    const items = recentActivity(
      [summary({ id: 'a', createdAt: '2026-12-10T12:00:00Z', score: 41, category: 'moderate' })],
      [routineLog('1', '2026-12-12T08:00:00Z'), routineLog('2', '2026-12-11T08:00:00Z', 'partial')],
    );
    expect(items.map((i) => i.title)).toEqual(['Routine completed', 'Routine partly completed', 'Squat assessment']);
    expect(items[1].detail).toBe('1 of 2 exercises done');
    expect(items[2]).toMatchObject({ detail: 'Moderate, score 41', href: '/results/a' });
  });

  it('explains why there is no routine', () => {
    expect(routineSummary(null, [summary({ id: 'x', createdAt: '2026-12-10T12:00:00Z', status: 'retake_required' })])).toEqual({
      kind: 'none',
      reason: 'Your latest assessment needs a retake, so no routine was planned from it.',
    });
    const none = routineSummary(null, [summary({ id: 'y', createdAt: '2026-12-10T12:00:00Z', score: 30 })]);
    expect(none.kind).toBe('none');
    expect(routineSummary({ ...plan, source: 'clinician', assignedByLabel: 'Assigned by your physiotherapist' }, [])).toMatchObject({
      kind: 'plan',
      sourceLabel: 'Assigned by your physiotherapist',
    });
  });
});

describe('currentStreak', () => {
  const day = (status: 'completed' | 'partial' | 'none', i: number) => ({ date: `2026-12-${String(10 + i).padStart(2, '0')}`, status });
  it('keeps a streak that ran through yesterday while today is still open', () => {
    const byDay = [day('partial', 0), day('completed', 1), day('completed', 2), day('none', 3)];
    expect(currentStreak({ streakDays: 0, byDay })).toBe(2);
  });
  it('uses the core streak when today is done, and 0 after a missed day', () => {
    expect(currentStreak({ streakDays: 3, byDay: [day('completed', 0)] })).toBe(3);
    expect(currentStreak({ streakDays: 0, byDay: [day('completed', 0), day('none', 1), day('none', 2)] })).toBe(0);
    expect(currentStreak({ streakDays: 0, byDay: [day('completed', 0), day('partial', 1)] })).toBe(0);
    expect(currentStreak({ streakDays: 0, byDay: [] })).toBe(0);
  });
});
