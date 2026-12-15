/**
 * Modal dialog: rendered in a portal, `aria-modal`, labelled by its title (and described by `description`), focus
 * moves inside on open (initialFocusRef → [data-autofocus] → first control → the dialog), Tab/Shift+Tab are
 * trapped, Escape closes, the rest of the page is inert and scroll-locked, and focus returns to the opener on close.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from '../icons/icons';
import { IconButton } from './Button';
import { cx } from './internal/cx';
import { focusElement, getTabbable } from './internal/focus';
import { isTopModal, pushModal } from './internal/modal';
import './Dialog.css';

export type DialogCloseReason = 'escape' | 'backdrop' | 'close-button';

export interface DialogProps {
  open: boolean;
  /** Called when the user asks to close (Escape, backdrop click, close button). Set `open` to false to close. */
  onClose: (reason: DialogCloseReason) => void;
  /** Visible title; it is also the dialog's accessible name. */
  title: ReactNode;
  /** Short description announced with the title (aria-describedby). */
  description?: ReactNode;
  children?: ReactNode;
  /** Action row (buttons). */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  role?: 'dialog' | 'alertdialog';
  /** Element to focus when the dialog opens. */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Element to focus when it closes (default: whatever was focused before it opened). */
  returnFocusRef?: RefObject<HTMLElement | null>;
  /** Close when the backdrop is clicked (default true). */
  closeOnBackdrop?: boolean;
  /** When false, Escape, the backdrop and the close button do nothing (e.g. while an action is running). */
  dismissible?: boolean;
  hideCloseButton?: boolean;
  /** Accessible name of the close button (default "Close"). */
  closeLabel?: string;
  className?: string;
}

export function Dialog(props: DialogProps) {
  if (!props.open || typeof document === 'undefined') return null;
  return <DialogLayer {...props} />;
}

function DialogLayer({
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  role = 'dialog',
  initialFocusRef,
  returnFocusRef,
  closeOnBackdrop = true,
  dismissible = true,
  hideCloseButton = false,
  closeLabel = 'Close',
  className,
}: DialogProps) {
  const baseId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const titleId = `mg-dialog-${baseId}-title`;
  const descriptionId = description ? `mg-dialog-${baseId}-desc` : undefined;
  const layerRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOnBackdrop = useRef(false);

  // Open: join the modal stack, move focus inside. Close (unmount): leave the stack, give focus back.
  useLayoutEffect(() => {
    const layer = layerRef.current;
    const panel = panelRef.current;
    if (!layer || !panel) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const leave = pushModal(layer);
    const tabbable = getTabbable(panel);
    const target =
      initialFocusRef?.current ??
      panel.querySelector<HTMLElement>('[data-autofocus]') ??
      tabbable.find((el) => !el.hasAttribute('data-mg-dialog-close')) ??
      tabbable[0] ??
      panel;
    focusElement(target);
    return () => {
      leave();
      const back = returnFocusRef?.current ?? opener;
      if (back && back.isConnected) focusElement(back, true);
    };
    // Runs once per opening; the focus refs are read at that moment by design.
  }, []);

  // If focus escapes the top dialog (programmatic focus, a click on a live region), bring it back.
  useEffect(() => {
    const onFocusIn = (event: FocusEvent) => {
      const layer = layerRef.current;
      const panel = panelRef.current;
      if (!layer || !panel || !isTopModal(layer)) return;
      if (event.target instanceof Node && !layer.contains(event.target)) focusElement(panel, true);
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const panel = panelRef.current;
    if (!panel || !isTopModal(layerRef.current)) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      if (dismissible) onClose('escape');
      return;
    }
    if (event.key !== 'Tab') return;
    const items = getTabbable(panel);
    if (items.length === 0) {
      event.preventDefault();
      focusElement(panel);
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || active === panel || !panel.contains(active))) {
      event.preventDefault();
      focusElement(last);
    } else if (!event.shiftKey && (active === last || !panel.contains(active))) {
      event.preventDefault();
      focusElement(first);
    }
  };

  const onBackdropPointerDown = (event: MouseEvent<HTMLDivElement>) => {
    pressedOnBackdrop.current = event.target === event.currentTarget;
  };

  const onBackdropClick = (event: MouseEvent<HTMLDivElement>) => {
    const fromBackdrop = pressedOnBackdrop.current && event.target === event.currentTarget;
    pressedOnBackdrop.current = false;
    if (fromBackdrop && closeOnBackdrop && dismissible && isTopModal(layerRef.current)) onClose('backdrop');
  };

  return createPortal(
    <div ref={layerRef} className="mg-dialog-layer">
      <div className="mg-dialog-backdrop" aria-hidden="true" />
      <div className="mg-dialog-position" onMouseDown={onBackdropPointerDown} onClick={onBackdropClick}>
        <div
          ref={panelRef}
          role={role}
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={descriptionId}
          tabIndex={-1}
          className={cx('mg-dialog', `mg-dialog--${size}`, className)}
          onKeyDown={onKeyDown}
        >
          <div className="mg-dialog__header">
            <h2 id={titleId} className="mg-dialog__title">
              {title}
            </h2>
            {!hideCloseButton && (
              <IconButton
                data-mg-dialog-close=""
                className="mg-dialog__close"
                label={closeLabel}
                icon={<CloseIcon />}
                size="sm"
                disabled={!dismissible}
                onClick={() => onClose('close-button')}
              />
            )}
          </div>
          {description && (
            <p id={descriptionId} className="mg-dialog__description">
              {description}
            </p>
          )}
          {children !== undefined && children !== null && <div className="mg-dialog__body">{children}</div>}
          {footer && <div className="mg-dialog__footer">{footer}</div>}
        </div>
      </div>
    </div>,
    document.body,
  );
}
