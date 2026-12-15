/**
 * Tooltip: shows on hover (after a short delay) and on keyboard focus, hides on blur, pointer leave or Escape
 * (WCAG 1.4.13: dismissible, hoverable, persistent). The text is wired to the trigger with aria-describedby through
 * an always-present hidden copy, so the description never depends on timing. The floating bubble is aria-hidden.
 * Keep tooltips supplementary: never put essential information or interactive content in them.
 */
import {
  cloneElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cx } from './internal/cx';
import './Tooltip.css';

export interface TooltipProps {
  content: ReactNode;
  /** A single focusable element (button, link, input…). */
  children: ReactElement<{ 'aria-describedby'?: string }>;
  placement?: 'top' | 'bottom';
  /**
   * Describe the trigger with the content (aria-describedby). Set false when the text only repeats the trigger's
   * accessible name (icon buttons), so it is not read twice.
   */
  describe?: boolean;
  /** Hover delay before showing, in ms (default 300). Focus shows it immediately. */
  delay?: number;
  className?: string;
}

const GAP = 8;
const MARGIN = 8;

export function Tooltip({ content, children, placement = 'top', describe = true, delay = 300, className }: TooltipProps) {
  const baseId = useId();
  const descriptionId = `${baseId}-tip`;
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLSpanElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const showTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearTimers = useCallback(() => {
    clearTimeout(showTimer.current);
    clearTimeout(hideTimer.current);
  }, []);

  const show = useCallback(
    (immediate: boolean) => {
      clearTimers();
      if (immediate) setOpen(true);
      else showTimer.current = setTimeout(() => setOpen(true), delay);
    },
    [clearTimers, delay],
  );

  const hide = useCallback(
    (immediate: boolean) => {
      clearTimers();
      if (immediate) setOpen(false);
      else hideTimer.current = setTimeout(() => setOpen(false), 120);
    },
    [clearTimers],
  );

  useEffect(() => clearTimers, [clearTimers]);

  // Escape closes the tooltip first, without also closing an enclosing dialog (capture phase, stop propagation).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      hide(true);
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [open, hide]);

  const position = useCallback(() => {
    const anchor = anchorRef.current;
    const bubble = bubbleRef.current;
    if (!anchor || !bubble) return;
    const target = (anchor.firstElementChild as HTMLElement | null) ?? anchor;
    const r = target.getBoundingClientRect();
    const b = bubble.getBoundingClientRect();
    let side = placement;
    if (side === 'top' && r.top - b.height - GAP < MARGIN) side = 'bottom';
    else if (side === 'bottom' && r.bottom + b.height + GAP > window.innerHeight - MARGIN && r.top - b.height - GAP >= MARGIN) {
      side = 'top';
    }
    const top = side === 'top' ? r.top - b.height - GAP : r.bottom + GAP;
    const left = Math.min(Math.max(r.left + r.width / 2 - b.width / 2, MARGIN), window.innerWidth - b.width - MARGIN);
    bubble.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
    bubble.dataset.side = side;
  }, [placement]);

  useLayoutEffect(() => {
    if (!open) return;
    position();
    window.addEventListener('scroll', position, true);
    window.addEventListener('resize', position);
    return () => {
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('resize', position);
    };
  }, [open, position]);

  const existing = children.props['aria-describedby'];
  const trigger = describe
    ? cloneElement(children, { 'aria-describedby': existing ? `${existing} ${descriptionId}` : descriptionId })
    : children;

  return (
    <span
      ref={anchorRef}
      className="mg-tooltip-anchor"
      onMouseEnter={() => show(false)}
      onMouseLeave={() => hide(false)}
      onFocus={() => show(true)}
      onBlur={() => hide(true)}
    >
      {trigger}
      {describe && (
        <span id={descriptionId} className="mg-visually-hidden">
          {content}
        </span>
      )}
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={bubbleRef}
            className={cx('mg-tooltip', className)}
            aria-hidden="true"
            data-side={placement}
            onMouseEnter={() => clearTimers()}
            onMouseLeave={() => hide(false)}
          >
            {content}
          </div>,
          document.body,
        )}
    </span>
  );
}
