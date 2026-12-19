/** Development heuristic scoring, error tags, template explanations (docs/ANALYSIS_SPEC.md §9, §11). */
export { LIMITATIONS_HEURISTIC, MIN_SCORING_METRICS, TAG_MIN_CONCERN, categoryForScore, scoreHeuristic, scoringContributions, tagsFromContributions } from './heuristic';
export type { ScoringContribution } from './heuristic';
export { THRESHOLDS_STATUS, THRESHOLDS_VERSION, concernFor, findComparison, findThreshold, getThresholds, thresholdsForType } from './thresholds';
export { ERROR_TAGS_VERSION, getErrorTag, listErrorTags } from './tags';
export type { ErrorTagEntry } from './tags';
export { EXPLANATION_DISCLAIMER, TYPE_LABELS, buildTemplateExplanation, observationFor } from './explain';
export { formatMetricValue, metricLabel, metricValuePhrase } from './format';
