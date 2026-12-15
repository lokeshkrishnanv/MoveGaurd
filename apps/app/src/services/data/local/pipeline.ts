/**
 * On-device processing of a recorded session (local mode). Mirrors the server pipeline in
 * services/api/app/services/assessments.py: features → heuristic score → template explanation →
 * baseline comparison → routine plan (unless pain reported) → replay.
 */
import {
  ANALYSIS_VERSION,
  buildReplay,
  buildTemplateExplanation,
  compareToBaseline,
  extractFeatures,
  planRoutine,
  scoreHeuristic,
  type AssessmentRecord,
  type ExperienceLevel,
  type FeatureSet,
  type RecordedSession,
  type RoutinePlan,
} from '@moveguard/core';

export interface PipelineContext {
  id: string;
  now: Date;
  /** The baseline record for this assessment type, if one is set */
  baseline?: AssessmentRecord | null;
  experienceLevel?: ExperienceLevel;
}

export interface PipelineResult {
  record: AssessmentRecord;
  routine: RoutinePlan | null;
}

/** Client features are reused only when computed by the same analysis version for the same kind of session. */
export function canReuseFeatures(session: RecordedSession, clientFeatures: FeatureSet | null | undefined): clientFeatures is FeatureSet {
  return (
    !!clientFeatures &&
    clientFeatures.analysisVersion === ANALYSIS_VERSION &&
    clientFeatures.assessmentType === session.type &&
    clientFeatures.view === session.view &&
    Array.isArray(clientFeatures.metrics)
  );
}

export function processSessionOnDevice(
  session: RecordedSession,
  clientFeatures: FeatureSet | null | undefined,
  ctx: PipelineContext,
): PipelineResult {
  const features = canReuseFeatures(session, clientFeatures) ? clientFeatures : extractFeatures(session);
  const risk = scoreHeuristic(features);
  const explanation = buildTemplateExplanation(features, risk, { painReported: session.painReported });
  const scored = risk.status === 'scored';

  const base = ctx.baseline;
  const baselineComparison =
    scored && base && base.type === session.type && base.view === features.view && base.status === 'completed'
      ? compareToBaseline(features, risk.score, {
          assessmentId: base.id,
          date: base.createdAt,
          features: base.features,
          score: base.risk.score,
        })
      : undefined;

  let routine: RoutinePlan | null = null;
  if (scored && !session.painReported) {
    const planned = planRoutine({
      tags: risk.tags,
      painReported: false,
      experienceLevel: ctx.experienceLevel,
      sourceAssessmentId: ctx.id,
      seed: ctx.id,
      now: () => ctx.now,
    });
    if (planned.status === 'planned' && planned.plan) routine = planned.plan;
  }

  const nowIso = ctx.now.toISOString();
  const record: AssessmentRecord = {
    id: ctx.id,
    clientSessionId: session.clientSessionId,
    type: session.type,
    view: session.view,
    protocolVersion: session.protocolVersion,
    createdAt: nowIso,
    startedAt: session.startedAt,
    completedAt: session.completedAt ?? nowIso,
    status: scored ? 'completed' : 'retake_required',
    features,
    risk,
    explanation,
    replay: buildReplay(session, features),
    painReported: session.painReported,
  };
  if (baselineComparison) record.baselineComparison = baselineComparison;
  if (routine) record.routineId = routine.id;
  return { record, routine };
}
