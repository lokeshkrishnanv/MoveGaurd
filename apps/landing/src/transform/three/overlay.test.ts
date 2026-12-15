import { describe, expect, it } from 'vitest';
import { LINK_COUNT, kneeValueText } from './overlay';
import { LINK_COUNT_STATIC } from '../linkCount';
import { exampleSkeleton } from '../scene/skeleton';

describe('label overlay', () => {
  it('renders one SVG slot per stage-4 link', () => {
    expect(LINK_COUNT_STATIC).toBe(LINK_COUNT);
  });

  it('formats the illustrative knee readouts from the example pose', () => {
    const k = exampleSkeleton().kneeFlexion;
    expect(kneeValueText('left')).toBe(`${k.left}°`);
    expect(kneeValueText('right')).toBe(`${k.right}°`);
    expect(Number.isFinite(k.left) && Number.isFinite(k.right)).toBe(true);
  });
});
