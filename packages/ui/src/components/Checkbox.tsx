/** Native checkbox, styled, with label, optional hint and error. Supports the indeterminate (mixed) state. */
import { useEffect, useMemo, useRef, type InputHTMLAttributes, type ReactNode, type Ref } from 'react';
import { hasContent, useFieldIds } from './FormField';
import { AttentionIcon } from './internal/toneIcons';
import { cx } from './internal/cx';
import { mergeRefs } from './internal/refs';
import './forms.css';

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'size'> {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Mixed state (e.g. "select all" with some items selected). */
  indeterminate?: boolean;
  /** Class for the outer wrapper (`className` goes on the <input>). */
  fieldClassName?: string;
  ref?: Ref<HTMLInputElement>;
}

export function Checkbox({ label, hint, error, indeterminate = false, id: idProp, className, fieldClassName, ref, ...rest }: CheckboxProps) {
  const hasError = hasContent(error);
  const { id, hintId, errorId, describedBy } = useFieldIds(idProp, hasContent(hint), hasError, rest['aria-describedby']);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const setRefs = useMemo(() => mergeRefs(inputRef, ref), [ref]);

  useEffect(() => {
    if (inputRef.current) inputRef.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <div className={cx('mg-check', hasError && 'mg-check--invalid', rest.disabled && 'mg-check--disabled', fieldClassName)}>
      <span className="mg-check__control">
        <input
          {...rest}
          ref={setRefs}
          id={id}
          type="checkbox"
          className={cx('mg-check__input', className)}
          aria-describedby={describedBy}
          aria-invalid={hasError || undefined}
        />
        <svg className="mg-check__mark" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
          <path className="mg-check__tick" d="M4.75 10.5l3.5 3.5 7-7.5" />
          <path className="mg-check__dash" d="M5 10h10" />
        </svg>
      </span>
      <span className="mg-check__text">
        <label htmlFor={id} className="mg-check__label">
          {label}
        </label>
        {hasContent(hint) && (
          <span id={hintId} className="mg-check__hint">
            {hint}
          </span>
        )}
        {hasError && (
          <span id={errorId} className="mg-field__error mg-check__error">
            <AttentionIcon size={16} className="mg-field__error-icon" />
            <span>
              <span className="mg-visually-hidden">Error: </span>
              {error}
            </span>
          </span>
        )}
      </span>
    </div>
  );
}
