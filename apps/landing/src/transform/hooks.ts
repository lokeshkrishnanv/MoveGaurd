/** Small browser hooks for the transformation section (no per-frame React state). */
import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import type { Quality } from './three/geometry';

function mediaStore(query: string) {
  return {
    subscribe(cb: () => void) {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => undefined;
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    get(): boolean {
      return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
    },
  };
}

const stores = new Map<string, ReturnType<typeof mediaStore>>();
export function useMediaQuery(query: string): boolean {
  let store = stores.get(query);
  if (!store) {
    store = mediaStore(query);
    stores.set(query, store);
  }
  return useSyncExternalStore(store.subscribe, store.get, () => false);
}

export const useReducedMotion = (): boolean => useMediaQuery('(prefers-reduced-motion: reduce)');

/** Live intersection state of an element (with a margin), for lazy mounting and pausing. */
export function useInView(ref: RefObject<Element | null>, margin = '0px'): boolean {
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const io = new IntersectionObserver(([entry]) => setInView(!!entry?.isIntersecting), { rootMargin: `${margin} 0px ${margin} 0px` });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return inView;
}

/** Reduced geometry, fewer particles and smaller textures on touch, small or low-core devices. */
export function detectQuality(): Quality {
  if (typeof window === 'undefined') return 'high';
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const small = window.innerWidth < 820 || window.innerHeight < 560;
  const cores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8;
  return coarse || small || cores <= 4 ? 'low' : 'high';
}
