/**
 * View model of one shared assessment for its verified clinician (ClinicianAssessmentPage). Pure functions, written
 * about the athlete in the third person. Only what the API returned is shown: the replay and the pain answer exist
 * only when the athlete included them in the share.
 */
import {
  formatMetricValue,
  getErrorTag,
  metricLabel,
  type ClinicianAssessment,
  type ClinicianReview,
  type MetricReason,
  type MetricValue,
  type MovementTag,
  type RetakeReason,
  type RiskCategory,
} from '@moveguard/core';
import type { BaselineCompareItem } from '@moveguard/ui';
import { SAFE_MESSAGES } from '../../services/api/errors';
import { ApiError, OfflineError } from '../../services/data/types';
import { userMessage } from '../../services/data/userMessage';
import { buildMetricGroups, severityWord, type SeverityWord } from '../assessment/results/resultsModel';
import { formatDate, typeLabel } from '../dashboard/records';
import { compactMetricValue } from '../progress/progressModel';

export const CATEGORY_LABELS: Readonly<Record<RiskCategory, string>> = { low: 'Low', moderate: 'Moderate', elevated: 'Elevated' };
export const RISK_CATEGORIES: readonly RiskCategory[] = ['low', 'moderate', 'elevated'];

/** Where a shared assessment opens for its clinician (ClinicianAssessmentPage). */
export function sharedAssessmentPath(grantId: string, assessmentId: string): string {
  return `/clinician/athletes/${encodeURIComponent(grantId)}/assessments/${encodeURIComponent(assessmentId)}`;
}

export function assessmentTitle(a: Pick<ClinicianAssessment, 'type' | 'createdAt'>): string {
  return `${typeLabel(a.type)}, ${formatDate(a.createdAt)}`;
}

export function viewText(view: ClinicianAssessment['view']): string {
  return view === 'frontal' ? 'Front view' : 'Side view';
}

/** A completed assessment with a usable score and category (the only kind that can be reviewed). */
export function isScoredAssessment(a: Pick<ClinicianAssessment, 'status' | 'risk'>): boolean {
  return a.status === 'completed' && a.risk.status === 'scored' && typeof a.risk.score === 'number' && Boolean(a.risk.category);
}

const scoredTags = (a: Pick<ClinicianAssessment, 'risk'>): readonly MovementTag[] => (a.risk.status === 'scored' ? a.risk.tags : []);

// ───────────────────────────── measurements ─────────────────────────────

const MISSING_TEXT: Readonly<Record<MetricReason, string>> = {
  insufficient_tracking: 'Not measured: the body was not tracked clearly enough',
  not_applicable_for_view: 'Not measured from this camera view',
  not_detected: 'Not measured: the movement was not detected',
  insufficient_reps: 'Not measured: too few repetitions',
};

export interface MeasurementRow {
  key: string;
  label: string;
  /** "Left", "Right" or "" */
  side: string;
  value: string;
  /** Why it is missing, or that it is reported only */
  note: string | null;
  /** Past the screening threshold for a movement pattern */
  flagged: boolean;
}

export interface MeasurementGroup {
  title: string;
  rows: MeasurementRow[];
}

const sideOrder = (m: MetricValue): number => (m.side === 'left' ? 0 : m.side === 'right' ? 1 : 2);

function isFlagged(tags: readonly MovementTag[], m: MetricValue): boolean {
  return tags.some((t) => t.metricIds.includes(m.id) && (!t.side || !m.side || t.side === m.side));
}

function valueText(m: MetricValue): string {
  if (m.value === null || !Number.isFinite(m.value)) return 'Not measured';
  const text = formatMetricValue(m.value, m.unit);
  // Weight shift carries its direction as the side; it is not a per-side measurement.
  return m.id === 'lateral_weight_shift' && m.side ? `${text} toward the ${m.side}` : text;
}

/** Every measurement of the assessment, grouped like the athlete's results page. */
export function measurementGroups(a: Pick<ClinicianAssessment, 'features' | 'risk'>): MeasurementGroup[] {
  const tags = scoredTags(a);
  return buildMetricGroups(a.features, tags).map((group) => ({
    title: group.title,
    rows: group.rows.flatMap((row) =>
      a.features.metrics
        .filter((m) => m.id === row.id)
        .sort((x, y) => sideOrder(x) - sideOrder(y))
        .map((m) => {
          const missing = m.value === null || !Number.isFinite(m.value);
          return {
            key: `${m.id}-${m.side ?? 'both'}`,
            label: row.label,
            side: m.side && m.id !== 'lateral_weight_shift' ? (m.side === 'left' ? 'Left' : 'Right') : '',
            value: valueText(m),
            note: missing ? (m.reason ? MISSING_TEXT[m.reason] : 'Not measured') : row.reportedOnly ? 'Reported only, not scored' : null,
            flagged: !missing && isFlagged(tags, m),
          };
        }),
    ),
  }));
}

// ───────────────────────────── movement patterns ─────────────────────────────

