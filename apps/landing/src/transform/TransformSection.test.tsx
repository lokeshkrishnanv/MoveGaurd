import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { EXAMPLE_CAPTION, STAGE_COPY } from './content';
import TransformSection from './TransformSection';

/** Keeps the WebGL canvas unmounted in jsdom: nothing ever comes into view. */
class NeverIntersecting {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
  takeRecords(): [] {
    return [];
  }
}

/** The scroll observer measures with ResizeObserver, which jsdom lacks. */
class InertResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function matchMediaFor(reducedMotion: boolean): typeof window.matchMedia {
  return (query: string) =>
    ({
      matches: reducedMotion && query.includes('prefers-reduced-motion: reduce'),
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;
}

describe('transformation section: example values are labelled on screen', () => {
  const original = { io: globalThis.IntersectionObserver, ro: globalThis.ResizeObserver, mm: window.matchMedia };
  beforeEach(() => {
    globalThis.IntersectionObserver = NeverIntersecting as unknown as typeof IntersectionObserver;
    globalThis.ResizeObserver ??= InertResizeObserver as unknown as typeof ResizeObserver;
  });
  afterEach(() => {
    cleanup();
    globalThis.IntersectionObserver = original.io;
    globalThis.ResizeObserver = original.ro;
    window.matchMedia = original.mm;
  });

  it('pinned: one caption over the 3D view, shown from stage 3 on (hidden at the start)', () => {
    window.matchMedia = matchMediaFor(false);
    const { container } = render(<TransformSection />);
    const notes = screen.getAllByText(EXAMPLE_CAPTION);
    expect(notes).toHaveLength(1);
    expect(container.querySelector('.tf__canvas')!.contains(notes[0]!)).toBe(true);
    // Progress starts at 0 (stage 1, no example values yet).
    expect(notes[0]!.hasAttribute('data-visible')).toBe(false);
  });

  it('reduced motion: the caption sits in the stage 3 and stage 4 stills', () => {
    window.matchMedia = matchMediaFor(true);
    const { container } = render(<TransformSection />);
    const stages = [...container.querySelectorAll('.tf__static-stage')];
    expect(stages).toHaveLength(STAGE_COPY.length);
    const captioned = stages.map((el) => el.textContent?.includes(EXAMPLE_CAPTION) ?? false);
    expect(captioned).toEqual([false, false, true, true]);
    for (const note of screen.getAllByText(EXAMPLE_CAPTION)) expect(note.hasAttribute('data-visible')).toBe(true);
  });
});
