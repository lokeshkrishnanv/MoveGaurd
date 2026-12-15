import type { ElementType, HTMLAttributes, ReactNode } from 'react';
import { cx } from './internal/cx';
import './a11y.css';

export interface VisuallyHiddenProps extends HTMLAttributes<HTMLElement> {
  /** Element to render (default `span`). */
  as?: ElementType;
  /** Show the content when it (or a descendant) receives keyboard focus. */
  focusable?: boolean;
  children?: ReactNode;
}

/** Content for screen readers only (still read aloud, never displayed). */
export function VisuallyHidden({ as: Component = 'span', focusable = false, className, children, ...rest }: VisuallyHiddenProps) {
  return (
    <Component className={cx(focusable ? 'mg-visually-hidden-focusable' : 'mg-visually-hidden', className)} {...rest}>
      {children}
    </Component>
  );
}
