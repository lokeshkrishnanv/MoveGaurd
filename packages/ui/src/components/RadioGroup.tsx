/**
 * Radio group (ARIA radio group pattern): one tab stop with roving tabindex, arrow keys move and select (wrapping),
 * Home/End jump, Space selects. Pass `name` to submit the value with a native form (hidden input).
 */
import { useId, type ReactNode } from 'react';
import { FieldError, FieldHint, hasContent } from './FormField';
import { cx } from './internal/cx';
import { useControllableState } from './internal/useControllableState';
import { useRovingRadio } from './internal/useRovingRadio';
import './forms.css';

export interface RadioOption<T extends string = string> {
  value: T;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps<T extends string = string> {
  /** Visible group label (the radiogroup's accessible name). */
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  options: RadioOption<T>[];
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  /** Form field name: renders a hidden input carrying the value. */
  name?: string;
  required?: boolean;
  disabled?: boolean;
  /** Lay options out in a row (keyboard behaviour is identical). */
  orientation?: 'vertical' | 'horizontal';
  id?: string;
  className?: string;
}

export function RadioGroup<T extends string = string>({
  label,
  hint,
  error,
  options,
  value: valueProp,
  defaultValue,
  onChange,
  name,
  required,
  disabled = false,
  orientation = 'vertical',
  id: idProp,
  className,
}: RadioGroupProps<T>) {
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = idProp ?? `mg-radio-${generated}`;
  const labelId = `${id}-label`;
  const hasError = hasContent(error);
  const hintId = hasContent(hint) ? `${id}-hint` : undefined;
  const errorId = hasError ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const [value, setValue] = useControllableState<T | undefined>(valueProp, defaultValue, (v) => {
    if (v !== undefined) onChange?.(v);
  });
  const { tabStop, register, onKeyDown } = useRovingRadio(options, value, (v) => setValue(v), disabled);

  return (
    <div
      id={id}
      role="radiogroup"
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      aria-required={required || undefined}
      aria-invalid={hasError || undefined}
      aria-disabled={disabled || undefined}
      className={cx('mg-field', 'mg-radio-group', hasError && 'mg-field--invalid', className)}
    >
      <span id={labelId} className="mg-field__label">
        {label}
      </span>
      {hasContent(hint) && <FieldHint id={hintId}>{hint}</FieldHint>}
      {hasError && <FieldError id={errorId}>{error}</FieldError>}
      <div className={cx('mg-radio-group__options', orientation === 'horizontal' && 'mg-radio-group__options--row')}>
        {options.map((option, index) => {
          const checked = option.value === value;
          const optionDisabled = disabled || option.disabled;
          const descriptionId = hasContent(option.description) ? `${id}-option-${index}-desc` : undefined;
          return (
            <div
              key={option.value}
              ref={register(option.value)}
              role="radio"
              aria-checked={checked}
              aria-disabled={optionDisabled || undefined}
              aria-describedby={descriptionId}
              tabIndex={!optionDisabled && option.value === tabStop ? 0 : -1}
              className={cx('mg-radio', checked && 'mg-radio--checked', optionDisabled && 'mg-radio--disabled')}
              onClick={() => {
                if (!optionDisabled) setValue(option.value);
              }}
              onKeyDown={(event) => onKeyDown(event, option.value)}
            >
              <span className="mg-radio__control" aria-hidden="true" />
              <span className="mg-radio__text">
                <span className="mg-radio__label">{option.label}</span>
                {descriptionId && (
                  <span id={descriptionId} className="mg-radio__description">
                    {option.description}
                  </span>
                )}
              </span>
            </div>
          );
        })}
      </div>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
    </div>
  );
}
