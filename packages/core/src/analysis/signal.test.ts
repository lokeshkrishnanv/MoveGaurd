import { describe, expect, it } from 'vitest';
import { SG_COEFFS } from './constants';
import { gradient, percentile, savgolRuns, slidingExtreme, windowMax } from './signal';
import { gridLength } from './preprocess';
import { detectStrikes } from './segment';

describe('running strikes (§6, spec note step 4)', () => {
  it('moves each ankle-Y peak back to the first sample of its contact plateau', () => {
    // LL = 100 px: swing (low Y), descent, a 4-sample plateau whose argmax is its last sample, then lift-off.
    const stride = [0, 0, 0, 2, 6, 12, 18, 24, 29, 29.5, 29.8, 30, 22, 12, 4, 0, 0, 0, 0, 0];
    const y = Float64Array.from([...stride, ...stride, ...stride]);
    // Plateau ≥ 30 − 2 starts at index 8 (29); the raw argmax is index 11.
    expect(detectStrikes(y, 100)).toEqual([8, 28, 48]);
    // A NaN inside the plateau stops the walk back.
    const gap = Float64Array.from(y);
    gap[29] = Number.NaN;
    expect(detectStrikes(gap, 100)).toEqual([8, 30, 48]);
  });
});

describe('Savitzky–Golay 7/2 (SciPy savgol_filter(x, 7, 2, mode="nearest"))', () => {
  it('uses the closed-form window-7 quadratic coefficients', () => {
    expect(SG_COEFFS.map((c) => c * 21)).toEqual([-2, 3, 6, 7, 6, 3, -2].map((c) => expect.closeTo(c, 12)));
    expect(SG_COEFFS.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 12);
  });

  it('matches a hand-computed input/expected pair including nearest-mode edges', () => {
    // Edge samples: pad by repeating the edge value 3 times, then correlate with [-2,3,6,7,6,3,-2]/21.
    // e.g. out[1] = (-2·0 + 3·0 + 6·0 + 7·1 + 6·4 + 3·9 - 2·16)/21 = 26/21. Quadratics are exact inside.
    const x = [0, 1, 4, 9, 16, 25, 36, 49];
    const expected = [0, 26 / 21, 86 / 21, 9, 16, 555 / 21, 775 / 21, 45];
    const out = savgolRuns(x);
    expected.forEach((e, i) => expect(out[i]).toBeCloseTo(e, 10));
  });

  it('smooths each finite run independently and leaves runs shorter than 7 unsmoothed', () => {
    const run = [0, 1, 4, 9, 16, 25, 36, 49];
    const short = [5, 9, 2];
    const out = savgolRuns([...run, Number.NaN, ...short]);
    expect(out[8]).toBeNaN();
    expect(Array.from(out.slice(9))).toEqual(short);
    expect(out[1]).toBeCloseTo(26 / 21, 10);
  });
});

describe('numpy.gradient semantics (edge_order=1)', () => {
  it('uses central differences inside, one-sided at the ends, and propagates NaN', () => {
    const g = gradient([1, 2, 4, 7, Number.NaN, 16], 0.5);
    expect(Array.from(g.slice(0, 3))).toEqual([2, 3, 5]);
    expect(g[3]).toBeNaN();
    expect(g[4]).toBe(9);
    expect(g[5]).toBeNaN();
  });

  it('returns NaN for fewer than two samples', () => {
    expect(gradient([3], 1)[0]).toBeNaN();
  });
});

describe('helpers', () => {
  it('percentile uses NumPy linear interpolation over finite values', () => {
    expect(percentile([1, 2, 3, 4], 10)).toBeCloseTo(1.3, 12);
    expect(percentile([5, Number.NaN, 1, 3], 90)).toBeCloseTo(4.6, 12);
    expect(percentile([Number.NaN], 50)).toBeNaN();
  });

  it('sliding extremes clamp the window at the edges (nearest mode) and ignore NaN', () => {
    expect(Array.from(slidingExtreme([1, 5, Number.NaN, 2, 0], 1, 'max'))).toEqual([5, 5, 5, 2, 2]);
    expect(Array.from(slidingExtreme([1, 5, Number.NaN, 2, 0], 1, 'min'))).toEqual([1, 1, 2, 0, 0]);
  });

  it('windowMax enforces the 70 % coverage rule', () => {
    expect(windowMax([1, Number.NaN, Number.NaN, 4], 0, 3)).toBeNull();
    expect(windowMax([1, 7, Number.NaN, 4], 0, 3)).toEqual({ value: 7, index: 1 });
  });

  it('grid covers [t_first, t_last] at 30 Hz', () => {
    expect(gridLength(0, 1000)).toBe(31);
    expect(gridLength(10, 10)).toBe(1);
    expect(gridLength(0, 33.3)).toBe(1);
  });
});
