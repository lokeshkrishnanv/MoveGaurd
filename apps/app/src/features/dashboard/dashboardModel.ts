/** Dashboard view-model: turns real repository data into what the page shows. Pure and unit-tested. */
import {
  ASSESSMENT_TYPES,
  type AdherenceSummary,
  type AssessmentSummary,
  type AssessmentType,
  type RiskCategory,
  type RoutineLog,
  type RoutinePlan,
} from '@moveguard/core';
import { DEFAULT_DISPLAY_NAME } from '../onboarding/onboardingProfile';
import {
  currentStreak,
  formatDate,
  isRetake,
  isScored,
  newestFirst,
  oldestFirst,
  plural,
  reassessmentFor,
  typeLabel,
  type ReassessmentState,
} from './records';

/** At most this many scores per sparkline. */
export const SPARKLINE_POINTS = 8;
export const ACTIVITY_LIMIT = 6;

const CATEGORY_LABELS: Record<RiskCategory, string> = { low: 'Low', moderate: 'Moderate', elevated: 'Elevated' };

export interface DashboardInput {
  displayName: string | null | undefined;
  summaries: readonly AssessmentSummary[];
  routine: RoutinePlan | null;
  /** null when it could not be loaded */
  adherence: AdherenceSummary | null;
  logs: readonly RoutineLog[];
  intervalDays: number;
  unfinishedCount: number;
  now: Date;
}

export interface TypeProgress {
  type: AssessmentType;
  label: string;
  count: number;
  scoredCount: number;
  /** Latest scores, oldest first (at most SPARKLINE_POINTS) */
  values: number[];
  latest: number | null;
  /** latest − first scored assessment of this type (needs two scored) */
  change: number | null;
  firstAt: string | null;
  /** Shown instead of a sparkline when fewer than two scored assessments exist */
  explanation: string | null;
}

export interface ActivityItem {
  id: string;
  kind: 'assessment' | 'routine';
  at: string;
  title: string;
  detail: string;
  href?: string;
}

export type RoutineSummary =
  | { kind: 'plan'; itemCount: number; minutes: number; sourceLabel: string; note?: string }
  | { kind: 'none'; reason: string };

export interface AdherenceView {
  days: number;
  completed: number;
  partial: number;
  streak: number;
  hasAny: boolean;
}

export interface DashboardModel {
  greeting: string;
  isEmpty: boolean;
  /** Most recent assessment of any status */
  last: AssessmentSummary | null;
  /** Most recent scored assessment */
  latestScored: AssessmentSummary | null;
  lastIsRetake: boolean;
  progress: TypeProgress[];
  reassessment: ReassessmentState;
  routine: RoutineSummary;
  adherence: AdherenceView | null;
  activity: ActivityItem[];
  showRecovery: boolean;
  unfinishedCount: number;
}

/** The person's chosen name, or null for the default placeholder name (so the greeting stays natural). */
export function personalName(displayName: string | null | undefined): string | null {
  const name = (displayName ?? '').trim().replace(/\s+/g, ' ');
  if (!name || name.toLowerCase() === DEFAULT_DISPLAY_NAME.toLowerCase()) return null;
  return name;
}

export function greetingFor(displayName: string | null | undefined, isEmpty: boolean): string {
  const name = personalName(displayName);
  if (isEmpty) return name ? `Welcome to MoveGuard, ${name}` : 'Welcome to MoveGuard';
  return name ? `Welcome back, ${name}` : 'Welcome back';
}

export function assessmentResultText(s: AssessmentSummary): string {
  if (isRetake(s)) return 'Retake needed';
  if (isScored(s)) {
    const category = s.risk.category ? `${CATEGORY_LABELS[s.risk.category]}, ` : '';
    return `${category}score ${Math.round(s.risk.score as number)}`;
  }
  return 'Score unavailable';
}

export function progressByType(summaries: readonly AssessmentSummary[]): TypeProgress[] {
  const out: TypeProgress[] = [];
  for (const type of ASSESSMENT_TYPES) {
    const ofType = summaries.filter((s) => s.type === type);
    if (!ofType.length) continue;
    const scored = ofType.filter(isScored).sort(oldestFirst);
    const scores = scored.map((s) => Math.round(s.risk.score as number));
    const label = typeLabel(type);
    const enough = scores.length >= 2;
    const retakes = ofType.filter(isRetake).length;
    out.push({
      type,
      label,
      count: ofType.length,
      scoredCount: scores.length,
      values: scores.slice(-SPARKLINE_POINTS),
      latest: scores.length ? scores[scores.length - 1] : null,
      change: enough ? scores[scores.length - 1] - scores[0] : null,
      firstAt: scored.length ? scored[0].createdAt : null,
      explanation: enough
        ? null
        : scores.length === 1
          ? `One scored ${label.toLowerCase()} assessment so far. Take another to see a trend.`
          : `No scored ${label.toLowerCase()} assessment yet.${retakes ? ` ${plural(retakes, 'attempt')} needed a retake.` : ''}`,
    });
  }
  return out;
}

