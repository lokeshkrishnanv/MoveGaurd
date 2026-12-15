import { useCallback, useRef, useState } from 'react';

/**
 * State that is controlled when `value` is provided and uncontrolled otherwise. `onChange` fires for user changes
 * in both modes (only when the value actually changes).
 */
export function useControllableState<T>(
  value: T | undefined,
  defaultValue: T,
  onChange?: (next: T) => void,
): [T, (next: T) => void] {
  const [internal, setInternal] = useState<T>(defaultValue);
  const controlled = value !== undefined;
  const current = controlled ? (value as T) : internal;
  const currentRef = useRef(current);
  currentRef.current = current;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const setValue = useCallback(
    (next: T) => {
      if (Object.is(next, currentRef.current)) return;
      if (!controlled) setInternal(next);
      currentRef.current = next;
      onChangeRef.current?.(next);
    },
    [controlled],
  );
  return [current, setValue];
}
