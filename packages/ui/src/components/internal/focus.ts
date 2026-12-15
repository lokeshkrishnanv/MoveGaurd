/** Focus helpers. No layout reads, so they behave the same in jsdom and in browsers. */

export const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  'iframe',
  'audio[controls]',
  'video[controls]',
  '[contenteditable]:not([contenteditable="false"])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/** Tabbable elements inside `root`, in DOM order, skipping hidden/inert subtrees and negative tabindex. */
export function getTabbable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => el.tabIndex >= 0 && !el.closest('[hidden], [inert], [aria-hidden="true"]'),
  );
}

/** Focuses an element without scrolling the page when supported; returns whether focus landed on it. */
export function focusElement(el: HTMLElement | null | undefined, preventScroll = false): boolean {
  if (!el || typeof el.focus !== 'function') return false;
  try {
    el.focus({ preventScroll });
  } catch {
    el.focus();
  }
  return document.activeElement === el;
}

/** Makes a non-focusable target (e.g. <main>) focusable for programmatic focus, then focuses it. */
export function focusTarget(el: HTMLElement | null, preventScroll = false): boolean {
  if (!el) return false;
  if (!el.matches(FOCUSABLE_SELECTOR) && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  return focusElement(el, preventScroll);
}