/** Plain words for a score change; lower scores mean less concern. */
export function changeText(change: number | null, firstAt: string | null): string | null {
  if (change === null || !firstAt) return null;
  const since = `since ${formatDate(firstAt)}`;
  if (change === 0) return `No change ${since}`;
  const points = plural(Math.abs(change), 'point');
  return change < 0 ? `Down ${points} ${since}` : `Up ${points} ${since}`;
}

function routineLogText(log: RoutineLog): { title: string; detail: string } {
  const total = log.items.length;
  const done = log.items.filter((i) => !i.skipped && i.setsCompleted > 0).length;
  const detail = total ? `${done} of ${plural(total, 'exercise')} done` : 'No exercises recorded';
  switch (log.status) {
    case 'completed':
      return { title: 'Routine completed', detail };
    case 'partial':
      return { title: 'Routine partly completed', detail };
    default:
      return { title: 'Routine skipped', detail: 'Marked as skipped' };
  }
}

export function recentActivity(
  summaries: readonly AssessmentSummary[],
  logs: readonly RoutineLog[],
  limit = ACTIVITY_LIMIT,
): ActivityItem[] {
  const items: ActivityItem[] = [
    ...summaries.map<ActivityItem>((s) => ({
      id: `a-${s.id}`,
      kind: 'assessment',
      at: s.createdAt,
      title: `${typeLabel(s.type)} assessment`,
      detail: assessmentResultText(s),
      href: `/results/${encodeURIComponent(s.id)}`,
    })),
    ...logs.map<ActivityItem>((l) => ({ id: `r-${l.id}`, kind: 'routine', at: l.completedAt ?? l.startedAt, ...routineLogText(l) })),
  ];
  return items.sort((a, b) => (a.at === b.at ? (a.id < b.id ? 1 : -1) : a.at < b.at ? 1 : -1)).slice(0, limit);
}

export function routineSummary(routine: RoutinePlan | null, summaries: readonly AssessmentSummary[]): RoutineSummary {
  if (routine) {
    const sourceLabel =
      routine.source === 'clinician' ? (routine.assignedByLabel ?? 'Assigned by your physiotherapist') : 'Planned from your assessment results';
    return {
      kind: 'plan',
      itemCount: routine.items.length,
      minutes: Math.max(1, Math.round(routine.totalSec / 60)),
      sourceLabel,
      ...(routine.note ? { note: routine.note } : {}),
    };
  }
  const last = [...summaries].sort(newestFirst)[0];
  if (!last) return { kind: 'none', reason: 'Your routine is planned from your first scored assessment.' };
  if (isRetake(last)) return { kind: 'none', reason: 'Your latest assessment needs a retake, so no routine was planned from it.' };
  return {
    kind: 'none',
    reason: 'No routine is active. A routine is not planned when pain is reported during an assessment. You can still browse the exercise library.',
  };
}

export function buildDashboardModel(input: DashboardInput): DashboardModel {
  const sorted = [...input.summaries].sort(newestFirst);
  const last = sorted[0] ?? null;
  const latestScored = sorted.find(isScored) ?? null;
  const isEmpty = sorted.length === 0;
  const adherence = input.adherence
    ? {
        days: input.adherence.days,
        completed: input.adherence.completedSessions,
        partial: input.adherence.partialSessions,
        streak: currentStreak(input.adherence),
        hasAny: input.adherence.completedSessions + input.adherence.partialSessions > 0 || input.logs.length > 0,
      }
    : null;
  return {
    greeting: greetingFor(input.displayName, isEmpty),
    isEmpty,
    last,
    latestScored,
    lastIsRetake: last ? isRetake(last) : false,
    progress: progressByType(sorted),
    reassessment: reassessmentFor(sorted, input.intervalDays, input.now),
    routine: routineSummary(input.routine, sorted),
    adherence,
    activity: recentActivity(sorted, input.logs),
    showRecovery: input.unfinishedCount > 0,
    unfinishedCount: input.unfinishedCount,
  };
}
