/**
 * Determinate progress only (MoveGuard never shows fake progress): use it when the amount done is measurable,
 * e.g. bytes of a model downloaded or reps completed. For unknown durations show status text instead.
 */
import { useId, type ReactNode } from 'react';
import { cx } from './internal/cx';
import './progress.css';

export interface ProgressBarProps {
  /** Amount done, between 0 and `max`. */
  value: number;
  max?: number;
  /** Visible label (also the progressbar's accessible name). */
  label: ReactNode;
  /** Spoken and shown value, e.g. "3 of 5 reps" or "12.4 MB of 20 MB" (default: a percentage). */
  valueText?: string;
  /** Show the value next to the label (default true). */
  showValue?: boolean;
  hideLabel?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

export function ProgressBar({
  value,
  max = 100,
  label,
  valueText,
  showValue = true,
  hideLabel = false,
  size = 'md',
  className,
}: ProgressBarProps) {
  const labelId = `mg-progress-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const safeMax = max > 0 ? max : 100;
  const clamped = Number.isFinite(value) ? Math.min(Math.max(value, 0), safeMax) : 0;
  const ratio = clamped / safeMax;
  const text = valueText ?? `${Math.round(ratio * 100)}%`;
  return (
    <div className={cx('mg-progress', `mg-progress--${size}`, className)}>
      <div className={cx('mg-progress__header', hideLabel && !showValue && 'mg-visually-hidden')}>
        <span id={labelId} className={cx('mg-progress__label', hideLabel && 'mg-visually-hidden')}>
          {label}
        </span>
        {showValue && (
          <span className="mg-progress__value" aria-hidden="true">
            {text}
          </span>
        )}
      </div>
      <div
        className="mg-progress__track"
        role="progressbar"
        aria-labelledby={labelId}
        aria-valuemin={0}
        aria-valuemax={safeMax}
        aria-valuenow={clamped}
        aria-valuetext={text}
      >
        <span className="mg-progress__fill" style={{ transform: `scaleX(${ratio})` }} />
      </div>
    </div>
  );
}
