/** Transparent development heuristic (ANALYSIS_SPEC §9). Always labelled source 'heuristic-dev'. */
import type { FeatureSet, MetricId, MovementTag, RetakeReason, RiskCategory, RiskResult, Side } from '../types';
import { THRESHOLDS_VERSION, concernFor, thresholdsForType } from './thresholds';

/** Always attached to every heuristic result. */
export const LIMITATIONS_HEURISTIC: readonly string[] = [
  'This score comes from a development heuristic that has not been clinically validated.',
  'It is based on a single 2D camera view, so some movements cannot be measured fully.',
  'It is a movement screening indicator, not a diagnosis and not a probability of injury.',
];

export const MIN_SCORING_METRICS = 3;
export const TAG_MIN_CONCERN = 0.5;

export function categoryForScore(score: number): RiskCategory {
  return score >= 65 ? 'elevated' : score >= 35 ? 'moderate' : 'low';
}

/** Per-threshold contribution: concern of the worse side (or the single value) and every side's concern. */
export interface ScoringContribution {
  metricId: MetricId;
  tag: MovementTag['id'];
  weight: number;
  concern: number;
  /** concerns per measured value; side is the metric's side (per-side metrics) or its direction (weight shift) */
  values: { side?: Side; value: number; concern: number }[];
}

export function scoringContributions(features: FeatureSet): ScoringContribution[] {
  const out: ScoringContribution[] = [];
  for (const t of thresholdsForType(features.assessmentType)) {
    const ms = features.metrics.filter((m) => m.id === t.metricId && m.value !== null && Number.isFinite(m.value));
    if (ms.length === 0) continue;
    const values = ms.map((m) => {
      const v: { side?: Side; value: number; concern: number } = { value: m.value!, concern: concernFor(t, m.value!) };
      if (m.side) v.side = m.side;
      return v;
    });
    out.push({ metricId: t.metricId, tag: t.tag, weight: t.weight, concern: Math.max(...values.map((v) => v.concern)), values });
  }
  return out;
}

/** Tags from contributions with concern ≥ 0.5, merged by tag + side (max severity), sorted by severity, tag, side. */
export function tagsFromContributions(contribs: ScoringContribution[]): MovementTag[] {
  const merged = new Map<string, { tag: MovementTag; parts: { id: MetricId; c: number }[] }>();
  for (const c of contribs) {
    for (const v of c.values) {
      if (v.concern < TAG_MIN_CONCERN) continue;
      const key = `${c.tag}|${v.side ?? ''}`;
      const cur = merged.get(key);
      if (cur) {
        cur.tag.severity = Math.max(cur.tag.severity, v.concern);
        cur.parts.push({ id: c.metricId, c: v.concern });
      } else {
        const tag: MovementTag = { id: c.tag, severity: v.concern, metricIds: [] };
        if (v.side) tag.side = v.side;
        merged.set(key, { tag, parts: [{ id: c.metricId, c: v.concern }] });
      }
    }
  }
  const tags = [...merged.values()].map(({ tag, parts }) => {
    const ids: MetricId[] = [];
    for (const p of [...parts].sort((a, b) => b.c - a.c)) if (!ids.includes(p.id)) ids.push(p.id);
    return { ...tag, metricIds: ids };
  });
  return tags.sort((a, b) => b.severity - a.severity || a.id.localeCompare(b.id) || (a.side ?? '').localeCompare(b.side ?? ''));
}

/**
 * Score with the transparent development heuristic. Retake (no score, no tags) when the analysis failed, the
 * detected camera view is the opposite of the protocol view, confidence is low, or fewer than 3 scoring metrics
 * are available. score = floor(100 · Σ(w·c) / Σ(w) + 0.5) (round half up).
 */
export function scoreHeuristic(features: FeatureSet): RiskResult {
  const tracking = features.tracking;
  const result: RiskResult = {
    status: 'scored',
    confidence: tracking?.confidence ?? 0,
    confidenceLevel: tracking?.confidenceLevel ?? 'low',
    tags: [],
    source: 'heuristic-dev',
    modelVersion: THRESHOLDS_VERSION,
    limitations: [...LIMITATIONS_HEURISTIC],
  };
  const reasons: RetakeReason[] = [];
  if (features.failure) reasons.push(features.failure.reason);
  const dv = tracking?.detectedView;
  if ((dv === 'frontal' || dv === 'sagittal') && dv !== features.view) reasons.push('view_mismatch');
  if (result.confidenceLevel === 'low') reasons.push('low_confidence');
  const contribs = scoringContributions(features);
  if (contribs.length < MIN_SCORING_METRICS) reasons.push('insufficient_metrics');
  if (reasons.length) {
    result.status = 'retake_required';
    result.retakeReasons = [...new Set(reasons)];
    return result;
  }
  const wSum = contribs.reduce((s, c) => s + c.weight, 0);
  const wc = contribs.reduce((s, c) => s + c.weight * c.concern, 0);
  const score = Math.floor((100 * wc) / wSum + 0.5);
  result.score = score;
  result.category = categoryForScore(score);
  result.tags = tagsFromContributions(contribs);
  return result;
}
