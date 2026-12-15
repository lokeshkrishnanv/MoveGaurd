/**
 * Risk category badge: shape + word label (+ optional score). Never colour alone (DESIGN_SYSTEM §2.5).
 * Not-scored states (retake needed / unavailable) use a dashed ring and no number.
 */
import type { RiskCategory } from '@moveguard/core';
import './charts.css';
import { cx } from './internal/cx';
import { NOT_SCORED_LABELS, RISK_CATEGORY_META, isRiskCategory, type ScoreStatus } from './internal/risk';
import { SvgShape } from './internal/shapes';

export interface RiskBadgeProps {
  category?: RiskCategory | null;
  /** Default: 'scored' when a category is given, otherwise 'unavailable' */
  status?: ScoreStatus;
  /** 0–100; shown only when scored */
  score?: number | null;
  size?: 'compact' | 'large';
  /** Prefix of the accessible name (default "Risk category") */
  srPrefix?: string;
  className?: string;
}

export function RiskBadge({
  category,
  status,
  score,
  size = 'compact',
  srPrefix = 'Risk category',
  className,
}: RiskBadgeProps) {
  const resolved = resolveBadgeState(category, status);
  const showScore = resolved.kind === 'scored' && typeof score === 'number' && Number.isFinite(score);
  const tone = resolved.kind === 'scored' ? resolved.category : 'none';
  const rounded = showScore ? Math.round(clampScore(score as number)) : null;
  const ariaLabel = `${srPrefix}: ${resolved.label}${rounded !== null ? `, score ${rounded} out of 100` : ''}`;
  return (
    <span
      className={cx('mg-viz mg-viz-badge', `mg-viz-badge--${size}`, `mg-viz-badge--${tone}`, className)}
      role="img"
      aria-label={ariaLabel}
      data-category={resolved.kind === 'scored' ? resolved.category : resolved.status}
    >
      <svg className="mg-viz-badge__glyph" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <SvgShape
          shape={resolved.shape}
          cx={8}
          cy={8}
          r={size === 'large' ? 4.8 : 4.6}
          className={`mg-viz-shape mg-viz-shape--${tone}`}
        />
      </svg>
      <span className="mg-viz-badge__label">{resolved.label}</span>
      {rounded !== null && <span className="mg-viz-badge__score">{rounded}</span>}
    </span>
  );
}

type BadgeState =
  | { kind: 'scored'; category: RiskCategory; label: string; shape: 'circle' | 'triangle' | 'diamond' }
  | { kind: 'not_scored'; status: 'retake_required' | 'unavailable'; label: string; shape: 'ring' };

export function resolveBadgeState(category: RiskCategory | null | undefined, status: ScoreStatus | undefined): BadgeState {
  const wanted = status ?? (isRiskCategory(category) ? 'scored' : 'unavailable');
  if (wanted === 'scored' && isRiskCategory(category)) {
    const meta = RISK_CATEGORY_META[category];
    return { kind: 'scored', category, label: meta.label, shape: meta.shape };
  }
  const notScored = wanted === 'retake_required' ? 'retake_required' : 'unavailable';
  return { kind: 'not_scored', status: notScored, label: NOT_SCORED_LABELS[notScored], shape: 'ring' };
}

export function clampScore(score: number): number {
  return score < 0 ? 0 : score > 100 ? 100 : score;
}
