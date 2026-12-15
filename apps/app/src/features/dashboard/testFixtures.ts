/** Test-only builders for records used by the app-records unit tests. Not imported by production code. */
import type { AssessmentRecord, AssessmentSummary, AssessmentType, MetricValue, RiskCategory, RoutineLog } from '@moveguard/core';

interface SummaryOpts {
  id: string;
  type?: AssessmentType;
  createdAt: string;
  score?: number;
  category?: RiskCategory;
  status?: 'scored' | 'retake_required' | 'unavailable';
}

export function summary({ id, type = 'squat', createdAt, score, category, status = 'scored' }: SummaryOpts): AssessmentSummary {
  const scored = status === 'scored';
  return {
    id,
    type,
    view: 'frontal',
    createdAt,
    status: status === 'retake_required' ? 'retake_required' : 'completed',
    risk: {
      status,
      ...(scored ? { score: score ?? 40, category: category ?? 'moderate' } : {}),
      confidence: 0.8,
      confidenceLevel: 'high',
      source: 'heuristic-dev',
    },
    tagIds: [],
  };
}

export function record(opts: SummaryOpts & { metrics?: MetricValue[] }): AssessmentRecord {
  const s = summary(opts);
  return {
    id: s.id,
    clientSessionId: `session-${s.id}`,
    type: s.type,
    view: s.view,
    protocolVersion: 'p1',
    createdAt: s.createdAt,
    startedAt: s.createdAt,
    completedAt: s.createdAt,
    status: s.status,
    features: {
      analysisVersion: 'analysis-v1',
      assessmentType: s.type,
      view: s.view,
      metrics: opts.metrics ?? [],
      reps: [],
      tracking: {
        frameCount: 100,
        durationMs: 5000,
        validFrameRatio: 1,
        meanVisibility: 0.9,
        lowerLimbVisibility: 0.9,
        longestGapMs: 0,
        jitter: 0.01,
        detectedView: 'frontal',
        viewScore: 1,
        validReps: 5,
        requiredReps: 5,
        confidence: 0.8,
        confidenceLevel: 'high',
      },
      scale: null,
    },
    risk: { ...s.risk, tags: [], limitations: ['Development heuristic, not validated.'] },
    explanation: { source: 'template', summary: 'Summary.', observations: [], nextSteps: [], disclaimer: 'Not a diagnosis.' },
    replay: { fps: 15, t: [], landmarks: [], keyFrames: [], video: { width: 1280, height: 720, mirrored: false } },
    painReported: false,
  };
}

export function routineLog(id: string, startedAt: string, status: RoutineLog['status'] = 'completed'): RoutineLog {
  return {
    id,
    routineId: 'routine-1',
    clientLogId: `00000000-0000-4000-8000-${id.padStart(12, '0').slice(-12)}`,
    startedAt,
    completedAt: status === 'completed' ? startedAt : null,
    status,
    items: [
      { exerciseId: 'a', setsCompleted: 2, skipped: false },
      { exerciseId: 'b', setsCompleted: status === 'completed' ? 2 : 0, skipped: status !== 'completed' },
    ],
  };
}
