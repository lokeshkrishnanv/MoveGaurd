import { describe, expect, it } from 'vitest';
import type { RoutineLog } from '../types';
import { RoutineInputError, computeAdherence } from './index';

let n = 0;
const log = (startedAt: string, status: RoutineLog['status'] = 'completed'): RoutineLog => ({
  id: `l${++n}`,
  routineId: 'r1',
  clientLogId: `c${n}`,
  startedAt,
  completedAt: status === 'completed' ? startedAt : null,
  status,
  items: [],
});

describe('computeAdherence', () => {
  it('buckets by UTC day across a month boundary, oldest first', () => {
    const now = new Date('2026-03-01T05:00:00Z');
    const a = computeAdherence(
      [log('2026-02-27T23:59:59Z'), log('2026-02-28T10:00:00Z', 'partial'), log('2026-03-01T00:00:01Z'), log('2026-02-26T08:00:00Z', 'skipped')],
      5,
      now,
    );
    expect(a.byDay).toEqual([
      { date: '2026-02-25', status: 'none' },
      { date: '2026-02-26', status: 'none' },
      { date: '2026-02-27', status: 'completed' },
      { date: '2026-02-28', status: 'partial' },
      { date: '2026-03-01', status: 'completed' },
    ]);
    expect(a).toMatchObject({ days: 5, plannedSessions: 5, completedSessions: 2, partialSessions: 1, streakDays: 1 });
  });

  it('uses UTC, not local time, for the day of a session', () => {
    // 23:30 at UTC-05:00 is already the next day in UTC.
    const a = computeAdherence([log('2026-12-14T23:30:00-05:00')], 2, new Date('2026-12-15T12:00:00Z'));
    expect(a.byDay).toEqual([{ date: '2026-12-14', status: 'none' }, { date: '2026-12-15', status: 'completed' }]);
  });

  it('counts the streak of completed days ending today, beyond the window and through leap day and new year', () => {
    const days = ['2028-02-27', '2028-02-28', '2028-02-29', '2028-03-01', '2028-03-02'];
    const a = computeAdherence(days.map((d) => log(`${d}T07:00:00Z`)), 3, new Date('2028-03-02T21:00:00Z'));
    expect(a.byDay.map((d) => d.date)).toEqual(['2028-02-29', '2028-03-01', '2028-03-02']);
    expect(a.completedSessions).toBe(3);
    expect(a.streakDays).toBe(5);

    const ny = computeAdherence([log('2026-12-30T09:00:00Z'), log('2026-12-31T09:00:00Z'), log('2027-01-01T09:00:00Z')], 28, new Date('2027-01-01T10:00:00Z'));
    expect(ny.streakDays).toBe(3);
    expect(ny.byDay).toHaveLength(28);
    expect(ny.byDay[0]!.date).toBe('2026-12-05');
  });

  it('breaks the streak on a partial or missing day and counts one session per day', () => {
    const now = new Date('2026-12-15T18:00:00Z');
    const a = computeAdherence(
      [log('2026-12-15T08:00:00Z'), log('2026-12-15T17:00:00Z'), log('2026-12-14T08:00:00Z', 'partial'), log('2026-12-13T08:00:00Z')],
      7,
      now,
    );
    expect(a).toMatchObject({ completedSessions: 2, partialSessions: 1, streakDays: 1 });
    // Nothing completed yet today → streak 0, even after a run of completed days.
    expect(computeAdherence([log('2026-12-14T08:00:00Z'), log('2026-12-13T08:00:00Z')], 7, now).streakDays).toBe(0);
  });

  it('ignores unparseable and future-dated logs and validates days', () => {
    const now = new Date('2026-12-15T10:00:00Z');
    const a = computeAdherence([log('not a date'), log('2026-12-16T01:00:00Z'), log('2026-12-15T09:00:00Z')], 1, now);
    expect(a).toMatchObject({ completedSessions: 1, streakDays: 1, byDay: [{ date: '2026-12-15', status: 'completed' }] });
    expect(computeAdherence([], 28, now)).toMatchObject({ completedSessions: 0, partialSessions: 0, streakDays: 0 });
    expect(() => computeAdherence([], 0, now)).toThrow(RoutineInputError);
    expect(() => computeAdherence([], 2.5, now)).toThrow(RoutineInputError);
  });
});
