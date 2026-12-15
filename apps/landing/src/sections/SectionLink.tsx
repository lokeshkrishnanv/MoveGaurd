/** Link to a home-page section that works from every route and lets useHashScroll do the scrolling. */
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router';

export interface SectionLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  /** Section id without "#" */
  to: string;
  /** Route that holds the section (default "/") */
  path?: string;
  children: ReactNode;
}

export function SectionLink({ to, path = '/', onClick, children, ...rest }: SectionLinkProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const href = location.pathname === path ? `#${to}` : `${path}#${to}`;
  const handle = (e: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(e);
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(`${path}#${to}`);
  };
  return (
    <a href={href} onClick={handle} {...rest}>
      {children}
    </a>
  );
}
