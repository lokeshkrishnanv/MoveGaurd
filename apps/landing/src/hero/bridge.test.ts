import { describe, expect, it } from 'vitest';
import { ANALYSIS_SLIDE_S, clearShift, createBridge, restWipe, stepAnalysis } from './bridge';
import { computeLayout } from './layout';
import { CLIP_NONE } from './wipe/geometry';

const layout = computeLayout({
  mode: 'wide',
  hero: { width: 1440, height: 900 },
  window: { x: 0, y: 0, width: 1440, height: 900 },
  stage: { x: 732, y: 120, width: 421, height: 450 },
  sweep: { x: 64, y: 230, width: 644, height: 620 },
  statement: { x: 64, y: 720, width: 560, height: 130 },
});

/** Polygon points of a `polygon(...)` clip-path. */
const points = (clip: string) =>
  clip
    .slice('polygon('.length, -1)
    .split(', ')
    .map((p) => p.split(' ').map((v) => parseFloat(v)) as [number, number]);

describe('wipe without the 3D scene', () => {
  it('at rest splits the window on the vertical line through the anchor', () => {
    const clip = restWipe(layout, 0, 0);
    const xs = points(clip).map(([x]) => x);
    expect(Math.min(...xs)).toBeCloseTo(layout.anchor.x, 0);
    expect(Math.max(...xs)).toBe(1440);
  });

  it('follows the swing angle like the scene does', () => {
    const left = points(restWipe(layout, -0.2, 0)).map(([x]) => x);
    expect(Math.min(...left)).toBeLessThan(layout.anchor.x);
  });

  it('with the analysis view fully on, State B covers the whole window', () => {
    const clip = restWipe(layout, 0, 1);
    expect(clip).not.toBe(CLIP_NONE);
    const xs = points(clip).map(([x]) => x);
    const ys = points(clip).map(([, y]) => y);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(1440);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(900);
    expect(points(clip)).toHaveLength(4);
  });

  it('the bridge starts not live, so the DOM owns the wipe until the scene draws', () => {
    expect(createBridge(false).live).toBe(false);
  });
});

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
