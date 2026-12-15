/**
 * Disclosure (show/hide) and Accordion. The trigger is a <button> with aria-expanded and aria-controls; the panel
 * height animates with anime.js (interruptible, instant under reduced motion). Closed panels use
 * hidden="until-found" where supported, so browser find-in-page can still reveal and open them.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { animate, type JSAnimation } from 'animejs';
import { cx } from './internal/cx';
import { prefersReducedMotion } from './internal/env';
import { useControllableState } from './internal/useControllableState';
import './Disclosure.css';

type HeadingLevel = 2 | 3 | 4 | 5 | 6;

function setHidden(panel: HTMLElement, hidden: boolean): void {
  if (hidden) panel.setAttribute('hidden', 'until-found');
  else panel.removeAttribute('hidden');
}

function clearInline(panel: HTMLElement): void {
  panel.style.removeProperty('height');
  panel.style.removeProperty('overflow');
}

/** Animates a panel's height between 0 and its content height whenever `open` changes. */
function useCollapse(panelRef: RefObject<HTMLElement | null>, open: boolean): void {
  const applied = useRef<boolean | null>(null);
  const animation = useRef<JSAnimation | null>(null);

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    if (applied.current === null) {
      applied.current = open;
      setHidden(panel, !open);
      return;
    }
    if (applied.current === open) return;
    applied.current = open;
    animation.current?.cancel();
    animation.current = null;

    if (prefersReducedMotion()) {
      clearInline(panel);
      setHidden(panel, !open);
      return;
    }
    const from = panel.hasAttribute('hidden') ? 0 : panel.getBoundingClientRect().height;
    setHidden(panel, false);
    const to = open ? panel.scrollHeight : 0;
    if (Math.abs(to - from) < 1) {
      clearInline(panel);
      setHidden(panel, !open);
      return;
    }
    panel.style.overflow = 'hidden';
    animation.current = animate(panel, {
      height: [from, to],
      duration: Math.min(420, Math.max(200, 160 + Math.abs(to - from) * 0.35)),
      ease: open ? 'out(3)' : 'inOut(2)',
      onComplete: () => {
        clearInline(panel);
        if (!open) setHidden(panel, true);
        animation.current = null;
      },
    });
  }, [open, panelRef]);

  useEffect(
    () => () => {
      animation.current?.cancel();
    },
    [],
  );
}

export interface DisclosureProps {
  /** Trigger text (keep it short; it is the button's name). */
  summary: ReactNode;
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Wrap the trigger in a heading (h2–h6) when the panel is a section of the page (FAQ, accordion). */
  headingLevel?: HeadingLevel;
  /** Id of the wrapper element (useful for deep links); the trigger and panel ids derive from it. */
  id?: string;
  disabled?: boolean;
  className?: string;
}

export function Disclosure({
  summary,
  children,
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  headingLevel,
  id: idProp,
  disabled = false,
  className,
}: DisclosureProps) {
  const generated = `mg-disclosure-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const baseId = idProp ?? generated;
  const triggerId = `${baseId}-trigger`;
  const panelId = `${baseId}-panel`;
  const [open, setOpen] = useControllableState(openProp, defaultOpen, onOpenChange);
  const panelRef = useRef<HTMLDivElement>(null);
  const setOpenRef = useRef(setOpen);
  setOpenRef.current = setOpen;
  useCollapse(panelRef, open);

  // Find-in-page revealed a closed panel: keep it open.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    const onBeforeMatch = () => setOpenRef.current(true);
    panel.addEventListener('beforematch', onBeforeMatch);
    return () => panel.removeEventListener('beforematch', onBeforeMatch);
  }, []);

  const trigger = (
    <button
      type="button"
      id={triggerId}
      className="mg-disclosure__trigger"
      aria-expanded={open}
      aria-controls={panelId}
      disabled={disabled}
      data-mg-disclosure-trigger=""
      onClick={() => setOpen(!open)}
    >
      <span className="mg-disclosure__summary">{summary}</span>
      <span className="mg-disclosure__icon" aria-hidden="true" />
    </button>
  );
  const Heading = headingLevel ? (`h${headingLevel}` as const) : null;

  return (
    <div id={idProp} className={cx('mg-disclosure', open && 'mg-disclosure--open', className)}>
      {Heading ? <Heading className="mg-disclosure__heading">{trigger}</Heading> : trigger}
      <div ref={panelRef} id={panelId} className="mg-disclosure__panel">
        <div className="mg-disclosure__content">{children}</div>
      </div>
    </div>
  );
}

export interface AccordionItem {
  /** Stable id, also the item's element id (e.g. "faq-video" for #faq-video deep links). */
  id: string;
  title: ReactNode;
  content: ReactNode;
  disabled?: boolean;
}

export interface AccordionProps {
  items: AccordionItem[];
  /** Heading level wrapping each trigger (default 3). */
  headingLevel?: HeadingLevel;
  /** Allow several panels open at once (default true). */
  allowMultiple?: boolean;
  /** Open item ids (controlled). */
  value?: string[];
  defaultValue?: string[];
  onValueChange?: (openIds: string[]) => void;
  className?: string;
}

/** A set of disclosures with Up/Down/Home/End moving between the headers. */
export function Accordion({
  items,
  headingLevel = 3,
  allowMultiple = true,
  value,
  defaultValue = [],
  onValueChange,
  className,
}: AccordionProps) {
  const [openIds, setOpenIds] = useControllableState<string[]>(value, defaultValue, onValueChange);
  const rootRef = useRef<HTMLDivElement>(null);

  const toggle = (id: string, next: boolean) => {
    if (next) setOpenIds(allowMultiple ? [...openIds.filter((x) => x !== id), id] : [id]);
    else setOpenIds(openIds.filter((x) => x !== id));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (!target.matches('[data-mg-disclosure-trigger]') || !rootRef.current) return;
    const triggers = Array.from(rootRef.current.querySelectorAll<HTMLButtonElement>('[data-mg-disclosure-trigger]')).filter(
      (el) => !el.disabled && el.closest('.mg-accordion') === rootRef.current,
    );
    const index = triggers.indexOf(target as HTMLButtonElement);
    if (index === -1) return;
    let next: HTMLButtonElement | undefined;
    if (event.key === 'ArrowDown') next = triggers[(index + 1) % triggers.length];
    else if (event.key === 'ArrowUp') next = triggers[(index - 1 + triggers.length) % triggers.length];
    else if (event.key === 'Home') next = triggers[0];
    else if (event.key === 'End') next = triggers[triggers.length - 1];
    if (next) {
      event.preventDefault();
      next.focus();
    }
  };

  return (
    <div ref={rootRef} className={cx('mg-accordion', className)} onKeyDown={onKeyDown}>
      {items.map((item) => (
        <Disclosure
          key={item.id}
          id={item.id}
          summary={item.title}
          headingLevel={headingLevel}
          disabled={item.disabled}
          open={openIds.includes(item.id)}
          onOpenChange={(next) => toggle(item.id, next)}
        >
          {item.content}
        </Disclosure>
      ))}
    </div>
  );
}
