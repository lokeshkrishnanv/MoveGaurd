/**
 * Field scaffolding shared by TextField, Select and custom controls: label, optional hint, error message, and the
 * ids a control needs (aria-describedby lists the hint then the error; aria-invalid is set while an error shows).
 * The error sits between the hint and the control so it stays visible above an on-screen keyboard.
 */
import { useId, type ReactNode } from 'react';
import { cx } from './internal/cx';
import { AttentionIcon } from './internal/toneIcons';
import './forms.css';

export interface FieldControlProps {
  id: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
}

export interface FieldIds {
  id: string;
  hintId?: string;
  errorId?: string;
  describedBy?: string;
}

/** Builds the ids for a field. `extra` ids (e.g. a password-strength note) are appended to aria-describedby. */
export function useFieldIds(idProp: string | undefined, hasHint: boolean, hasError: boolean, extra?: string): FieldIds {
  const generated = useId();
  const id = idProp ?? `mg-field-${generated.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const hintId = hasHint ? `${id}-hint` : undefined;
  const errorId = hasError ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId, extra].filter(Boolean).join(' ') || undefined;
  return { id, hintId, errorId, describedBy };
}

export function FieldLabel({
  htmlFor,
  id,
  optional,
  hidden,
  children,
}: {
  htmlFor?: string;
  id?: string;
  optional?: boolean;
  hidden?: boolean;
  children: ReactNode;
}) {
  const className = cx('mg-field__label', hidden && 'mg-visually-hidden');
  const content = (
    <>
      {children}
      {optional && <span className="mg-field__optional"> (optional)</span>}
    </>
  );
  return htmlFor ? (
    <label htmlFor={htmlFor} id={id} className={className}>
      {content}
    </label>
  ) : (
    <span id={id} className={className}>
      {content}
    </span>
  );
}

/** True when a ReactNode would render something (used to decide whether an error is present). */
export function hasContent(node: ReactNode): boolean {
  return node !== undefined && node !== null && node !== false && node !== '';
}

export function FieldHint({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="mg-field__hint">
      {children}
    </p>
  );
}

export function FieldError({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="mg-field__error">
      <AttentionIcon size={16} className="mg-field__error-icon" />
      <span>
        <span className="mg-visually-hidden">Error: </span>
        {children}
      </span>
    </p>
  );
}

export interface FormFieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Adds "(optional)" to the label. Fields are assumed required unless marked optional. */
  optional?: boolean;
  /** Visually hide the label (it stays the accessible name). */
  hideLabel?: boolean;
  /** Control id (generated when omitted). */
  id?: string;
  className?: string;
  /** Renders the control with the ids and ARIA wiring it needs. */
  children: (control: FieldControlProps) => ReactNode;
}

/** Label + hint + error around any control: <FormField label="Height">{(p) => <input {...p} />}</FormField>. */
export function FormField({ label, hint, error, optional, hideLabel, id: idProp, className, children }: FormFieldProps) {
  const hasError = hasContent(error);
  const { id, hintId, errorId, describedBy } = useFieldIds(idProp, hasContent(hint), hasError);
  return (
    <div className={cx('mg-field', hasError && 'mg-field--invalid', className)}>
      <FieldLabel htmlFor={id} optional={optional} hidden={hideLabel}>
        {label}
      </FieldLabel>
      {hasContent(hint) && <FieldHint id={hintId}>{hint}</FieldHint>}
      {hasError && <FieldError id={errorId}>{error}</FieldError>}
      {children({ id, 'aria-describedby': describedBy, 'aria-invalid': hasError ? true : undefined })}
    </div>
  );
}
