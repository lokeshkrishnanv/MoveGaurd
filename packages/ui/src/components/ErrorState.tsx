/**
 * Error state: what happened (title), what to do (body), and a retry. Technical details, when given, sit behind a
 * disclosure. Copy should be calm and specific; never blame the user and never show stack traces.
 */
import type { ReactNode } from 'react';
import { RefreshIcon } from '../icons/icons';
import { Button } from './Button';
import { Disclosure } from './Disclosure';
import { cx } from './internal/cx';
import { AttentionIcon } from './internal/toneIcons';
import './feedback.css';

export interface ErrorStateProps {
  /** What happened. Default "Something went wrong". */
  title?: ReactNode;
  /** What the person can do next. */
  body?: ReactNode;
  onRetry?: () => void;
  retryLabel?: string;
  /** Shows the retry button in its busy state. */
  retrying?: boolean;
  secondaryAction?: ReactNode;
  /** Short technical detail (error code/message) shown in a "Technical details" disclosure. */
  details?: string;
  headingLevel?: 2 | 3 | 4;
  /** Announce immediately (role="alert"); use when the error replaces content after an action. */
  announce?: boolean;
  className?: string;
}

export function ErrorState({
  title = 'Something went wrong',
  body,
  onRetry,
  retryLabel = 'Try again',
  retrying = false,
  secondaryAction,
  details,
  headingLevel = 2,
  announce = false,
  className,
}: ErrorStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <section className={cx('mg-state', 'mg-state--error', className)} role={announce ? 'alert' : undefined}>
      <div className="mg-state__visual mg-state__visual--error" aria-hidden="true">
        <AttentionIcon size={28} />
      </div>
      <Heading className="mg-state__title">{title}</Heading>
      {body && <div className="mg-state__body">{body}</div>}
      {(onRetry || secondaryAction) && (
        <div className="mg-state__actions">
          {onRetry && (
            <Button
              variant="primary"
              onClick={onRetry}
              loading={retrying}
              loadingText="Trying again"
              iconStart={<RefreshIcon />}
            >
              {retryLabel}
            </Button>
          )}
          {secondaryAction}
        </div>
      )}
      {details && (
        <Disclosure summary="Technical details" className="mg-state__details">
          <p className="mg-state__code">{details}</p>
        </Disclosure>
      )}
    </section>
  );
}
