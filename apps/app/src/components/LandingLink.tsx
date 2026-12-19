import type { AnchorHTMLAttributes } from 'react';
import { useTheme } from '@moveguard/ui';
import { landingLink } from '../config';

export interface LandingLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'target' | 'rel'> {
  /** Path on the landing site, e.g. "/privacy". */
  path: string;
  /** Opens in a new tab (with rel="noopener noreferrer"). */
  newTab?: boolean;
}

/**
 * A link to the landing site that carries the current theme. The href is built while rendering and follows theme
 * changes, so middle-click, "Open in new tab" and keyboard activation get the theme too.
 */
export function LandingLink({ path, newTab = false, children, ...rest }: LandingLinkProps) {
  const { theme } = useTheme();
  return (
    <a href={landingLink(path, theme)} {...(newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...rest}>
      {children}
    </a>
  );
}
