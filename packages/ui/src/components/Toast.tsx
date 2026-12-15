/**
 * Toasts: brief, non-blocking confirmations. <ToastProvider> renders a viewport (portal) with a polite live region;
 * `useToast().show({...})` adds a toast whose tone, title and body are announced as plain text, while the visible
 * toast keeps its icon, label and buttons out of the announcement. Timers pause while hovered or focused
 * (WCAG 2.2.1). Attention toasts stay until dismissed. Never use a toast for the only copy of important information.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from '../icons/icons';
import { IconButton } from './Button';
import { cx } from './internal/cx';
import { TONE_ICON, TONE_LABEL } from './internal/toneIcons';
import './Toast.css';

export type ToastTone = 'success' | 'info' | 'caution' | 'attention';

export interface ToastOptions {
  title: string;
  body?: string;
  tone?: ToastTone;
  /** Milliseconds before it hides; 0 keeps it until dismissed. Default 6000 (attention: until dismissed). */
  duration?: number;
  /** One optional action, e.g. { label: 'Undo', onClick }. */
  action?: { label: string; onClick: () => void };
  /** Reuse an id to replace an existing toast instead of stacking a new one. */
  id?: string;
}

export interface ToastApi {
  show: (options: ToastOptions) => string;
  dismiss: (id: string) => void;
  clear: () => void;
}

interface ToastRecord extends Required<Pick<ToastOptions, 'title' | 'tone' | 'duration'>> {
  id: string;
  body?: string;
  action?: ToastOptions['action'];
}

const ToastContext = createContext<ToastApi | null>(null);
const MAX_TOASTS = 4;
let counter = 0;

/** Access the toast API. Must be used inside <ToastProvider>. */
export function useToast(): ToastApi {
  const api = useContext(ToastContext);
  if (!api) throw new Error('useToast must be used inside <ToastProvider>.');
  return api;
}

export interface ToastProviderProps {
  children?: ReactNode;
  /** Accessible name of the notification region (default "Notifications"). */
  label?: string;
}

export function ToastProvider({ children, label = 'Notifications' }: ToastProviderProps) {
  const [toasts, setToasts] = useState<ToastRecord[]>([]);
  const [announcements, setAnnouncements] = useState<{ id: string; text: string }[]>([]);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const dismiss = useCallback((id: string) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((options: ToastOptions) => {
    const tone = options.tone ?? 'info';
    const id = options.id ?? `mg-toast-${++counter}`;
    const record: ToastRecord = {
      id,
      title: options.title,
      body: options.body,
      tone,
      duration: options.duration ?? (tone === 'attention' ? 0 : 6000),
      action: options.action,
    };
    setToasts((list) => [...list.filter((t) => t.id !== id), record].slice(-MAX_TOASTS));
    const text = `${TONE_LABEL[tone]}: ${options.title}${options.body ? `. ${options.body}` : ''}`;
    const announcementId = `${id}-${counter}`;
    // Insert after a tick so the text lands in an already-present live region (reliable announcements).
    setTimeout(() => setAnnouncements((list) => [...list, { id: announcementId, text }].slice(-MAX_TOASTS)), 50);
    setTimeout(() => setAnnouncements((list) => list.filter((a) => a.id !== announcementId)), 8000);
    return id;
  }, []);

  const clear = useCallback(() => setToasts([]), []);
  const api = useMemo<ToastApi>(() => ({ show, dismiss, clear }), [show, dismiss, clear]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      {mounted &&
        createPortal(
          <section className="mg-toast-viewport" aria-label={label} data-mg-inert-ignore="">
            <div className="mg-visually-hidden" role="status" aria-live="polite" aria-atomic="false">
              {announcements.map((a) => (
                <p key={a.id}>{a.text}</p>
              ))}
            </div>
            <ol className="mg-toast-list">
              {toasts.map((toast) => (
                <ToastItem key={toast.id} toast={toast} onDismiss={dismiss} />
              ))}
            </ol>
          </section>,
          document.body,
        )}
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onDismiss }: { toast: ToastRecord; onDismiss: (id: string) => void }) {
  const Icon = TONE_ICON[toast.tone];
  const remaining = useRef(toast.duration);
  const startedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (toast.duration <= 0 || paused) return;
    startedAt.current = Date.now();
    timer.current = setTimeout(() => onDismiss(toast.id), remaining.current);
    return () => {
      clearTimeout(timer.current);
      remaining.current = Math.max(800, remaining.current - (Date.now() - startedAt.current));
    };
  }, [paused, toast.duration, toast.id, onDismiss]);

  return (
    <li
      className={cx('mg-toast', `mg-toast--${toast.tone}`)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <span className="mg-toast__icon" aria-hidden="true">
        <Icon size={20} />
      </span>
      <div className="mg-toast__text">
        <p className="mg-toast__title">
          <span className="mg-visually-hidden">{TONE_LABEL[toast.tone]}: </span>
          {toast.title}
        </p>
        {toast.body && <p className="mg-toast__body">{toast.body}</p>}
        {toast.action && (
          <button
            type="button"
            className="mg-toast__action"
            onClick={() => {
              toast.action?.onClick();
              onDismiss(toast.id);
            }}
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <IconButton
        className="mg-toast__close"
        label="Dismiss notification"
        icon={<CloseIcon />}
        size="sm"
        onClick={() => onDismiss(toast.id)}
      />
    </li>
  );
}
