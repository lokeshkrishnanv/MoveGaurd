/**
 * Three-segment confidence meter (High 3 / Medium 2 / Low 1) with the word label and percentage
 * (DESIGN_SYSTEM §2.5). Filled vs outlined segments keep it readable without colour.
 */
import type { ConfidenceLevel } from '@moveguard/core';
import './charts.css';
import { cx } from './internal/cx';
import { CONFIDENCE_META } from './internal/risk';

export interface ConfidenceMeterProps {
  level: ConfidenceLevel;
  /** 0..1 confidence; shown as a whole percentage when provided */
  value?: number | null;
  /** Visible and accessible label (default "Confidence") */
  label?: string;
  showLabel?: boolean;
  size?: 'compact' | 'regular';
  className?: string;
}

export function ConfidenceMeter({
  level,
  value,
  label = 'Confidence',
  showLabel = true,
  size = 'regular',
  className,
}: ConfidenceMeterProps) {
  const meta = CONFIDENCE_META[level] ?? CONFIDENCE_META.low;
  const percent = typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(1, Math.max(0, value)) * 100) : null;
  const ariaLabel = `${label}: ${meta.label}${percent !== null ? `, ${percent}%` : ''}`;
  return (
    <span
      className={cx('mg-viz mg-viz-confidence', `mg-viz-confidence--${size}`, className)}
      role="img"
      aria-label={ariaLabel}
      data-level={level}
    >
      {showLabel && <span className="mg-viz-confidence__label">{label}</span>}
      <span className="mg-viz-confidence__segments" data-filled={meta.segments}>
        {[1, 2, 3].map((i) => (
          <span key={i} className={cx('mg-viz-confidence__segment', i <= meta.segments && 'is-filled')} />
        ))}
      </span>
      <span className="mg-viz-confidence__value">
        {meta.label}
        {percent !== null && <span className="mg-viz-confidence__percent">{percent}%</span>}
      </span>
    </span>
  );
}
