/**
 * Grounded template explanations (ANALYSIS_SPEC §11): only the assessment type, the produced tags with sides and
 * the measured values. Calm, non-diagnostic language (MASTER_PROMPT Part 8).
 */
import type { AssessmentType, Explanation, ExplanationObservation, FeatureSet, MovementTag, RetakeReason, RiskResult } from '../types';
import { getErrorTag } from './tags';
import { formatMetricValue, metricValuePhrase } from './format';

export const TYPE_LABELS: Readonly<Record<AssessmentType, string>> = {
  jump_landing: 'jump landing',
  squat: 'squat',
  single_leg_squat: 'single-leg squat',
  running: 'running',
};

const PHASES: Readonly<Record<AssessmentType, string>> = {
  jump_landing: 'during landing',
  squat: 'during the squat',
  single_leg_squat: 'during the single-leg squat',
  running: 'while running',
};

const RETAKE_TEXT: Readonly<Record<RetakeReason, string>> = {
  low_confidence: 'Tracking confidence was too low for a reliable result.',
  insufficient_metrics: 'Too few measurements could be taken from this recording.',
  insufficient_tracking: 'Your body was not tracked clearly enough.',
  no_valid_reps: 'We could not detect enough complete repetitions.',
  view_mismatch: 'The camera angle did not match the one this assessment needs.',
};

export const EXPLANATION_DISCLAIMER =
  'This is a movement screening result, not a diagnosis, and it does not predict injury. The score comes from a development heuristic that has not been clinically validated.';

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Observation sentence for one tag, using the strongest contributing metric's measured value. */
export function observationFor(tag: MovementTag, features: FeatureSet): ExplanationObservation {
  const def = getErrorTag(tag.id);
  let valueText = '';
  for (const id of tag.metricIds) {
    const m = features.metrics.find((x) => x.id === id && x.value !== null && (x.side === tag.side || x.side === undefined || tag.side === undefined));
    const sided = features.metrics.find((x) => x.id === id && x.side === tag.side && x.value !== null);
    const pick = sided ?? m;
    if (pick && pick.value !== null) {
      valueText = `${metricValuePhrase(id)} ${formatMetricValue(pick.value, pick.unit)}`;
      break;
    }
  }
  const template = !tag.side && def.observationNoSide ? def.observationNoSide : def.observation;
  let text = template
    .replace('{side}', tag.side ?? '')
    .replace('{phase}', PHASES[features.assessmentType] ?? '')
    .replace('{value}', valueText);
  if (!valueText) text = text.replace(/\s*\(\s*\)/, '');
  text = capitalise(text.replace(/\s{2,}/g, ' ').replace(/\s+([.,)])/g, '$1'));
  const obs: ExplanationObservation = { tagId: tag.id, text };
  if (tag.side) obs.side = tag.side;
  return obs;
}

function summaryFor(features: FeatureSet, risk: RiskResult): string {
  const label = TYPE_LABELS[features.assessmentType] ?? 'movement';
  if (risk.status === 'retake_required') {
    const why = (risk.retakeReasons ?? []).map((r) => RETAKE_TEXT[r]).filter(Boolean);
    return [`We could not produce a reliable result from this ${label} recording.`, ...why.slice(0, 2), 'Please record it again.'].join(' ');
  }
  if (risk.status !== 'scored' || risk.score === undefined || !risk.category) {
    return `A score is not available for this ${label} assessment right now. Your measurements are still shown below.`;
  }
  const n = risk.tags.length;
  const patterns =
    n === 0
      ? 'No movement patterns stood out above the screening thresholds.'
      : n === 1
        ? 'One movement pattern stood out and is worth working on.'
        : `${n} movement patterns stood out and are worth working on.`;
  return `Your ${label} assessment scored ${risk.score} out of 100 on the development screening scale, in the ${risk.category} range. ${patterns}`;
}

function nextStepsFor(features: FeatureSet, risk: RiskResult, painReported: boolean, retestWeeks: number): string[] {
  const steps: string[] = [];
  if (painReported) {
    steps.push('Because you reported pain, please speak with a qualified healthcare professional, such as a physiotherapist or doctor, before relying on this result or starting new exercises.');
    steps.push('No exercise routine was generated for this assessment because pain was reported.');
  }
  if (risk.status === 'retake_required') {
    const reasons = risk.retakeReasons ?? [];
    if (reasons.includes('view_mismatch')) {
      steps.push(features.view === 'sagittal' ? 'Place the camera side-on to you, as shown in the setup guide.' : 'Place the camera directly in front of you, as shown in the setup guide.');
    }
    if (reasons.some((r) => r === 'low_confidence' || r === 'insufficient_tracking' || r === 'insufficient_metrics')) {
      steps.push('Use good lighting, wear fitted clothing and keep your whole body in the frame from head to feet.');
    }
    if (reasons.includes('no_valid_reps')) steps.push('Complete the full number of repetitions at a steady, controlled pace.');
    steps.push('Record the assessment again when you are ready.');
    return steps;
  }
  steps.push(risk.tags.length ? 'Review the replay to see the highlighted moments in your movement.' : 'Review the replay to see how you moved.');
  if (!painReported) steps.push('Work through your recommended routine, which focuses on the patterns found in this assessment.');
  steps.push(`Re-test in ${retestWeeks} weeks to compare with this result.`);
  return steps;
}

/** Grounded template explanation from tags + measured values only. */
export function buildTemplateExplanation(features: FeatureSet, risk: RiskResult, opts: { painReported: boolean; retestWeeks?: number }): Explanation {
  const retestWeeks = opts.retestWeeks && opts.retestWeeks > 0 ? Math.round(opts.retestWeeks) : 4;
  return {
    source: 'template',
    summary: summaryFor(features, risk),
    observations: risk.status === 'scored' ? risk.tags.map((t) => observationFor(t, features)) : [],
    nextSteps: nextStepsFor(features, risk, !!opts.painReported, retestWeeks),
    disclaimer: EXPLANATION_DISCLAIMER,
  };
}
