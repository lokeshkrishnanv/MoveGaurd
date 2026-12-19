/** Development default thresholds (data/thresholds.json, ANALYSIS_SPEC §9). Not clinically validated. */
import type { AssessmentType, MetricComparison, MetricId, MetricThreshold } from '../types';
import thresholdData from '../../data/thresholds.json';

interface ThresholdFile {
  version: string;
  status: string;
  thresholds: MetricThreshold[];
  /** compared with the baseline only, never scored (ANALYSIS_SPEC §8) */
  comparisons?: MetricComparison[];
}

const DATA = thresholdData as ThresholdFile;

export const THRESHOLDS_VERSION: string = DATA.version;
export const THRESHOLDS_STATUS: string = DATA.status;

export function getThresholds(): MetricThreshold[] {
  return DATA.thresholds.map((t) => ({ ...t, types: [...t.types] }));
}

/** Scoring thresholds that apply to an assessment type, in file order. */
export function thresholdsForType(type: AssessmentType): MetricThreshold[] {
  return DATA.thresholds.filter((t) => t.types.includes(type)).map((t) => ({ ...t, types: [...t.types] }));
}

/** The threshold entry for a metric and type, if any. */
export function findThreshold(metricId: MetricId, type: AssessmentType): MetricThreshold | undefined {
  const t = DATA.thresholds.find((x) => x.metricId === metricId && x.types.includes(type));
  return t ? { ...t, types: [...t.types] } : undefined;
}

/** The comparison-only entry for a metric and type (baseline comparison of movement range), if any. */
export function findComparison(metricId: MetricId, type: AssessmentType): MetricComparison | undefined {
  const t = (DATA.comparisons ?? []).find((x) => x.metricId === metricId && x.types.includes(type));
  return t ? { ...t, types: [...t.types] } : undefined;
}

/** Concern 0..1: higher-is-worse clamp01((v − start)/(full − start)); lower-is-worse clamp01((start − v)/(start − full)). */
export function concernFor(t: Pick<MetricThreshold, 'polarity' | 'concernStart' | 'concernFull'>, v: number): number {
  const c = t.polarity === 'higher_is_worse' ? (v - t.concernStart) / (t.concernFull - t.concernStart) : (t.concernStart - v) / (t.concernStart - t.concernFull);
  return c < 0 ? 0 : c > 1 ? 1 : c;
}
