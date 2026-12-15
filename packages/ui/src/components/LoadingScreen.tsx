/**
 * Branded loading screen: the MoveGuard mark (its pendulum swings gently; still under reduced motion) and a status
 * line saying what is happening. No fake percentages: a progress bar appears only when `value` is measurable
 * (bytes downloaded, steps finished). The status is a polite live region, so changes are announced.
 */
import type { ReactNode } from 'react';
import { cx } from './internal/cx';
import { Logo } from './Logo';
import { ProgressBar } from './ProgressBar';
import './page.css';

export interface LoadingScreenProps {
  /** What is happening, in words (default "Loading MoveGuard"). */
  status?: ReactNode;
  /** Measured progress between 0 and `max`. Omit when the amount of work is unknown. */
  value?: number;
  max?: number;
  /** Spoken and shown value, e.g. "4.2 MB of 9.1 MB" (default: a percentage of measured progress). */
  valueText?: string;
  /** Label of the progress bar (default "Progress"). */
  progressLabel?: string;
  /** Cover the viewport (app start-up) instead of filling the parent. */
  fullscreen?: boolean;
  className?: string;
}

export function LoadingScreen({
  status = 'Loading MoveGuard',
  value,
  max = 100,
  valueText,
  progressLabel = 'Progress',
  fullscreen = false,
  className,
}: LoadingScreenProps) {
  const measurable = typeof value === 'number' && Number.isFinite(value);
  return (
    <div className={cx('mg-loading', fullscreen && 'mg-loading--fullscreen', className)}>
      <Logo variant="mark" size={56} decorative className="mg-loading__mark" />
      <p className="mg-loading__status" role="status" aria-live="polite" aria-atomic="true">
        {status}
      </p>
      {measurable && (
        <ProgressBar
          className="mg-loading__progress"
          value={value}
          max={max}
          label={progressLabel}
          valueText={valueText}
          size="sm"
        />
      )}
    </div>
  );
}
