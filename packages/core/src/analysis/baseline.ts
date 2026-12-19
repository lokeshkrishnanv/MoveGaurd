/** Baseline comparison against the user's own chosen assessment (ANALYSIS_SPEC §8). Never a population norm. */
import type { BaselineComparison, BaselineComparisonItem, BaselineDirection, FeatureSet } from '../types';
import { findComparison, findThreshold } from '../risk/thresholds';

export interface BaselineInput {
  assessmentId: string;
  date: string;
  features: FeatureSet;
  score?: number;
}

/**
 * For metrics present (non-null, same id and side) in both assessments of the same type and view:
 * delta = current − baseline; |delta| < mdc → stable, otherwise improved/worsened by the threshold polarity.
 * Polarity and mdc come from the scoring threshold, or else from the comparison-only list (movement range such as
 * knee flexion, never scored). Metrics with neither have no polarity and are not compared.
 */
export function compareToBaseline(current: FeatureSet, currentScore: number | undefined, baseline: BaselineInput): BaselineComparison {
  const out: BaselineComparison = { baselineAssessmentId: baseline.assessmentId, baselineDate: baseline.date, items: [] };
  const b = baseline.features;
  if (!b || b.assessmentType !== current.assessmentType || b.view !== current.view) return out;
  for (const m of current.metrics) {
    if (m.value === null || !Number.isFinite(m.value)) continue;
    const prev = b.metrics.find((x) => x.id === m.id && x.side === m.side);
    if (!prev || prev.value === null || !Number.isFinite(prev.value)) continue;
    const th = findThreshold(m.id, current.assessmentType) ?? findComparison(m.id, current.assessmentType);
    if (!th) continue;
    const delta = m.value - prev.value;
    let direction: BaselineDirection;
    if (Math.abs(delta) < th.mdc) direction = 'stable';
    else if (th.polarity === 'higher_is_worse') direction = delta > 0 ? 'worsened' : 'improved';
    else direction = delta < 0 ? 'worsened' : 'improved';
    const item: BaselineComparisonItem = { metricId: m.id, unit: m.unit, baseline: prev.value, current: m.value, delta, direction };
    if (m.side) item.side = m.side;
    out.items.push(item);
  }
  if (typeof currentScore === 'number' && typeof baseline.score === 'number') out.scoreDelta = currentScore - baseline.score;
  return out;
}
