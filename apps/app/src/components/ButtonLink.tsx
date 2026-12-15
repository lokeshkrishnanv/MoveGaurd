import type { ReactNode } from 'react';
import { Link, type LinkProps } from 'react-router';
import type { ButtonSize, ButtonVariant } from '@moveguard/ui';

export interface ButtonLinkProps extends Omit<LinkProps, 'className'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  iconEnd?: ReactNode;
  className?: string;
}

/** An in-app link styled as a Button (client-side navigation, no page reload). */
export function ButtonLink({ variant = 'primary', size = 'md', fullWidth = false, iconEnd, className, children, ...rest }: ButtonLinkProps) {
  const classes = ['mg-button', `mg-button--${variant}`, `mg-button--${size}`, fullWidth && 'mg-button--full', className]
    .filter(Boolean)
    .join(' ');
  return (
    <Link className={classes} {...rest}>
      <span className="mg-button__label">{children}</span>
      {iconEnd && (
        <span className="mg-button__icon" aria-hidden="true">
          {iconEnd}
        </span>
      )}
    </Link>
  );
}
