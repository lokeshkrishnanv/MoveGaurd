/** "Skip to main content": hidden until focused, then moves focus (not just scroll) to the target landmark. */
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { cx } from './internal/cx';
import { focusTarget } from './internal/focus';
import './page.css';

export interface SkipLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  /** Fragment of the target element (default "#main"). */
  href?: `#${string}`;
  children?: ReactNode;
}

export function SkipLink({ href = '#main', children = 'Skip to main content', className, onClick, ...rest }: SkipLinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    const target = document.getElementById(decodeURIComponent(href.slice(1)));
    if (!target) return;
    event.preventDefault();
    focusTarget(target);
    target.scrollIntoView({ block: 'start' });
  };
  return (
    <a {...rest} href={href} className={cx('mg-skip-link', className)} onClick={handleClick}>
      {children}
    </a>
  );
}
