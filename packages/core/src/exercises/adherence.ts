/**
 * Routine adherence over the last `days` days (target: one session per day).
 *
 * Days are **calendar days in `timeZone`** ("YYYY-MM-DD" of `startedAt` in that IANA zone). Pass the person's
 * device zone so an evening session in Los Angeles or a session just after midnight in India counts on the day the
 * person did it. Without a zone (or with an unknown one) days are UTC calendar days, which is what the API uses
 * unless told otherwise. Day keys are calendar dates: show them as dates, never convert them to another zone.
 * - Window: the `days` calendar days ending with today (the day of `now` in the zone), `byDay` oldest first.
 * - A day is `completed` if any log that day has status `completed`, else `partial` if any is `partial`, else
 *   `none` (`skipped` logs count as nothing). Counts are per day, at most one per day, matching the target of
 *   one session per day: `completedSessions` / `partialSessions` count days in the window, `plannedSessions = days`.
 * - `streakDays`: consecutive `completed` days ending today, using every log supplied (not capped by `days`);
 *   0 when today has no completed session yet.
 * - Logs whose `startedAt` cannot be parsed are ignored; logs dated after today are ignored.
 */
import type { AdherenceSummary, RoutineLog } from '../types';
import { RoutineInputError } from './planner';

const DAY_MS = 86_400_000;
export const MAX_ADHERENCE_DAYS = 366;

const utcDayIndex = (ms: number): number => Math.floor(ms / DAY_MS);
const dayKey = (index: number): string => new Date(index * DAY_MS).toISOString().slice(0, 10);

/**
 * Maps an instant to a calendar-day index in `timeZone` (consecutive local dates → consecutive integers, so DST
 * changes and month ends need no special cases). UTC when the zone is missing or unknown to this runtime.
 */
export function calendarDayIndexer(timeZone?: string): (ms: number) => number {
  if (!timeZone || timeZone === 'UTC') return utcDayIndex;
  let parts: Intl.DateTimeFormat;
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: 'numeric', day: 'numeric' });
  } catch {
    return utcDayIndex; // RangeError: unknown time zone
  }
  return (ms: number): number => {
    if (!Number.isFinite(ms)) return Number.NaN;
    let y = 0, m = 0, d = 0;
    for (const p of parts.formatToParts(ms)) {
      if (p.type === 'year') y = Number(p.value);
      else if (p.type === 'month') m = Number(p.value);
      else if (p.type === 'day') d = Number(p.value);
    }
    return utcDayIndex(Date.UTC(y, m - 1, d));
  };
}

export function computeAdherence(logs: RoutineLog[], days: number, now: Date = new Date(), timeZone?: string): AdherenceSummary {
  if (!Number.isInteger(days) || days < 1 || days > MAX_ADHERENCE_DAYS) {
    throw new RoutineInputError('invalid_days', `days must be an integer between 1 and ${MAX_ADHERENCE_DAYS}.`);
  }
  const dayIndex = calendarDayIndexer(timeZone);
  const today = dayIndex(now.getTime());
  if (!Number.isFinite(today)) throw new RoutineInputError('invalid_days', 'now must be a valid date.');

  // Best status per calendar day: 2 = completed, 1 = partial.
  const status = new Map<number, number>();
  for (const log of Array.isArray(logs) ? logs : []) {
    const ms = typeof log?.startedAt === 'string' ? Date.parse(log.startedAt) : Number.NaN;
    if (!Number.isFinite(ms)) continue;
    const day = dayIndex(ms);
    if (day > today) continue;
    const s = log.status === 'completed' ? 2 : log.status === 'partial' ? 1 : 0;
    if (s > (status.get(day) ?? 0)) status.set(day, s);
  }

  const byDay: AdherenceSummary['byDay'] = [];
  let completedSessions = 0, partialSessions = 0;
  for (let d = today - days + 1; d <= today; d++) {
    const s = status.get(d) ?? 0;
    if (s === 2) completedSessions++;
    else if (s === 1) partialSessions++;
    byDay.push({ date: dayKey(d), status: s === 2 ? 'completed' : s === 1 ? 'partial' : 'none' });
  }

  let streakDays = 0;
  while (status.get(today - streakDays) === 2) streakDays++;

  return { days, plannedSessions: days, completedSessions, partialSessions, streakDays, byDay };
}
