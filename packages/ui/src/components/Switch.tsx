/**
 * Generic on/off switch: <button role="switch" aria-checked>, named by its visible label. State is shown by thumb
 * position and a check mark inside the thumb (never colour alone). For the theme, use ThemeToggle.
 */
import { useId, type ButtonHTMLAttributes, type MouseEvent, type ReactNode, type Ref } from 'react';
import { hasContent } from './FormField';
import { cx } from './internal/cx';
import { useControllableState } from './internal/useControllableState';
import './forms.css';

export interface SwitchProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children' | 'role' | 'type' | 'value' | 'defaultValue'> {
  label: ReactNode;
  description?: ReactNode;
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  /** Visually hide the label (it remains the accessible name). */
  hideLabel?: boolean;
  /** Show "On"/"Off" after the switch. */
  showState?: boolean;
  size?: 'sm' | 'md';
  fieldClassName?: string;
  ref?: Ref<HTMLButtonElement>;
}

export function Switch({
  label,
  description,
  checked: checkedProp,
  defaultChecked = false,
  onCheckedChange,
  hideLabel,
  showState = false,
  size = 'md',
  id: idProp,
  className,
  fieldClassName,
  onClick,
  disabled,
  ref,
  ...rest
}: SwitchProps) {
  const generated = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = idProp ?? `mg-switch-${generated}`;
  const labelId = `${id}-label`;
  const descriptionId = hasContent(description) ? `${id}-desc` : undefined;
  const [checked, setChecked] = useControllableState(checkedProp, defaultChecked, onCheckedChange);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (!event.defaultPrevented) setChecked(!checked);
  };

  return (
    <div className={cx('mg-switch', `mg-switch--${size}`, disabled && 'mg-switch--disabled', fieldClassName)}>
      <button
        {...rest}
        ref={ref}
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        disabled={disabled}
        className={cx('mg-switch__button', className)}
        onClick={handleClick}
      >
        <span className="mg-switch__track" aria-hidden="true">
          <span className="mg-switch__thumb">
            <svg viewBox="0 0 12 12" focusable="false">
              <path d="M2.75 6.25l2.25 2.25 4.25-4.75" />
            </svg>
          </span>
        </span>
        {showState && (
          <span className="mg-switch__state" aria-hidden="true">
            {checked ? 'On' : 'Off'}
          </span>
        )}
      </button>
      <span className={cx('mg-switch__text', hideLabel && 'mg-visually-hidden')}>
        <label id={labelId} htmlFor={id} className="mg-switch__label">
          {label}
        </label>
        {descriptionId && (
          <span id={descriptionId} className="mg-switch__description">
            {description}
          </span>
        )}
      </span>
    </div>
  );
}
