import { describe, expect, it } from 'vitest';
import { ANALYSIS_SLIDE_S, clearShift, createBridge, stepAnalysis } from './bridge';

describe('analysis view slide', () => {
  it('slides the edge in over ANALYSIS_SLIDE_S and back out', () => {
    const b = createBridge(false);
    b.analysis = true;
    let amount = 0;
    for (let t = 0; t < ANALYSIS_SLIDE_S + 0.05; t += 1 / 60) amount = stepAnalysis(b, 1 / 60, false);
    expect(amount).toBe(1);
    b.analysis = false;
    for (let t = 0; t < ANALYSIS_SLIDE_S + 0.05; t += 1 / 60) amount = stepAnalysis(b, 1 / 60, false);
    expect(amount).toBe(0);
  });

  it('is instant under reduced motion', () => {
    const b = createBridge(true);
    b.analysis = true;
    expect(stepAnalysis(b, 0.001, true)).toBe(1);
  });

  it('shifts a slanted cord far enough left to clear the whole window', () => {
    const p = { x: 900, y: -700 };
    const q = { x: 700, y: 180 };
    const s = clearShift(p, q, 900);
    const xAt = (y: number) => p.x - s + ((q.x - p.x) * (y - p.y)) / (q.y - p.y);
    expect(xAt(0)).toBeLessThan(0);
    expect(xAt(900)).toBeLessThan(0);
  });
});
