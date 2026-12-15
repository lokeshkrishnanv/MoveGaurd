/** React hooks shared by the charts and the pose renderer. Feature-detected (jsdom has no ResizeObserver/matchMedia). */
import { useCallback, useState, useSyncExternalStore } from 'react';

export interface ElementSize {
  width: number;
  height: number;
  /** false until a real (non-zero) measurement arrived; the fallback size is used until then */
  measured: boolean;
}

/**
 * Observes an element's content box. Returns a ref callback (React 19 ref cleanup disconnects the observer)
 * and the latest size. Re-renders only when the size changes by at least half a pixel.
 */
export function useElementSize<T extends Element>(
  fallbackWidth: number,
  fallbackHeight: number,
): [(node: T | null) => void | (() => void), ElementSize] {
  const [size, setSize] = useState<ElementSize>({ width: fallbackWidth, height: fallbackHeight, measured: false });

  const ref = useCallback((node: T | null) => {
    if (!node) return;
    const update = (width: number, height: number) => {
      if (!(width > 0)) return;
      setSize((prev) =>
        prev.measured && Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
          ? prev
          : { width, height, measured: true },
      );
    };
    const rect = node.getBoundingClientRect();
    update(rect.width, rect.height);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[entries.length - 1];
      if (entry) update(entry.contentRect.width, entry.contentRect.height);
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return [ref, size];
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function subscribeReducedMotion(onChange: () => void): () => void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  mql.addEventListener?.('change', onChange);
  return () => mql.removeEventListener?.('change', onChange);
}

export function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia(REDUCED_MOTION_QUERY).matches
    : false;
}

/** Live `prefers-reduced-motion: reduce` flag. Server snapshot is `true` (no motion until known). */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => true);
}
