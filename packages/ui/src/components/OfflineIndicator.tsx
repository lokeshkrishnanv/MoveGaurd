/**
 * Connection-loss notice: a small pill while the browser reports it is offline, then a short "Back online" note
 * when the connection returns. Both are announced politely from a live region that is always present. The fixed
 * variants render into <body> and stay outside modal inertness, so the announcement still reaches screen readers
 * while a dialog is open.
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckIcon, WifiOffIcon } from '../icons/icons';
import { cx } from './internal/cx';
import { useOnlineStatus } from './useOnlineStatus';
import './page.css';

export interface OfflineIndicatorProps {
  /** Shown while offline. Say what still works if you know it (e.g. "Your results are saved on this device"). */
  offlineMessage?: string;
  /** Shown briefly after the connection returns. Pass an empty string to skip it. */
  onlineMessage?: string;
  /** How long the "Back online" note stays, in ms (default 4000). */
  onlineDuration?: number;
  /** Fixed at the bottom (default) or top of the viewport, or inline in the layout. */
  position?: 'bottom' | 'top' | 'inline';
  /** Override the detected status (previews and tests). Leave undefined in product code. */
  online?: boolean;
  className?: string;
}

export function OfflineIndicator({
  offlineMessage = 'You are offline. Some features are unavailable until your connection returns.',
  onlineMessage = 'Back online',
  onlineDuration = 4000,
  position = 'bottom',
  online: onlineOverride,
  className,
}: OfflineIndicatorProps) {
  const detected = useOnlineStatus();
  const online = onlineOverride ?? detected;
  const [showBackOnline, setShowBackOnline] = useState(false);
  const wasOffline = useRef(!online);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!online) {
      wasOffline.current = true;
      setShowBackOnline(false);
      return;
    }
    if (!wasOffline.current) return;
    wasOffline.current = false;
    if (!onlineMessage || onlineDuration <= 0) return;
    setShowBackOnline(true);
    const timer = setTimeout(() => setShowBackOnline(false), onlineDuration);
    return () => clearTimeout(timer);
  }, [online, onlineMessage, onlineDuration]);

  const message = !online ? offlineMessage : showBackOnline ? onlineMessage : '';
  const region = (
    <div
      className={cx('mg-offline', position === 'top' && 'mg-offline--top', position === 'inline' && 'mg-offline--inline', className)}
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-mg-inert-ignore=""
    >
      {message && (
        <p className={cx('mg-offline__pill', online && 'mg-offline__pill--online')}>
          {online ? <CheckIcon size={18} /> : <WifiOffIcon size={18} />}
          <span>{message}</span>
        </p>
      )}
    </div>
  );

  if (position === 'inline') return region;
  return mounted && typeof document !== 'undefined' ? createPortal(region, document.body) : null;
}