export interface PatternItem {
  key: string;
  label: string;
  /** "Left side", "Right side" or "Both sides" */
  sideText: string;
  severity: SeverityWord;
  measurements: { label: string; value: string }[];
}

function tagLabel(tag: MovementTag): string {
  try {
    return getErrorTag(tag.id).label;
  } catch {
    return tag.id.replace(/_/g, ' ');
  }
}

/** Movement patterns that stood out above the screening thresholds, with the measurements behind them. */
export function patternItems(a: Pick<ClinicianAssessment, 'features' | 'risk'>): PatternItem[] {
  return scoredTags(a).map((tag, i) => {
    const measurements: PatternItem['measurements'] = [];
    for (const id of tag.metricIds) {
      const m =
        a.features.metrics.find((x) => x.id === id && x.side === tag.side && x.value !== null) ??
        a.features.metrics.find((x) => x.id === id && x.value !== null && (!x.side || !tag.side));
      if (!m || m.value === null) continue;
      const side = m.side && m.id !== 'lateral_weight_shift' ? `, ${m.side}` : '';
      measurements.push({ label: `${metricLabel(id)}${side}`, value: valueText(m) });
    }
    return {
      key: `${tag.id}-${tag.side ?? 'both'}-${i}`,
      label: tagLabel(tag),
      sideText: tag.side === 'left' ? 'Left side' : tag.side === 'right' ? 'Right side' : 'Both sides',
      severity: severityWord(tag.severity),
      measurements,
    };
  });
}

// ───────────────────────────── tracking and retakes ─────────────────────────────

const pct = (v: number) => `${Math.round(Math.min(1, Math.max(0, v)) * 100)}%`;

/** Facts about how well the camera tracked the athlete (what the confidence rests on). */
export function trackingFacts(a: Pick<ClinicianAssessment, 'type' | 'view' | 'features'>): string[] {
  const t = a.features.tracking;
  if (!t || t.frameCount === 0) return ['No body positions were recorded.'];
  const out = [`Whole body tracked in ${pct(t.validFrameRatio)} of the recording.`];
  if (t.requiredReps > 0) {
    out.push(
      a.type === 'running'
        ? t.validReps >= t.requiredReps
          ? 'Enough complete strides were detected.'
          : 'Fewer complete strides were detected than this assessment asks for.'
        : `${t.validReps} of ${t.requiredReps} requested repetitions were complete enough to measure.`,
    );
  }
  if (t.longestGapMs >= 500) out.push(`Tracking dropped out for up to ${(t.longestGapMs / 1000).toFixed(1)} s at a time.`);
  if (t.viewScore === 0) out.push(`The camera angle did not match the ${viewText(a.view).toLowerCase()} this assessment needs.`);
  else if (t.viewScore < 1) out.push('The camera angle was hard to confirm.');
  if (t.jitter > 0.015) out.push('The tracked points were unsteady.');
  return out;
}

const RETAKE_TEXT: Readonly<Record<RetakeReason, string>> = {
  low_confidence: 'Tracking confidence was too low for a reliable result.',
  insufficient_metrics: 'Too few measurements could be taken.',
  insufficient_tracking: 'The body was not tracked clearly enough.',
  no_valid_reps: 'No complete repetitions were detected.',
  view_mismatch: 'The camera angle did not match this assessment.',
};

/** Why no score was given (empty when the assessment was scored). */
export function retakeReasons(a: Pick<ClinicianAssessment, 'status' | 'risk'>): string[] {
  if (isScoredAssessment(a)) return [];
  const reasons = (a.risk.retakeReasons ?? []).map((r) => RETAKE_TEXT[r]).filter(Boolean);
  return reasons.length > 0 ? reasons : ['No score was produced for this recording.'];
}

// ───────────────────────────── baseline and pain ─────────────────────────────

/** The comparison with the athlete's baseline (present only when that baseline is shared under the same link). */
export function baselineItems(a: Pick<ClinicianAssessment, 'baselineComparison'>): BaselineCompareItem[] {
  return (a.baselineComparison?.items ?? []).map((i) => ({
    id: `${i.metricId}-${i.side ?? 'both'}`,
    label: metricLabel(i.metricId),
    ...(i.side ? { side: i.side } : {}),
    baseline: i.baseline,
    current: i.current,
    delta: i.delta,
    direction: i.direction,
    formatValue: (v: number) => compactMetricValue(v, i.unit),
  }));
}

export interface PainAnswer {
  shared: boolean;
  text: string;
}

/** The pain answer only when the athlete shared it; otherwise say plainly that it was not shared. */
export function painAnswer(a: Pick<ClinicianAssessment, 'painReported'>): PainAnswer {
  if (typeof a.painReported !== 'boolean') return { shared: false, text: 'The athlete did not share their answer about pain with this link.' };
  return a.painReported
    ? { shared: true, text: 'Yes. Before this assessment, the athlete said they had pain, swelling or an injury in their legs, hips or back.' }
    : { shared: true, text: 'No. Before this assessment, the athlete said they had no pain, swelling or injury in their legs, hips or back.' };
}

