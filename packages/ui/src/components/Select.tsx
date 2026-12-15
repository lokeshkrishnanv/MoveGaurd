/** Native <select>, styled, with label, hint and error (native keyboard and screen-reader behaviour is kept). */
import type { ReactNode, Ref, SelectHTMLAttributes } from 'react';
import { ChevronDownIcon } from '../icons/icons';
import { FieldError, FieldHint, FieldLabel, hasContent, useFieldIds } from './FormField';
import { cx } from './internal/cx';
import './forms.css';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'multiple'> {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  optional?: boolean;
  hideLabel?: boolean;
  /** Options (alternatively pass <option>/<optgroup> children). */
  options?: SelectOption[];
  /** Adds a first empty option with this text (value ""). */
  placeholder?: string;
  fieldClassName?: string;
  ref?: Ref<HTMLSelectElement>;
}

export function Select({
  label,
  hint,
  error,
  optional,
  hideLabel,
  options,
  placeholder,
  id: idProp,
  className,
  fieldClassName,
  children,
  ref,
  ...rest
}: SelectProps) {
  const hasError = hasContent(error);
  const { id, hintId, errorId, describedBy } = useFieldIds(idProp, hasContent(hint), hasError, rest['aria-describedby']);
  return (
    <div className={cx('mg-field', hasError && 'mg-field--invalid', fieldClassName)}>
      <FieldLabel htmlFor={id} optional={optional} hidden={hideLabel}>
        {label}
      </FieldLabel>
      {hasContent(hint) && <FieldHint id={hintId}>{hint}</FieldHint>}
      {hasError && <FieldError id={errorId}>{error}</FieldError>}
      <div className={cx('mg-select', rest.disabled && 'mg-select--disabled')}>
        <select
          {...rest}
          ref={ref}
          id={id}
          className={cx('mg-select__control', className)}
          aria-describedby={describedBy}
          aria-invalid={hasError || undefined}
        >
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options?.map((option) => (
            <option key={option.value} value={option.value} disabled={option.disabled}>
              {option.label}
            </option>
          ))}
          {children}
        </select>
        <ChevronDownIcon size={18} className="mg-select__chevron" />
      </div>
    </div>
  );
}
