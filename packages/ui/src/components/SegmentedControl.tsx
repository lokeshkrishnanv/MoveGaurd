/**
 * Segmented control: a compact single choice (e.g. a chart range or view). Radio-group semantics with roving
 * tabindex; arrow keys move and select. Needs an accessible name: a visible `label` or `aria-label`.
 */
import { useId, type ReactNode } from 'react';
import { cx } from './internal/cx';
import { useControllableState } from './internal/useControllableState';
import { useRovingRadio } from './internal/useRovingRadio';
import './forms.css';

export interface SegmentOption<T extends string = string> {
  value: T;
  label: ReactNode;
  /** Decorative icon before the label. */
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentOption<T>[];
  value?: T;
  defaultValue?: T;
  onChange?: (value: T) => void;
  /** Visible label rendered before the control. */
  label?: ReactNode;
  /** Accessible name when there is no visible label. */
  'aria-label'?: string;
  size?: 'sm' | 'md';
  disabled?: boolean;
  fullWidth?: boolean;
  className?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value: valueProp,
  defaultValue,
  onChange,
  label,
  'aria-label': ariaLabel,
  size = 'md',
  disabled = false,
  fullWidth = false,
  className,
}: SegmentedControlProps<T>) {
  const labelId = `mg-seg-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const [value, setValue] = useControllableState<T | undefined>(valueProp, defaultValue ?? options[0]?.value, (v) => {
    if (v !== undefined) onChange?.(v);
  });
  const { tabStop, register, onKeyDown } = useRovingRadio(options, value, (v) => setValue(v), disabled);

  return (
    <div className={cx('mg-segmented-field', className)}>
      {label && (
        <span id={labelId} className="mg-field__label">
          {label}
        </span>
      )}
      <div
        role="radiogroup"
        aria-labelledby={label ? labelId : undefined}
        aria-label={label ? undefined : ariaLabel}
        aria-disabled={disabled || undefined}
        className={cx('mg-segmented', `mg-segmented--${size}`, fullWidth && 'mg-segmented--full')}
      >
        {options.map((option) => {
          const checked = option.value === value;
          const optionDisabled = disabled || option.disabled;
          return (
            <button
              key={option.value}
              ref={register(option.value)}
              type="button"
              role="radio"
              aria-checked={checked}
              disabled={optionDisabled}
              tabIndex={!optionDisabled && option.value === tabStop ? 0 : -1}
              className={cx('mg-segmented__option', checked && 'mg-segmented__option--checked')}
              onClick={() => setValue(option.value)}
              onKeyDown={(event) => onKeyDown(event, option.value)}
            >
              {option.icon && (
                <span className="mg-segmented__icon" aria-hidden="true">
                  {option.icon}
                </span>
              )}
              <span>{option.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
