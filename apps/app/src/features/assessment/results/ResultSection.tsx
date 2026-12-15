import type { ReactNode } from 'react';

export interface ResultSectionProps {
  id: string;
  title: ReactNode;
  intro?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Editorial section: heading and short intro on the left (wide screens), content on the right. */
export function ResultSection({ id, title, intro, children, className }: ResultSectionProps) {
  return (
    <section className={className ? `res-section ${className}` : 'res-section'} aria-labelledby={`${id}-title`} id={id}>
      <div className="res-section__aside">
        <h2 id={`${id}-title`} className="mg-headline res-section__title">
          {title}
        </h2>
        {intro && <div className="mg-body-s mg-muted res-section__intro">{intro}</div>}
      </div>
      <div className="res-section__content">{children}</div>
    </section>
  );
}
