/**
 * Section reveals with anime.js v5 (docs/reference/animejs-v5.md §9, §11, §12, §17).
 * - `[data-reveal]` elements fade and rise once when they enter the viewport.
 * - `[data-reveal-words]` headlines reveal word by word (splitText keeps one accessible copy).
 * Elements already on screen (or above it) at mount are left untouched, so content is never hidden by an
 * observer that has nothing to observe. Under reduced motion nothing animates.
 */
import { useLayoutEffect, type RefObject } from 'react';
import { animate, createScope, onScroll, splitText, stagger } from 'animejs';

const ENTER = 'bottom-=8% top';
/** Play on enter; if the visitor scrolls past before it finishes, jump to the end so nothing stays hidden. */
const SYNC = 'play complete';

function startsBelowViewport(el: Element): boolean {
  return el.getBoundingClientRect().top > window.innerHeight * 0.92;
}

export function useReveal(root: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    if (!root.current || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const scope = createScope({ root, mediaQueries: { reduceMotion: '(prefers-reduced-motion: reduce)' } });
    scope.add(() => {
      if (scope.matches.reduceMotion) return;
      const el = root.current;
      if (!el) return;
      el.querySelectorAll<HTMLElement>('[data-reveal-words]').forEach((heading) => {
        if (!startsBelowViewport(heading)) return;
        const split = splitText(heading, { words: { wrap: 'clip' } });
        animate(split.words, {
          y: ['105%', '0%'],
          duration: 720,
          ease: 'out(4)',
          delay: stagger(45),
          autoplay: onScroll({ target: heading, enter: ENTER, sync: SYNC, repeat: false }),
        });
      });
      el.querySelectorAll<HTMLElement>('[data-reveal]').forEach((item) => {
        if (!startsBelowViewport(item)) return;
        const order = Number(item.dataset.reveal) || 0;
        animate(item, {
          opacity: [0, 1],
          y: [20, 0],
          duration: 640,
          delay: order * 70,
          ease: 'out(3)',
          autoplay: onScroll({ target: item, enter: ENTER, sync: SYNC, repeat: false }),
        });
      });
    });
    return () => scope.revert();
  }, [root]);
}
