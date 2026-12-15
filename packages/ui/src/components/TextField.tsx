/**
 * Text input with label, hint and error. Errors are linked with aria-describedby and flagged with aria-invalid.
 * `type="password"` adds a Show/Hide button (named "Show password"/"Hide password") and announces the new state in
 * a polite live region; the password is hidden again when its form submits.
 */
import { useEffect, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { EyeIcon, EyeOffIcon } from '../icons/icons';
import { FieldError, FieldHint, FieldLabel, hasContent, useFieldIds } from './FormField';
import { LiveRegion } from './LiveRegion';
import { cx } from './internal/cx';
import { mergeRefs } from './internal/refs';
import './forms.css';

export type TextFieldType = 'text' | 'email' | 'password' | 'search' | 'tel' | 'url' | 'number';

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'type'> {
  label: ReactNode;
  hint?: ReactNode;
  /** Error message. When present the input gets aria-invalid and the message is announced with the field. */
  error?: ReactNode;
  /** Adds "(optional)" to the label. */
  optional?: boolean;
  /** Visually hide the label (it remains the accessible name). */
  hideLabel?: boolean;
  type?: TextFieldType;
  /** Width hint in characters for short inputs (e.g. 4 for a year). */
  widthChars?: number;
  /** Class for the outer field wrapper (`className` goes on the <input>). */
  fieldClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

export function TextField({
  label,
  hint,
  error,
  optional,
  hideLabel,
  type = 'text',
  widthChars,
  id: idProp,
  className,
  fieldClassName,
  disabled,
  ref,
  ...rest
}: TextFieldProps) {
  const hasError = hasContent(error);
  const { id, hintId, errorId, describedBy } = useFieldIds(idProp, hasContent(hint), hasError, rest['aria-describedby']);
  const isPassword = type === 'password';
  const [reveal, setReveal] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const setRefs = useMemo(() => mergeRefs(inputRef, ref), [ref]);

  useEffect(() => {
    const form = inputRef.current?.form;
    if (!isPassword || !form) return;
    const onSubmit = () => setReveal(false);
    form.addEventListener('submit', onSubmit);
    return () => form.removeEventListener('submit', onSubmit);
  }, [isPassword]);

  const toggleReveal = () => {
    const next = !reveal;
    setReveal(next);
    setAnnouncement(next ? 'Your password is visible' : 'Your password is hidden');
  };

  return (
    <div className={cx('mg-field', hasError && 'mg-field--invalid', fieldClassName)}>
      <FieldLabel htmlFor={id} optional={optional} hidden={hideLabel}>
        {label}
      </FieldLabel>
      {hasContent(hint) && <FieldHint id={hintId}>{hint}</FieldHint>}
      {hasError && <FieldError id={errorId}>{error}</FieldError>}
      <div
        className={cx('mg-input', isPassword && 'mg-input--password', disabled && 'mg-input--disabled')}
        style={widthChars ? { maxWidth: `calc(${widthChars}ch + 2.75em)` } : undefined}
      >
        <input
          {...rest}
          ref={setRefs}
          id={id}
          type={isPassword && reveal ? 'text' : type}
          disabled={disabled}
          className={cx('mg-input__control', className)}
          aria-describedby={describedBy}
          aria-invalid={hasError || rest['aria-invalid'] || undefined}
          spellCheck={isPassword ? false : rest.spellCheck}
          autoCapitalize={isPassword ? 'off' : rest.autoCapitalize}
        />
        {isPassword && (
          <button
            type="button"
            className="mg-input__reveal"
            aria-controls={id}
            aria-label={reveal ? 'Hide password' : 'Show password'}
            disabled={disabled}
            onClick={toggleReveal}
          >
            {reveal ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
            <span aria-hidden="true">{reveal ? 'Hide' : 'Show'}</span>
          </button>
        )}
      </div>
      {isPassword && <LiveRegion message={announcement} />}
    </div>
  );
}
