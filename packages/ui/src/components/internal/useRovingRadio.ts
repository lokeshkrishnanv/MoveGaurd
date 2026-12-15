import { useCallback, useRef, type KeyboardEvent } from 'react';

export interface RovingOption<T extends string> {
  value: T;
  disabled?: boolean;
}

/**
 * Roving tabindex for a single-choice group (ARIA radio group pattern): one tab stop (the checked option, else the
 * first enabled one); arrow keys move focus and select, wrapping; Home/End jump; Space selects the focused option.
 */
export function useRovingRadio<T extends string>(
  options: RovingOption<T>[],
  value: T | undefined,
  onSelect: (value: T) => void,
  groupDisabled = false,
) {
  const nodes = useRef(new Map<T, HTMLElement>());
  const enabled = groupDisabled ? [] : options.filter((o) => !o.disabled);
  const tabStop = enabled.some((o) => o.value === value) ? value : enabled[0]?.value;

  const register = useCallback(
    (optionValue: T) => (node: HTMLElement | null) => {
      if (node) nodes.current.set(optionValue, node);
      else nodes.current.delete(optionValue);
    },
    [],
  );

  const move = (from: T, step: number | 'first' | 'last') => {
    if (enabled.length === 0) return;
    let index: number;
    if (step === 'first') index = 0;
    else if (step === 'last') index = enabled.length - 1;
    else {
      const current = enabled.findIndex((o) => o.value === from);
      index = (Math.max(current, 0) + step + enabled.length) % enabled.length;
    }
    const next = enabled[index].value;
    nodes.current.get(next)?.focus();
    onSelect(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLElement>, optionValue: T) => {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault();
        move(optionValue, 1);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault();
        move(optionValue, -1);
        break;
      case 'Home':
        event.preventDefault();
        move(optionValue, 'first');
        break;
      case 'End':
        event.preventDefault();
        move(optionValue, 'last');
        break;
      case ' ':
        event.preventDefault();
        if (enabled.some((o) => o.value === optionValue)) onSelect(optionValue);
        break;
      default:
        break;
    }
  };

  return { tabStop, register, onKeyDown };
}
