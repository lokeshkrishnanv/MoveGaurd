import { Fragment, type HTMLAttributes, type ReactNode } from 'react';
import { cx } from './internal/cx';
import './a11y.css';

export interface KbdProps extends HTMLAttributes<HTMLElement> {
  /** A key combination, rendered as separate keys joined by "+" (e.g. ['Ctrl', 'K']). */
  keys?: string[];
  children?: ReactNode;
}

/** Keyboard key or shortcut, e.g. <Kbd keys={['Ctrl', 'K']} /> or <Kbd>Esc</Kbd>. */
export function Kbd({ keys, className, children, ...rest }: KbdProps) {
  if (keys && keys.length > 0) {
    return (
      <kbd className={cx('mg-kbd', className)} {...rest}>
        {keys.map((key, i) => (
          <Fragment key={`${key}-${i}`}>
            {i > 0 && (
              <span className="mg-kbd__sep" aria-hidden="true">
                +
              </span>
            )}
            <kbd className="mg-kbd__key">{key}</kbd>
          </Fragment>
        ))}
      </kbd>
    );
  }
  return (
    <kbd className={cx('mg-kbd', className)} {...rest}>
      <span className="mg-kbd__key">{children}</span>
    </kbd>
  );
}
