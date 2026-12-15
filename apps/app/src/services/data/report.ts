/**
 * PassportReport assembly from the person's own records. Mirrors services/api/app/services/reports.py so a report
 * built on this device matches what the server would produce for the same data.
 */
import {
  ASSESSMENT_TYPES,
  computeAdherence,
  getErrorTag,
  type AssessmentRecord,
  type PassportCreate,
  type PassportReport,
  type RoutineLog,
  type UserProfile,
} from '@moveguard/core';

export const REPORT_NOTICE =
  'Screening summary. Not a diagnosis. Results come from a camera-based movement screen and are not an injury probability.';
export const MAX_REPORT_ASSESSMENTS = 100;

type ReportItem = PassportReport['assessments'][number];
type ProgressItem = PassportReport['progress']['byType'][number];

export interface ReportInput {
  /** Records in scope (any order). */
  records: AssessmentRecord[];
  profile: UserProfile | null;
  include: PassportCreate['include'];
  logs: RoutineLog[];
  now: Date;
}

const newestFirst = (a: AssessmentRecord, b: AssessmentRecord) =>
  a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1;

function tagLabel(id: ReportItem['tags'][number]['id']): string {
  try {
    return getErrorTag(id).label;
  } catch {
    return id.replace(/_/g, ' ');
  }
}

export function reportItem(record: AssessmentRecord): ReportItem {
  const risk = record.risk;
  return {
    id: record.id,
    type: record.type,
    view: record.view,
    createdAt: record.createdAt,
    risk: {
      status: risk.status,
      ...(risk.score !== undefined ? { score: risk.score } : {}),
      ...(risk.category !== undefined ? { category: risk.category } : {}),
      confidence: risk.confidence,
      confidenceLevel: risk.confidenceLevel,
      source: risk.source,
      limitations: [...risk.limitations],
    },
    keyMeasurements: record.features.metrics
      .filter((m) => m.value !== null)
      .map(({ perRep: _perRep, ...metric }) => metric),
    tags: risk.tags.map((t) => ({ id: t.id, label: tagLabel(t.id), ...(t.side ? { side: t.side } : {}) })),
    explanationSummary: record.explanation?.summary ?? '',
  };
}

export function reportProgress(records: AssessmentRecord[]): ProgressItem[] {
  const grouped = new Map<string, { count: number; scored: [string, number][] }>();
  for (const r of [...records].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0))) {
    const entry = grouped.get(r.type) ?? { count: 0, scored: [] };
    entry.count += 1;
    if (r.status === 'completed' && typeof r.risk.score === 'number') entry.scored.push([r.createdAt, r.risk.score]);
    grouped.set(r.type, entry);
  }
  const out: ProgressItem[] = [];
  for (const type of ASSESSMENT_TYPES) {
    const entry = grouped.get(type);
    if (!entry) continue;
    const item: ProgressItem = { type, count: entry.count };
    if (entry.scored.length) {
      const [firstAt, first] = entry.scored[0];
      const [latestAt, latest] = entry.scored[entry.scored.length - 1];
      Object.assign(item, { firstScore: first, latestScore: latest, firstAt, latestAt });
      if (entry.scored.length >= 2) item.deltaScore = latest - first;
    }
    out.push(item);
  }
  return out;
}

export function reportRoutines(logs: RoutineLog[], now: Date): PassportReport['routines'] {
  const completed = logs.filter((l) => l.status === 'completed');
  const out: PassportReport['routines'] = { completedSessions: completed.length };
  const last = completed.map((l) => l.completedAt ?? l.startedAt).sort().pop();
  if (last) out.lastCompletedAt = last;
  const since = new Date(now.getTime() - 29 * 86_400_000).toISOString();
  try {
    const summary = computeAdherence(
      logs.filter((l) => l.startedAt >= since),
      28,
      now,
    );
    if (summary.plannedSessions) out.adherence28d = Math.round((summary.completedSessions / summary.plannedSessions) * 100) / 100;
  } catch {
    // adherence is optional in the report
  }
  return out;
}

export function assemblePassportReport(input: ReportInput): PassportReport {
  const records = [...input.records].sort(newestFirst).slice(0, MAX_REPORT_ASSESSMENTS);
  const subject: PassportReport['subject'] = {};
  const p = input.profile;
  if (p) {
    if (input.include.displayName && p.displayName) subject.displayName = p.displayName;
    if (input.include.activityContexts) subject.activityContexts = [...p.activityContexts];
    if (input.include.experienceLevel) subject.experienceLevel = p.experienceLevel;
  }
  const ids = new Set(records.map((r) => r.id));
  return {
    generatedAt: input.now.toISOString(),
    subject,
    assessments: records.map(reportItem),
    progress: { byType: reportProgress(records) },
    routines: reportRoutines(input.logs, input.now),
    reviews: records.flatMap((r) => (r.review && ids.has(r.review.assessmentId) ? [r.review] : [])),
    notice: REPORT_NOTICE,
  };
}

/** Records selected by a report request (scope "all" or the listed ids). */
export function recordsInScope(
  all: AssessmentRecord[],
  input: Pick<PassportCreate, 'scope' | 'assessmentIds'>,
): AssessmentRecord[] {
  if (input.scope === 'all') return all;
  const wanted = new Set(input.assessmentIds);
  return all.filter((r) => wanted.has(r.id));
}
