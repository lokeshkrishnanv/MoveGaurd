/**
 * Copies text and confirms in words: the label changes to "Copied" for two seconds and a polite live region
 * announces it. Works without the async Clipboard API (textarea fallback); if copying is impossible it says so
 * and asks the person to copy manually.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CheckIcon, CopyIcon } from '../icons/icons';
import { Button, IconButton, type ButtonSize, type ButtonVariant } from './Button';
import { LiveRegion } from './LiveRegion';
import { copyText, type CopyMethod } from './internal/clipboard';

export interface CopyButtonProps {
  /** Text to copy (or a function returning it, evaluated on click). */
  text: string | (() => string);
  /** Button label (default "Copy"). Make it specific when several copy buttons share a page: "Copy link". */
  label?: string;
  copiedLabel?: string;
  /** Announced and shown when copying is impossible. */
  failedLabel?: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icon-only button (the label becomes its accessible name and tooltip). */
  iconOnly?: boolean;
  onCopied?: (method: CopyMethod) => void;
  onCopyError?: (error: unknown) => void;
  className?: string;
  children?: ReactNode;
}

type CopyState = 'idle' | 'copied' | 'failed';

export function CopyButton({
  text,
  label = 'Copy',
  copiedLabel = 'Copied',
  failedLabel = 'Could not copy. Select the text and copy it manually.',
  variant = 'secondary',
  size = 'sm',
  iconOnly = false,
  onCopied,
  onCopyError,
  className,
  children,
}: CopyButtonProps) {
  const [state, setState] = useState<CopyState>('idle');
  const [announcement, setAnnouncement] = useState({ text: '', key: 0 });
  const resetTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(resetTimer.current), []);

  const settle = (next: CopyState, message: string) => {
    setState(next);
    setAnnouncement((prev) => ({ text: message, key: prev.key + 1 }));
    clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setState('idle'), next === 'copied' ? 2000 : 4000);
  };

  const onClick = async () => {
    const value = typeof text === 'function' ? text() : text;
    try {
      const method = await copyText(value);
      settle('copied', copiedLabel);
      onCopied?.(method);
    } catch (error) {
      settle('failed', failedLabel);
      onCopyError?.(error);
    }
  };

  const visibleLabel = state === 'copied' ? copiedLabel : state === 'failed' ? 'Copy failed' : (children ?? label);
  const icon = state === 'copied' ? <CheckIcon /> : <CopyIcon />;

  return (
    <>
      {iconOnly ? (
        <IconButton
          className={className}
          label={state === 'copied' ? copiedLabel : label}
          icon={icon}
          variant={variant === 'primary' || variant === 'danger' ? 'secondary' : variant}
          size={size}
          tooltip
          onClick={() => void onClick()}
        />
      ) : (
        <Button className={className} variant={variant} size={size} iconStart={icon} onClick={() => void onClick()}>
          {visibleLabel}
        </Button>
      )}
      <LiveRegion message={announcement.text} announceKey={announcement.key} />
    </>
  );
}
