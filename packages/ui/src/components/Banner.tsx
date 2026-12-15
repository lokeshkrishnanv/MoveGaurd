/**
 * Inline banner for page-level context (local-mode notice, offline, caution before an assessment). The tone is
 * conveyed by an icon shape and a spoken prefix as well as colour. Use `live` when it appears in response to
 * something that just happened, so it is announced.
 */
import type { ReactNode } from 'react';
import { CloseIcon } from '../icons/icons';
import { IconButton } from './Button';
import { cx } from './internal/cx';
import { TONE_ICON, TONE_LABEL } from './internal/toneIcons';
import './feedback.css';

export type BannerTone = 'info' | 'success' | 'caution' | 'attention' | 'offline';

export interface BannerProps {
  tone?: BannerTone;
  title?: ReactNode;
  children?: ReactNode;
  /** An action such as <Button size="sm">Try again</Button> (rendered after the text). */
  action?: ReactNode;
  /** Shows a dismiss button. */
  onDismiss?: () => void;
  dismissLabel?: string;
  /** Announce politely when it appears (role="status"). */
  live?: boolean;
  className?: string;
}

export function Banner({
  tone = 'info',
  title,
  children,
  action,
  onDismiss,
  dismissLabel = 'Dismiss',
  live = false,
  className,
}: BannerProps) {
  const Icon = TONE_ICON[tone];
  return (
    <div className={cx('mg-banner', `mg-banner--${tone}`, className)} role={live ? 'status' : undefined}>
      <span className="mg-banner__icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <div className="mg-banner__text">
        {title ? (
          <p className="mg-banner__title">
            <span className="mg-visually-hidden">{TONE_LABEL[tone]}: </span>
            {title}
          </p>
        ) : (
          <span className="mg-visually-hidden">{TONE_LABEL[tone]}: </span>
        )}
        {children && <div className="mg-banner__body">{children}</div>}
      </div>
      {action && <div className="mg-banner__action">{action}</div>}
      {onDismiss && (
        <IconButton className="mg-banner__dismiss" label={dismissLabel} icon={<CloseIcon />} size="sm" onClick={onDismiss} />
      )}
    </div>
  );
}