// ───────────────────────────── review ─────────────────────────────

/** POST .../review: `rationale` 1 to 1000 characters (docs/API.md). */
export const REVIEW_RATIONALE_MAX = 1000;

export type ReviewDecision = ClinicianReview['decision'];

export interface ReviewDraft {
  decision: ReviewDecision | null;
  overrideCategory: RiskCategory | null;
  rationale: string;
}

export interface ReviewDraftErrors {
  decision?: string;
  overrideCategory?: string;
  rationale?: string;
}

export function emptyReviewDraft(): ReviewDraft {
  return { decision: null, overrideCategory: null, rationale: '' };
}

/** The clinician's earlier review as a draft, for changing it. */
export function draftFromReview(review: ClinicianReview): ReviewDraft {
  return { decision: review.decision, overrideCategory: review.overrideCategory ?? null, rationale: review.rationale };
}

/** Categories a result can be changed to (never the one it already has). */
export function overrideOptions(current: RiskCategory | undefined): RiskCategory[] {
  return RISK_CATEGORIES.filter((c) => c !== current);
}

const characters = (text: string) => Array.from(text).length;

export function validateReview(draft: ReviewDraft, current: RiskCategory | undefined): ReviewDraftErrors {
  const errors: ReviewDraftErrors = {};
  if (!draft.decision) errors.decision = 'Choose whether you agree with the result or change its category.';
  if (draft.decision === 'override' && (!draft.overrideCategory || draft.overrideCategory === current)) {
    errors.overrideCategory = 'Choose the category you would give this result.';
  }
  const rationale = draft.rationale.trim();
  if (!rationale) errors.rationale = 'Write a short reason. The athlete sees it with the review.';
  else if (characters(rationale) > REVIEW_RATIONALE_MAX) errors.rationale = `Use at most ${REVIEW_RATIONALE_MAX} characters.`;
  return errors;
}

export const hasReviewErrors = (errors: ReviewDraftErrors): boolean => Object.values(errors).some(Boolean);

/** The request body: the category only for an override, the reason trimmed. */
export function reviewInput(draft: ReviewDraft): { decision: ReviewDecision; overrideCategory?: RiskCategory; rationale: string } {
  const rationale = draft.rationale.trim();
  if (draft.decision === 'override' && draft.overrideCategory) return { decision: 'override', overrideCategory: draft.overrideCategory, rationale };
  return { decision: 'agree', rationale };
}

/** "You agreed with this result." / "You changed the category to Low." */
export function reviewOutcomeText(review: Pick<ClinicianReview, 'decision' | 'overrideCategory'>): string {
  if (review.decision === 'agree') return 'You agreed with this result.';
  return review.overrideCategory ? `You changed the category to ${CATEGORY_LABELS[review.overrideCategory]}.` : 'You changed the category.';
}

// ───────────────────────────── errors ─────────────────────────────

/** Plain words for a failed clinician request (`what`: e.g. "The review was not saved."). */
export function clinicianErrorText(err: unknown, what: string): string {
  if (err instanceof OfflineError) {
    return err.message === SAFE_MESSAGES.timeout
      ? `MoveGuard did not answer in time. ${what} Check your connection and try again.`
      : `MoveGuard could not be reached. ${what} Check your connection and try again.`;
  }
  if (err instanceof ApiError) {
    switch (err.code) {
      case 'gone':
        return `The athlete revoked this link, or it expired, so you no longer have access. ${what}`;
      case 'forbidden':
        return `This shared passport is not available to your account. ${what}`;
      case 'not_found':
        return `This assessment is no longer part of the shared passport. ${what}`;
      case 'unauthenticated':
        return `Your session has ended. Sign in again, then try again. ${what}`;
      case 'rate_limited':
        return `Too many requests in a short time. ${what} Wait a minute, then try again.`;
      case 'validation_error': {
        const issue = err.details?.[0]?.issue;
        return `${what} ${issue ? `The server said: ${issue}` : 'Check the form and try again.'}`;
      }
      default:
        break;
    }
  }
  return `${what} ${userMessage(err)}`;
}

/** Why a shared passport or assessment could not be opened. */
export function accessProblemText(err: unknown, fallback: string): string {
  if (err instanceof ApiError) {
    if (err.code === 'gone') return 'The athlete revoked this link, or it expired. Their data is no longer available to you.';
    if (err.code === 'forbidden') return 'This shared passport is not available to your account.';
    if (err.code === 'not_found') return 'This could not be found in the shared passport. The athlete may have shared different assessments.';
  }
  return userMessage(err, fallback);
}

/** True when retrying cannot help because access ended. */
export function accessEnded(err: unknown): boolean {
  return err instanceof ApiError && (err.code === 'gone' || err.code === 'forbidden' || err.code === 'not_found');
}
