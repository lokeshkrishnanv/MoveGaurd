import { describe, expect, it } from 'vitest';
import { isVariationReady, preloadVariation } from './VariationModel';

describe('variation readiness (the hero hangs its cord only with a drawable object)', () => {
  it('figures and the passport are ready at once: they are built on first use', () => {
    expect(isVariationReady('running', 'low')).toBe(true);
    expect(isVariationReady('coaching', 'low')).toBe(true);
    expect(isVariationReady('passport', 'low')).toBe(true);
  });

  it('a meshed model is ready only once every mesh it draws at that quality is cached', async () => {
    expect(isVariationReady('knee-alignment', 'low')).toBe(false);
    await preloadVariation('knee-alignment', 'low');
    expect(isVariationReady('knee-alignment', 'low')).toBe(true);
    expect(isVariationReady('knee-alignment', 'high')).toBe(false);
  }, 60_000);
});
