/**
 * Shared record helpers for the dashboard, progress and passport pages (owned by app-records).
 * Pure functions plus two small loaders; no React.
 */
import { getProtocol, type AdherenceSummary, type AssessmentSummary, type AssessmentType, type RiskResult } from '@moveguard/core';
import type { Repository } from '../../services/data/types';
import { getSessionStore } from '../../services/session';

export const DAY_MS = 86_400_000;
/** Upper bound of assessments loaded for overview pages (local mode keeps everything on the device). */
export const MAX_LOADED_ASSESSMENTS = 300;

type Statusish = { status: AssessmentSummary['status']; risk: Pick<RiskResult, 'status' | 'score'> };

/** "Squat", "Single-leg squat", "Jump landing", "Running" (from the protocol definitions). */
export function typeLabel(type: AssessmentType): string {
  try {
    return getProtocol(type).shortTitle;
  } catch {
    return String(type).replace(/_/g, ' ');
  }
}

/** A record that asked for a retake. Retakes are listed but never used in trends. */
export function isRetake(s: Statusish): boolean {
  return s.status === 'retake_required' || s.risk.status === 'retake_required';
}

/** A completed record with a usable 0–100 score. */
export function isScored(s: Statusish): boolean {
  return s.status === 'completed' && s.risk.status === 'scored' && typeof s.risk.score === 'number' && Number.isFinite(s.risk.score);
}

/** Newest first (ties broken by id so the order is stable). */
export function newestFirst<T extends { createdAt: string; id: string }>(a: T, b: T): number {
  if (a.createdAt === b.createdAt) return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
  return a.createdAt < b.createdAt ? 1 : -1;
}

export function oldestFirst<T extends { createdAt: string; id: string }>(a: T, b: T): number {
  return -newestFirst(a, b);
}

// ───────────────────────────── dates ─────────────────────────────

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(key: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let f = formatters.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(undefined, options);
    formatters.set(key, f);
  }
  return f;
}

function toDate(value: string | Date): Date | null {
  const d = value instanceof Date ? value : new Date(value);
  return Number.isFinite(d.getTime()) ? d : null;
}

/** "15 Dec 2026" in the reader's locale; "Unknown date" when unparseable. */
export function formatDate(value: string | Date): string {
  const d = toDate(value);
  return d ? formatter('date', { day: 'numeric', month: 'short', year: 'numeric' }).format(d) : 'Unknown date';
}

/** "15 Dec 2026, 09:30" in the reader's locale. */
export function formatDateTime(value: string | Date): string {
  const d = toDate(value);
  return d
    ? formatter('datetime', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d)
    : 'Unknown date';
}

/** Local midnight of the given moment. */
export function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addLocalDays(d: Date, days: number): Date {
  const out = startOfLocalDay(d);
  out.setDate(out.getDate() + days);
  return out;
}

/** Whole calendar days from `from` to `to` in local time (negative when `to` is earlier). */
export function calendarDaysBetween(from: Date, to: Date): number {
  return Math.round((startOfLocalDay(to).getTime() - startOfLocalDay(from).getTime()) / DAY_MS);
}

/** "today", "yesterday", "3 days ago" (falls back to the date after two weeks). */
export function relativeDay(value: string | Date, now: Date): string {
  const d = toDate(value);
  if (!d) return 'Unknown date';
  const days = calendarDaysBetween(d, now);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 14) return `${days} days ago`;
  return `on ${formatDate(d)}`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * Consecutive completed days for display. The core streak ends today, so it reads 0 before today's session;
 * here a streak that ran through yesterday still counts while today is open (byDay is oldest first, today last).
 */
export function currentStreak(a: Pick<AdherenceSummary, 'streakDays' | 'byDay'>): number {
  if (a.streakDays > 0) return a.streakDays;
  const days = a.byDay;
  if (days.length === 0 || days[days.length - 1]!.status !== 'none') return a.streakDays;
  let n = 0;
  for (let i = days.length - 2; i >= 0 && days[i]!.status === 'completed'; i--) n++;
  return n;
}

// ───────────────────────────── reassessment ─────────────────────────────

export type ReassessmentState =
  | { status: 'none' }
  | { status: 'upcoming' | 'due_today' | 'overdue'; dueDate: Date; days: number; lastAt: string; lastId: string };

/**
 * Next reassessment = the latest scored assessment + the interval (calendar days, local time).
 * `days` is the number of days until the due date (upcoming) or since it (overdue).
 */
export function reassessmentFor(
  summaries: readonly AssessmentSummary[],
  intervalDays: number,
  now: Date,
  type?: AssessmentType,
): ReassessmentState {
  const interval = Number.isFinite(intervalDays) && intervalDays > 0 ? Math.round(intervalDays) : 28;
  const last = summaries.filter((s) => isScored(s) && (!type || s.type === type)).sort(newestFirst)[0];
  if (!last) return { status: 'none' };
  const lastDate = toDate(last.createdAt);
  if (!lastDate) return { status: 'none' };
  const dueDate = addLocalDays(lastDate, interval);
  const until = calendarDaysBetween(now, dueDate);
  const base = { dueDate, lastAt: last.createdAt, lastId: last.id };
  if (until > 0) return { status: 'upcoming', days: until, ...base };
  if (until === 0) return { status: 'due_today', days: 0, ...base };
  return { status: 'overdue', days: -until, ...base };
}

export function reassessmentText(state: ReassessmentState): string {
  switch (state.status) {
    case 'none':
      return 'Set after your first scored assessment';
    case 'due_today':
      return 'Due today';
    case 'upcoming':
      return state.days === 1 ? 'Due tomorrow' : `Due in ${state.days} days`;
    case 'overdue':
      return state.days === 1 ? 'Overdue by 1 day' : `Overdue by ${state.days} days`;
  }
}

// ───────────────────────────── loaders ─────────────────────────────

/** Pages of 50: the most the API accepts (GET /v1/assessments, limit 1..50); the device store allows the same. */
export const SUMMARY_PAGE_SIZE = 50;

/** Every assessment summary on record (newest first), following cursors up to `max`. */
export async function loadAllSummaries(repo: Repository, max = MAX_LOADED_ASSESSMENTS): Promise<AssessmentSummary[]> {
  const out: AssessmentSummary[] = [];
  let cursor: string | undefined;
  do {
    const page = await repo.listAssessments({ limit: SUMMARY_PAGE_SIZE, cursor });
    out.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor && out.length < max);
  return out.slice(0, max).sort(newestFirst);
}

/**
 * Number of capture sessions the recovery page can act on: unfinished recordings plus recordings whose analysis
 * failed (current account only). 0 when the session store is unavailable.
 */
export async function countUnfinishedSessions(): Promise<number> {
  try {
    const list = await getSessionStore().listRecoverable();
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}
