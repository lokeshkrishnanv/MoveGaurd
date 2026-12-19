import { describe, expect, it } from 'vitest';
import { figureLabel } from './copy';
import { getVariation, HERO_VARIATIONS } from './variations';

describe('hero figure label', () => {
  it('names 08 as the passport model, not an anatomical one', () => {
    expect(figureLabel(getVariation('passport'))).toEqual({
      index: 'Fig. 08',
      kind: 'Passport model',
      note: 'Illustration, not a live analysis',
    });
  });

  it('calls only the anatomical objects anatomical, and always marks the illustration', () => {
    for (const v of HERO_VARIATIONS) {
      const fig = figureLabel(v);
      expect(fig.index).toBe(`Fig. ${v.index}`);
      expect(fig.kind.length, v.id).toBeGreaterThan(3);
      expect(fig.note).toBe('Illustration, not a live analysis');
    }
    expect(figureLabel(getVariation('knee-alignment')).kind).toBe('Knee joint, front view');
    expect(figureLabel(getVariation('running')).kind).toBe('Skeletal mannequin');
  });
});
