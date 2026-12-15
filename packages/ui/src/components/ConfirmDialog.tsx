/**
 * Confirmation for important actions. Destructive confirmations use role="alertdialog", start with focus on Cancel
 * (or on the phrase field), never confirm on Enter, and can require typing an exact phrase (e.g. "DELETE") before
 * the confirm button is enabled. If `onConfirm` returns a promise the dialog shows a busy state, cannot be dismissed
 * while it runs, and shows an error if it rejects; close it yourself (open = false) after success.
 */
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button } from './Button';
import { Dialog } from './Dialog';
import { hasContent } from './FormField';
import { AttentionIcon } from './internal/toneIcons';
import './Dialog.css';
import './forms.css';

export interface ConfirmDialogProps {
  open: boolean;
  title: ReactNode;
  /** What will happen, in plain words (consequences, reversibility). */
  description?: ReactNode;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Label while `onConfirm` is running (default "Please wait"). */
  busyLabel?: string;
  destructive?: boolean;
  /** Exact text the user must type before confirming (case-sensitive; surrounding spaces ignored). */
  confirmPhrase?: string;
  /** Label for the phrase field (default: Type <phrase> to confirm). */
  confirmPhraseLabel?: ReactNode;
  onConfirm: () => void | Promise<unknown>;
  onCancel: () => void;
  /** An error to show (in addition to errors thrown by `onConfirm`). */
  error?: ReactNode;
}

const FALLBACK_ERROR = 'That did not work. Check your connection and try again.';

export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  busyLabel = 'Please wait',
  destructive = false,
  confirmPhrase,
  confirmPhraseLabel,
  onConfirm,
  onCancel,
  error,
}: ConfirmDialogProps) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const phraseRef = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const phraseId = `mg-confirm-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Fresh state every time the dialog opens.
  useEffect(() => {
    if (open) {
      setTyped('');
      setFailure(null);
      setBusy(false);
    }
  }, [open]);

  const phraseOk = !confirmPhrase || typed.trim() === confirmPhrase;

  const confirm = async () => {
    if (!phraseOk || busy) return;
    setFailure(null);
    let result: void | Promise<unknown>;
    try {
      result = onConfirm();
    } catch (err) {
      setFailure(err instanceof Error && err.message ? err.message : FALLBACK_ERROR);
      return;
    }
    if (!result || typeof (result as Promise<unknown>).then !== 'function') return;
    setBusy(true);
    try {
      await result;
    } catch (err) {
      if (mounted.current) setFailure(err instanceof Error && err.message ? err.message : FALLBACK_ERROR);
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    // Destructive actions are never confirmed by Enter: the button must be activated explicitly.
    if (!destructive) void confirm();
  };

  const initialFocusRef = destructive ? (confirmPhrase ? phraseRef : cancelRef) : confirmPhrase ? phraseRef : confirmRef;
  const shownError = failure ?? (hasContent(error) ? error : null);

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onCancel();
      }}
      title={title}
      description={description}
      role={destructive ? 'alertdialog' : 'dialog'}
      size="sm"
      dismissible={!busy}
      initialFocusRef={initialFocusRef}
      footer={
        <>
          <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            ref={confirmRef}
            variant={destructive ? 'danger' : 'primary'}
            onClick={() => void confirm()}
            disabled={!phraseOk}
            loading={busy}
            loadingText={busyLabel}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      {(children || confirmPhrase || shownError) && (
        <form className="mg-confirm" onSubmit={onSubmit} noValidate>
          {children}
          {confirmPhrase && (
            <div className="mg-field">
              <label htmlFor={phraseId} className="mg-field__label">
                {confirmPhraseLabel ?? (
                  <>
                    Type <span className="mg-confirm__phrase">{confirmPhrase}</span> to confirm
                  </>
                )}
              </label>
              <div className="mg-input">
                <input
                  ref={phraseRef}
                  id={phraseId}
                  className="mg-input__control"
                  value={typed}
                  onChange={(event) => setTyped(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  disabled={busy}
                />
              </div>
            </div>
          )}
          {shownError && (
            <p className="mg-field__error mg-confirm__error" role="alert">
              <AttentionIcon size={16} className="mg-field__error-icon" />
              <span>{shownError}</span>
            </p>
          )}
        </form>
      )}
    </Dialog>
  );
}
