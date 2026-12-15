/**
 * Environment helpers, feature-detected so components work in jsdom (no matchMedia, no Web Animations API),
 * in old browsers and during tests.
 */
import { useSyncExternalStore } from 'react';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export const canUseDOM = typeof window !== 'undefined' && typeof document !== 'undefined';

/**
 * True when the user asked for reduced motion, and also when the preference cannot be read at all
 * (no matchMedia): without a way to know, we choose no motion.
 */
export function prefersReducedMotion(): boolean {
  if (!canUseDOM || typeof window.matchMedia !== 'function') return true;
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

function subscribeReducedMotion(onChange: () => void): () => void {
  if (!canUseDOM || typeof window.matchMedia !== 'function') return () => {};
  const mql = window.matchMedia(REDUCED_MOTION_QUERY);
  mql.addEventListener?.('change', onChange);
  return () => mql.removeEventListener?.('change', onChange);
}

/** Live reduced-motion flag (see `prefersReducedMotion`). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReducedMotion, prefersReducedMotion, () => true);
}

/** Smooth scrolling unless motion is reduced. */
export function scrollBehavior(): ScrollBehavior {
  return prefersReducedMotion() ? 'auto' : 'smooth';
}
