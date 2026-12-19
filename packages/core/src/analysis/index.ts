/**
 * Offline movement analysis (docs/ANALYSIS_SPEC.md §3–§8). Mirrored in Python by services/api/app/analysis.
 * Building blocks live in the sibling modules (preprocess, signal, segment, series, metrics, tracking, view);
 * import them by relative path inside packages/core.
 */
export { ANALYSIS_VERSION, extractFeatures, summarizeTracking } from './features';
export { createLiveRepCounter } from './live';
export type { LiveRejectReason, LiveRepCounter, LiveRepEvent, LiveRepMetrics } from './live';
export { estimateFps, fromSubmission, toSubmission } from './submission';
export { REPLAY_MAX_FPS, REPLAY_MAX_FRAMES, buildReplay } from './replay';
export { compareToBaseline } from './baseline';
export type { BaselineInput } from './baseline';
export { METRIC_LAYOUT } from './metrics';
