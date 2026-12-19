/**
 * Hand-over from the build-time static page (render.tsx) to React. main.tsx starts it just before createRoot; React's
 * first commit replaces the static page in one step (createRoot clears its container when it commits), and Root's
 * layout effect completes it before that commit is painted:
 * - focus: a keyboard user who already moved focus into the static page keeps it on the same link in React's page;
 * - `data-mg-static-seen` on <html> when the visitor has already seen the static page, so the first-load screen
 *   (shell.css) does not cover content that is already on screen;
 * - the static-page marker on #root is removed.
 */
import { SHELL_ROOT_ATTR } from './inject';

/** Set on <html> when React took over a static page that had already been painted. */
export const STATIC_SEEN_ATTR = 'data-mg-static-seen';

/** What had focus in the static page. */
export interface FocusTarget {
  id: string;
  tag: string;
  href: string | null;
  text: string;
  className: string;
  /** Which of the page's elements with this tag, href and text it was (the header and footer repeat links). */
  index: number;
}

interface Handover {
  container: HTMLElement;
  /** The build's static page was in #root when React started. */
  present: boolean;
  /** Its route (the marker's value: home, privacy, terms or notFound). */
  route: string | null;
  /** Whether it had been painted (decided once, at the first question). */
  seen: boolean | null;
  heroClaimed: boolean;
  focus: FocusTarget | null;
  done: boolean;
  stopTracking: () => void;
}

let current: Handover | null = null;

/**
 * Whether the page has painted content. Before React runs, the only content is the static page, so this tells
 * whether the visitor has seen it. Unknown (no Paint Timing) counts as seen: never cover content that may be visible.
 */
export function contentHasPainted(perf: Pick<Performance, 'getEntriesByType'> | undefined = globalThis.performance): boolean {
  try {
    const types = typeof PerformanceObserver === 'undefined' ? undefined : PerformanceObserver.supportedEntryTypes;
    if (!perf || !types?.includes('paint')) return true;
    return perf.getEntriesByType('paint').some((e) => e.name === 'first-contentful-paint');
  } catch {
    return true;
  }
}

const textOf = (el: Element) => (el.textContent ?? '').trim();

/** Elements of `root` with the same tag, href and text as `target`, in document order. */
function twins(root: HTMLElement, target: Pick<FocusTarget, 'tag' | 'href' | 'text'>): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(target.tag.toLowerCase())).filter(
    (el) => el.getAttribute('href') === target.href && textOf(el) === target.text,
  );
}

function describe(el: HTMLElement, root: HTMLElement): FocusTarget {
  const target = { id: el.id, tag: el.tagName, href: el.getAttribute('href'), text: textOf(el), className: el.classList[0] ?? '', index: 0 };
  target.index = Math.max(0, twins(root, target).indexOf(el));
  return target;
}

/** The element of React's page that stands where `target` stood in the static page (same id, link or control). */
export function findFocusTarget(root: HTMLElement, target: FocusTarget): HTMLElement | null {
  if (target.id) {
    const byId = root.ownerDocument.getElementById(target.id);
    if (byId && root.contains(byId)) return byId;
  }
  const same = twins(root, target);
  if (same.length) return same[Math.min(target.index, same.length - 1)]!;
  if (!target.className) return null;
  return (Array.from(root.getElementsByClassName(target.className)) as HTMLElement[]).find((el) => textOf(el) === target.text) ?? null;
}

/** main.tsx, before createRoot: remembers whether #root holds the static page and follows focus inside it. */
export function beginShellHandover(container: HTMLElement): void {
  current?.stopTracking();
  const route = container.getAttribute(SHELL_ROOT_ATTR);
  const present = route !== null;
  const handover: Handover = { container, present, route, seen: null, heroClaimed: false, focus: null, done: false, stopTracking: () => undefined };
  if (present) {
    const track = (el: Element | null) => {
      if (el instanceof HTMLElement && el !== container && container.contains(el)) handover.focus = describe(el, container);
    };
    track(document.activeElement);
    const onFocus = (e: FocusEvent) => track(e.target as Element | null);
    container.addEventListener('focusin', onFocus);
    handover.stopTracking = () => container.removeEventListener('focusin', onFocus);
  }
  current = handover;
}

/** True when React replaced a static page that the visitor had already seen. */
export function staticPageSeen(): boolean {
  if (!current?.present) return false;
  current.seen ??= contentHasPainted();
  return current.seen;
}

/**
 * For the hero's entrance animation, called as the hero mounts: true when this mount replaces a static home page the
 * visitor has already seen (its headline must not disappear and rise again). Only once, and only during React's first
 * commit: a hero mounted later (after navigating) plays its entrance.
 */
export function claimStaticHero(): boolean {
  if (!current || current.heroClaimed || current.done || current.route !== 'home') return false;
  current.heroClaimed = true;
  return staticPageSeen();
}

/** Root, in a layout effect after React's first commit (idempotent). */
export function completeShellHandover(): void {
  const h = current;
  if (!h || h.done) return;
  h.done = true;
  h.stopTracking();
  if (!h.present) return;
  h.container.removeAttribute(SHELL_ROOT_ATTR);
  if (staticPageSeen()) document.documentElement.setAttribute(STATIC_SEEN_ATTR, '');
  const active = document.activeElement;
  if (h.focus && (!active || active === document.body)) findFocusTarget(h.container, h.focus)?.focus({ preventScroll: true });
}

/** Tests only: forget the current hand-over. */
export function resetShellHandover(): void {
  current?.stopTracking();
  current = null;
}
