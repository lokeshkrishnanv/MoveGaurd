import type { AssessmentRecord } from '@moveguard/core';
import type { CoachAssessmentInput } from './types';

/** Mirrors the server limits in apps/app/api/_lib/coach-input.ts. */
export const COACH_CLIENT_LIMITS = { tags: 12, metrics: 60, routineExercises: 30, questionChars: 400, historyTurns: 6, historyTextChars: 900 } as const;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const round = (v: number, d: number): number => Math.round(v * 10 ** d) / 10 ** d;

/**
 * Builds the minimal, non-identifying summary sent to the AI coach: assessment type/view/status, the risk summary,
 * tags and measured values. Never includes ids, timestamps, names, raw landmarks, replay data or reviewer details.
 */
export function toCoachInput(record: AssessmentRecord, routineExerciseIds: string[] = []): CoachAssessmentInput {
  const risk = record.risk;
  const scored = risk.status === 'scored';
  const tags = (risk.tags ?? []).slice(0, COACH_CLIENT_LIMITS.tags).map((t) => ({
    id: t.id,
    ...(t.side ? { side: t.side } : {}),
    severity: round(clamp(Number.isFinite(t.severity) ? t.severity : 0, 0, 1), 2),
  }));
  const metrics = (record.features?.metrics ?? [])
    .filter((m) => typeof m.value === 'number' && Number.isFinite(m.value))
    .slice(0, COACH_CLIENT_LIMITS.metrics)
    .map((m) => ({ id: m.id, ...(m.side ? { side: m.side } : {}), value: round(m.value as number, 4), unit: m.unit }));
  const ids = [...new Set(routineExerciseIds.filter((id) => typeof id === 'string' && /^[a-z0-9_]{1,64}$/.test(id)))];
  return {
    type: record.type,
    view: record.view,
    status: record.status,
    risk: {
      status: risk.status,
      ...(scored && typeof risk.score === 'number' && Number.isFinite(risk.score) ? { score: Math.round(clamp(risk.score, 0, 100)) } : {}),
      ...(scored && risk.category ? { category: risk.category } : {}),
      confidenceLevel: risk.confidenceLevel,
      source: risk.source,
    },
    tags,
    metrics,
    painReported: record.painReported === true,
    routineExerciseIds: ids.slice(0, COACH_CLIENT_LIMITS.routineExercises),
  };
}
