import { describe, expect, it } from 'vitest';
import { MODEL_META, VARIATION_IDS } from '../models/meta';
import { metaForLabel, objectMeta } from './objectLabel';

describe('hero object framing', () => {
  it('04 Knee Alignment frames the frontal knee alignment model, not the side-on flexion specimen', () => {
    expect(objectMeta('knee-alignment')).toBe(MODEL_META['knee-alignment']);
    expect(metaForLabel('knee-alignment')).toMatch(/from the front/);
  });

  it('every variation frames its own model', () => {
    for (const id of VARIATION_IDS) {
      expect(objectMeta(id).id).toBe(id);
      expect(metaForLabel(id).length).toBeGreaterThan(10);
    }
  });
});
