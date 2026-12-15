/**
 * Button and IconButton. A Button with `href` renders a real link (<a>), otherwise a <button type="button">.
 * `loading` keeps the control focusable, sets aria-busy/aria-disabled, ignores activation and swaps the label for
 * `loadingText`, so the state is always spoken and shown in words (never a spinner-only label).
 */
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from 'react';
import { cx } from './internal/cx';
import { Tooltip } from './Tooltip';
import './Button.css';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonOwnProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Busy state: label becomes `loadingText`, activation is ignored, aria-busy is set. */
  loading?: boolean;
  /** Label shown while loading (default "Please wait"). Prefer a specific verb: "Saving", "Deleting". */
  loadingText?: ReactNode;
  /** Decorative icon before the label (hidden from assistive technology). */
  iconStart?: ReactNode;
  /** Decorative icon after the label. */
  iconEnd?: ReactNode;
  /** Stretch to the container width. */
  fullWidth?: boolean;
  children?: ReactNode;
}

export type ButtonAsButtonProps = ButtonOwnProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof ButtonOwnProps> & { href?: undefined; ref?: Ref<HTMLButtonElement> };

export type ButtonAsLinkProps = ButtonOwnProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof ButtonOwnProps> & {
    href: string;
    /** Renders a non-navigable link with aria-disabled. */
    disabled?: boolean;
    ref?: Ref<HTMLAnchorElement>;
  };

export type ButtonProps = ButtonAsButtonProps | ButtonAsLinkProps;

function buttonClass(variant: ButtonVariant, size: ButtonSize, fullWidth: boolean, loading: boolean, className?: string) {
  return cx(
    'mg-button',
    `mg-button--${variant}`,
    `mg-button--${size}`,
    fullWidth && 'mg-button--full',
    loading && 'mg-button--loading',
    className,
  );
}

function ButtonContent({ loading, loadingText, iconStart, iconEnd, children }: ButtonOwnProps) {
  return (
    <>
      {loading ? (
        <span className="mg-button__busy" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      ) : (
        iconStart && (
          <span className="mg-button__icon" aria-hidden="true">
            {iconStart}
          </span>
        )
      )}
      <span className="mg-button__label">{loading ? (loadingText ?? 'Please wait') : children}</span>
      {!loading && iconEnd && (
        <span className="mg-button__icon" aria-hidden="true">
          {iconEnd}
        </span>
      )}
    </>
  );
}

export function Button(props: ButtonProps) {
  if (typeof props.href === 'string') {
    const {
      variant = 'primary',
      size = 'md',
      loading = false,
      loadingText,
      iconStart,
      iconEnd,
      fullWidth = false,
      disabled = false,
      className,
      children,
      href,
      target,
      rel,
      onClick,
      ref,
      ...rest
    } = props;
    const inactive = disabled || loading;
    const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
      if (inactive) {
        event.preventDefault();
        return;
      }
      onClick?.(event);
    };
    return (
      <a
        {...rest}
        ref={ref}
        href={disabled ? undefined : href}
        role={disabled ? 'link' : undefined}
        target={target}
        rel={rel ?? (target === '_blank' ? 'noopener noreferrer' : undefined)}
        aria-disabled={inactive || undefined}
        aria-busy={loading || undefined}
        className={buttonClass(variant, size, fullWidth, loading, className)}
        onClick={handleClick}
      >
        <ButtonContent loading={loading} loadingText={loadingText} iconStart={iconStart} iconEnd={iconEnd}>
          {children}
        </ButtonContent>
      </a>
    );
  }

  const {
    variant = 'primary',
    size = 'md',
    loading = false,
    loadingText,
    iconStart,
    iconEnd,
    fullWidth = false,
    className,
    children,
    type = 'button',
    onClick,
    href: _href,
    ref,
    ...rest
  } = props;
  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
  return (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-busy={loading || undefined}
      aria-disabled={loading || rest['aria-disabled'] || undefined}
      className={buttonClass(variant, size, fullWidth, loading, className)}
      onClick={handleClick}
    >
      <ButtonContent loading={loading} loadingText={loadingText} iconStart={iconStart} iconEnd={iconEnd}>
        {children}
      </ButtonContent>
    </button>
  );
}

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label'> {
  /** Accessible name (required): what the button does, e.g. "Close dialog". */
  label: string;
  /** The icon (decorative; the label names the button). */
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Toggle buttons only: current pressed state (aria-pressed). */
  pressed?: boolean;
  /** Show the label in a tooltip on hover and keyboard focus. */
  tooltip?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export function IconButton({
  label,
  icon,
  variant = 'ghost',
  size = 'md',
  pressed,
  tooltip = false,
  className,
  type = 'button',
  ref,
  ...rest
}: IconButtonProps) {
  const button = (
    <button
      {...rest}
      ref={ref}
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      className={cx('mg-button', 'mg-icon-button', `mg-button--${variant}`, `mg-icon-button--${size}`, className)}
    >
      <span className="mg-button__icon" aria-hidden="true">
        {icon}
      </span>
    </button>
  );
  return tooltip ? (
    <Tooltip content={label} describe={false}>
      {button}
    </Tooltip>
  ) : (
    button
  );
}
