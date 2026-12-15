import type { ReactNode } from 'react';

export interface PageMessageProps {
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  /** Use `h2` when the message sits inside a page that already has an `h1`. */
  headingLevel?: 1 | 2;
  className?: string;
}

/** A full-page message with a real page heading (404, setup required, unavailable features, device storage). */
export function PageMessage({ eyebrow, title, children, actions, headingLevel = 1, className }: PageMessageProps) {
  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  return (
    <section className={className ? `app-message ${className}` : 'app-message'}>
      {eyebrow && <p className="mg-eyebrow app-message__eyebrow">{eyebrow}</p>}
      <Heading className="mg-display-m app-message__title">{title}</Heading>
      {children && <div className="app-message__body mg-body-l">{children}</div>}
      {actions && <div className="app-message__actions">{actions}</div>}
    </section>
  );
}
