/**
 * anime.js v5 choreography for the hero (docs/reference/animejs-v5.md §4, §11, §12, §17):
 * - intro: headline words rise through clip masks, the accent rule draws, copy and controls fade up, and
 *   the pendulum gets its first push so the opening swing performs the first reveal;
 * - variation switch (< 900 ms, interruptible): the outgoing model dissolves while the pendulum is kicked,
 *   the model swaps while invisible, the incoming model dissolves in, accents tween, the caption transitions.
 * Everything lives in one scope (reverted on unmount); reduced motion = no intro, instant switches.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';
import { createScope, createTimeline, splitText, stagger, utils, type Scope, type Timeline } from 'animejs';
import type { VariationId } from '../models';
import { claimStaticHero } from '../prerender/handover';
import { getVariation } from './variations';

export interface MotionCallbacks {
  /** Currently shown variation (model + caption). */
  shown: () => VariationId;
  setShown: (id: VariationId) => void;
  /** Model dissolve amount, 0..1 (the caller quantises it into React state). */
  setAppear: (appear: number) => void;
  /** Swing impulse that sweeps the edge during a switch. */
  kick: () => void;
  /** First push of the intro. */
  introSwing: () => void;
}

export interface HeroMotion {
  switchTo: (id: VariationId) => void;
}

const LAYERS = ['.mg-hero__layer--a', '.mg-hero__layer--b'] as const;

function accentVars(id: VariationId): Record<string, string> {
  const v = getVariation(id);
  return { '--hero-accent': v.accent, '--hero-accent-ink': v.ink, '--hero-accent-2': v.secondary };
}

/** Applies the variation accents instantly (initial render, reduced motion). */
export function setAccentVars(el: HTMLElement, id: VariationId): void {
  for (const [k, v] of Object.entries(accentVars(id))) el.style.setProperty(k, v);
}

export function useHeroMotion(root: RefObject<HTMLElement | null>, callbacks: RefObject<MotionCallbacks>): RefObject<HeroMotion> {
  const api = useRef<HeroMotion>({ switchTo: () => undefined });

  useLayoutEffect(() => {
    const el = root.current;
    if (!el || typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const scope: Scope = createScope({ root, mediaQueries: { reduceMotion: '(prefers-reduced-motion: reduce)' } });
    const fade = { appear: 1 };
    let switchTl: Timeline | null = null;

    scope.add(() => {
      if (scope.matches.reduceMotion) return;
      // The visitor already reads the static hero (src/prerender): keep the copy in place, only give the first push.
      if (claimStaticHero()) {
        createTimeline().call(() => callbacks.current.introSwing(), 520);
        return;
      }
      const intro = createTimeline({ defaults: { ease: 'out(4)' } });
      LAYERS.forEach((layer, i) => {
        const title = el.querySelector<HTMLElement>(`${layer} [data-hero-title]`);
        if (!title) return;
        // One accessible copy: the State A split keeps anime.js's hidden full-text span; State B is aria-hidden.
        const split = splitText(title, { words: { wrap: 'clip' }, accessible: i === 0 });
        intro.add(split.words, { y: ['110%', '0%'], duration: 860, delay: stagger(55) }, 120);
        const q = (sel: string) => el.querySelectorAll<HTMLElement>(`${layer} ${sel}`);
        intro
          .add(q('[data-hero-intro="eyebrow"]'), { opacity: [0, 1], duration: 520 }, 0)
          .add(q('[data-hero-intro="rule"]'), { scaleX: [0, 1], duration: 760, ease: 'inOut(3)' }, 80)
          .add(q('[data-hero-intro="lead"]'), { opacity: [0, 1], y: [18, 0], duration: 760 }, 560)
          .add(q('[data-hero-intro="statement"]'), { opacity: [0, 1], y: [18, 0], duration: 760 }, 700)
          .add(q('.mg-hero__figure'), { opacity: [0, 1], duration: 700 }, 380)
          .add(q('.mg-hero__variation'), { opacity: [0, 1], y: [14, 0], duration: 760 }, 620);
      });
      intro.call(() => callbacks.current.introSwing(), 520);
    });

    scope.add('switchTo', (...args: unknown[]) => {
      const id = args[0] as VariationId;
      const cb = callbacks.current;
      const captions = el.querySelectorAll<HTMLElement>('[data-hero-caption]');
      switchTl?.cancel();
      switchTl = null;
      if (scope.matches.reduceMotion) {
        setAccentVars(el, id);
        utils.set(captions, { opacity: 1, y: 0 });
        fade.appear = 1;
        cb.setAppear(1);
        cb.setShown(id);
        return;
      }
      const same = id === cb.shown();
      const tl = createTimeline({ defaults: { ease: 'out(3)' } });
      switchTl = tl;
      tl.add(el, { ...accentVars(id), duration: 480, ease: 'inOut(2)' }, 0);
      if (same) {
        // Re-selected while it was fading out: bring it straight back.
        tl.add(fade, { appear: 1, duration: 120 + 260 * (1 - fade.appear), onUpdate: () => cb.setAppear(fade.appear) }, 0);
        tl.add(captions, { opacity: 1, y: 0, duration: 260 }, 0);
        return;
      }
      cb.kick();
      const outMs = Math.max(120, Math.round(300 * fade.appear));
      tl.add(fade, { appear: 0, duration: outMs, ease: 'in(2)', onUpdate: () => cb.setAppear(fade.appear) }, 0);
      tl.add(captions, { opacity: 0, y: -8, duration: Math.min(220, outMs), ease: 'in(2)' }, 0);
      tl.call(() => cb.setShown(id), outMs);
      tl.add(fade, { appear: 1, duration: 400, onUpdate: () => cb.setAppear(fade.appear) }, outMs + 40);
      tl.add(captions, { opacity: 1, y: 0, duration: 360 }, outMs + 60);
    });

    api.current = { switchTo: (id) => scope.methods.switchTo?.(id) };
    return () => {
      switchTl?.cancel();
      scope.revert();
      api.current = { switchTo: () => undefined };
    };
  }, [root, callbacks]);

  return api;
}
