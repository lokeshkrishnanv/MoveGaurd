/** Scroll helpers: anchor navigation that respects reduced motion, active-section tracking, lazy mounting. */
import { useEffect, useState, type RefObject } from 'react';
import { useLocation } from 'react-router';

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;
}

/**
 * The element id a location hash points at ("#faq-video" gives "faq-video"). A malformed percent-escape (such as
 * "#%" or "#%E0") is returned as typed instead of throwing a URIError, so a crafted link can never crash a page.
 */
export function idFromHash(hash: string): string {
  const raw = hash.replace(/^#/, '');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Scrolls an element into view (smooth unless reduced motion is preferred or `instant` is set) and moves keyboard
 * focus to it without a second jump. The sticky header is accounted for by `scroll-padding-top` on <html>.
 */
export function scrollToId(id: string, options: { focus?: boolean; instant?: boolean } = {}): boolean {
  if (typeof document === 'undefined' || !id) return false;
  const el = document.getElementById(id);
  if (!el) return false;
  el.scrollIntoView({ behavior: options.instant || prefersReducedMotion() ? 'auto' : 'smooth', block: 'start' });
  if (options.focus) {
    if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  }
  return true;
}

/** Distance between an element's top and the sticky-header offset (scroll-padding-top). */
function offsetFromAnchor(el: HTMLElement): number {
  const padding = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  return el.getBoundingClientRect().top - padding;
}

/**
 * Scrolls to `location.hash` after route changes (also when the same hash is chosen again). The first load jumps
 * instantly; later navigations scroll smoothly. Because lazily rendered sections above the target can change
 * height while scrolling, the position is re-checked a few times and corrected unless the visitor has scrolled.
 */
export function useHashScroll(): void {
  const location = useLocation();
  useEffect(() => {
    const id = idFromHash(location.hash);
    if (!id) {
      if (location.key !== 'default') window.scrollTo({ top: 0 });
      return;
    }
    const instant = location.key === 'default';
    let tries = 0;
    let raf = 0;
    const timers: number[] = [];
    let userScrolled = false;
    const onUser = () => {
      userScrolled = true;
    };
    window.addEventListener('wheel', onUser, { passive: true });
    window.addEventListener('touchstart', onUser, { passive: true });
    window.addEventListener('keydown', onUser);
    let lastY = -1;
    const settle = () => {
      const el = document.getElementById(id);
      if (!el || userScrolled) return;
      const moving = Math.abs(window.scrollY - lastY) > 2; // a smooth scroll is still running: check again later
      lastY = window.scrollY;
      if (!moving && Math.abs(offsetFromAnchor(el)) > 24) el.scrollIntoView({ behavior: 'auto', block: 'start' });
    };
    // Wait a frame so freshly mounted sections exist; retry for lazily rendered content.
    const attempt = () => {
      if (scrollToId(id, { focus: true, instant })) {
        for (const ms of [400, 700, 1200, 1500, 2200, 2500]) timers.push(window.setTimeout(settle, ms));
        return;
      }
      if (++tries <= 20) raf = window.requestAnimationFrame(attempt);
    };
    raf = window.requestAnimationFrame(attempt);
    return () => {
      window.cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      window.removeEventListener('wheel', onUser);
      window.removeEventListener('touchstart', onUser);
      window.removeEventListener('keydown', onUser);
    };
  }, [location.hash, location.key]);
}

/** Id of the section currently crossing the middle band of the viewport (for nav highlighting). */
export function useActiveSection(ids: readonly string[], enabled: boolean): string | null {
  const [active, setActive] = useState<string | null>(null);
  const key = ids.join('|');
  useEffect(() => {
    if (!enabled || typeof IntersectionObserver === 'undefined') {
      setActive(null);
      return;
    }
    const visible = new Map<string, boolean>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) visible.set(e.target.id, e.isIntersecting);
        const current = key.split('|').find((id) => visible.get(id));
        setActive(current ?? null);
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    const els = key.split('|').map((id) => document.getElementById(id)).filter((el): el is HTMLElement => !!el);
    els.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [key, enabled]);
  return active;
}

/** Becomes true (once) when the element comes within `margin` of the viewport. */
export function useNearViewport(ref: RefObject<Element | null>, margin = '600px'): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    if (near) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: `${margin} 0px ${margin} 0px` },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, margin, near]);
  return near;
}
