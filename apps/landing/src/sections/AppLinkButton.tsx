/** Button-styled link into the main app. The URL is rebuilt on click so it always carries the current theme
 * and (only with consent) the stored attribution. */
import type { MouseEvent, ReactNode } from 'react';
import { Button, type ButtonSize, type ButtonVariant } from '@moveguard/ui';
import { appLink } from '../config';

export interface AppLinkButtonProps {
  path?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: ReactNode;
  onClick?: (e: MouseEvent<HTMLAnchorElement>) => void;
}

export function AppLinkButton({ path = '/', variant = 'primary', size = 'md', className, children, onClick }: AppLinkButtonProps) {
  return (
    <Button
      href={appLink(path)}
      variant={variant}
      size={size}
      className={className}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        e.currentTarget.href = appLink(path);
        onClick?.(e);
      }}
    >
      {children}
    </Button>
  );
}

/** Plain text link into the main app (footer, FAQ, 404). */
export function AppTextLink({ path = '/', className, children }: { path?: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={appLink(path)}
      className={className}
      onClick={(e) => {
        e.currentTarget.href = appLink(path);
      }}
    >
      {children}
    </a>
  );
}
