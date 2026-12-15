/**
 * "01 … 08" variation selector: an ARIA tablist with roving tabindex, arrow/Home/End keys (automatic
 * activation), visible focus and the active tab in its variation accent. Rendered once per layer; only the
 * State A copy is interactive (the State B copy sits inside an inert, aria-hidden layer).
 */
import type { CSSProperties, KeyboardEvent } from 'react';
import type { VariationId } from '../models';
import { HERO_COPY } from './copy';
import { HERO_VARIATIONS } from './variations';

export const TAB_ID = (id: VariationId) => `mg-hero-tab-${id}`;
export const PANEL_ID = 'mg-hero-panel';

interface Props {
  selected: VariationId;
  interactive: boolean;
  onSelect?: (id: VariationId) => void;
}

export function VariationSelector({ selected, interactive, onSelect }: Props) {
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const n = HERO_VARIATIONS.length;
    let next = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (index + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (index - 1 + n) % n;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = n - 1;
    if (next < 0) return;
    e.preventDefault();
    const v = HERO_VARIATIONS[next]!;
    onSelect?.(v.id);
    const list = e.currentTarget.parentElement;
    list?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };

  return (
    <div className="mg-hero__tabs" role="tablist" aria-label={interactive ? HERO_COPY.selectorLabel : undefined} aria-orientation="horizontal">
      {HERO_VARIATIONS.map((v, i) => {
        const active = v.id === selected;
        return (
          <button
            key={v.id}
            type="button"
            role="tab"
            id={interactive ? TAB_ID(v.id) : undefined}
            aria-selected={active}
            aria-controls={interactive ? PANEL_ID : undefined}
            tabIndex={interactive && active ? 0 : -1}
            className="mg-hero__tab"
            data-mirror={`tab-${v.id}`}
            style={{ '--tab-accent': v.accent, '--tab-ink': v.ink } as CSSProperties}
            onClick={interactive ? () => onSelect?.(v.id) : undefined}
            onKeyDown={interactive ? (e) => onKeyDown(e, i) : undefined}
          >
            <span className="mg-hero__tab-index">{v.index}</span>
            <span className="mg-visually-hidden"> {v.name}</span>
          </button>
        );
      })}
    </div>
  );
}
