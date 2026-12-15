/** Empty state: says what is missing, why it matters and offers the first useful action. */
import type { ReactNode } from 'react';
import { cx } from './internal/cx';
import './feedback.css';

export interface EmptyStateProps {
  title: ReactNode;
  body?: ReactNode;
  /** Primary action, e.g. <Button href="/assess">Start your first assessment</Button>. */
  action?: ReactNode;
  secondaryAction?: ReactNode;
  /** Small mono label above the title (e.g. "Progress"). */
  eyebrow?: ReactNode;
  /** Optional illustration or icon (decorative). */
  visual?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  align?: 'start' | 'center';
  className?: string;
}

export function EmptyState({
  title,
  body,
  action,
  secondaryAction,
  eyebrow,
  visual,
  headingLevel = 2,
  align = 'start',
  className,
}: EmptyStateProps) {
  const Heading = `h${headingLevel}` as const;
  return (
    <section className={cx('mg-state', 'mg-state--empty', align === 'center' && 'mg-state--center', className)}>
      {visual && (
        <div className="mg-state__visual" aria-hidden="true">
          {visual}
        </div>
      )}
      {eyebrow && <p className="mg-state__eyebrow">{eyebrow}</p>}
      <Heading className="mg-state__title">{title}</Heading>
      {body && <div className="mg-state__body">{body}</div>}
      {(action || secondaryAction) && (
        <div className="mg-state__actions">
          {action}
          {secondaryAction}
        </div>
      )}
    </section>
  );
}
