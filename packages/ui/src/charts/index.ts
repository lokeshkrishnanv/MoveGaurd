// Accessible SVG charts (owned by the ui-viz agent). See docs/DESIGN_SYSTEM.md §2.5 and §6.
export { TrendChart } from './TrendChart';
export type { TrendChartProps } from './TrendChart';
export type { TrendPoint, TrendSeries, SeriesTone, MarkerShape } from './trendModel';

export { ScoreDial } from './ScoreDial';
export type { ScoreDialProps } from './ScoreDial';

export { RiskBadge } from './RiskBadge';
export type { RiskBadgeProps } from './RiskBadge';

export { ConfidenceMeter } from './ConfidenceMeter';
export type { ConfidenceMeterProps } from './ConfidenceMeter';

export { SymmetryBar } from './SymmetryBar';
export type { SymmetryBarProps, SymmetryKind } from './SymmetryBar';

export { Sparkline } from './Sparkline';
export type { SparklineProps } from './Sparkline';

export { BaselineCompare } from './BaselineCompare';
export type { BaselineCompareItem, BaselineCompareProps } from './BaselineCompare';

export { AngleReadout } from './AngleReadout';
export type { AngleReadoutProps } from './AngleReadout';

export {
  RISK_CATEGORY_META,
  RISK_SCORE_BANDS,
  NOT_SCORED_LABELS,
  CONFIDENCE_META,
  riskCategoryLabel,
  riskSourceLabel,
} from './internal/risk';
export type { ValueBand, ScoreStatus, NotScoredStatus, RiskShape } from './internal/risk';
