import { describe, expect, it } from 'vitest';
import type { Landmark, PoseFrame } from '../types';
import { OneEuroFilter, PoseSmoother } from './filters';
import { gaussian, mulberry32 } from '../util/random';

const lm = (x: number, y: number, z = 0, visibility = 0.95): Landmark => ({ x, y, z, visibility });
const frameAt = (t: number, fill: (j: number) => Landmark): PoseFrame => {
  const landmarks = Array.from({ length: 33 }, (_, j) => fill(j));
  return { t, landmarks, world: landmarks.map((l) => ({ ...l, x: l.x - 0.5, y: l.y - 0.5 })) };
};

describe('OneEuroFilter', () => {
  it('passes the first sample through and settles after a step', () => {
    const f = new OneEuroFilter();
    expect(f.filter(0.2, 0)).toBe(0.2);
    let y = 0;
    let t = 0;
    for (let i = 1; i <= 30; i++) y = f.filter(0.2, (t += 33.3));
    expect(y).toBeCloseTo(0.2, 12);
    // step to 0.5: moves immediately, settles within 1 s at 30 fps
    const first = f.filter(0.5, (t += 33.3));
    expect(first).toBeGreaterThan(0.2);
    expect(first).toBeLessThan(0.5);
    for (let i = 0; i < 30; i++) y = f.filter(0.5, (t += 33.3));
    expect(Math.abs(y - 0.5)).toBeLessThan(1e-3);
  });

  it('handles irregular timestamps and duplicates', () => {
    const rng = mulberry32(7);
    const f = new OneEuroFilter();
    let t = 0;
    let y = f.filter(0, t);
    for (let i = 0; i < 80; i++) {
      t += 15 + rng() * 60;
      y = f.filter(1, t);
    }
    expect(Math.abs(y - 1)).toBeLessThan(1e-3);
    // a duplicate or backwards timestamp keeps the previous output
    expect(f.filter(5, t)).toBe(y);
    expect(f.filter(5, t - 10)).toBe(y);
  });

  it('reset makes the next sample pass through', () => {
    const f = new OneEuroFilter();
    f.filter(0, 0);
    f.filter(1, 33);
    f.reset();
    expect(f.filter(0.7, 1000)).toBe(0.7);
  });
});

describe('PoseSmoother', () => {
  it('reduces jitter RMS by at least 50% on noisy static input', () => {
    const rng = mulberry32(42);
    const s = new PoseSmoother();
    let rawSq = 0, smSq = 0, n = 0;
    for (let i = 0; i < 300; i++) {
      const raw = frameAt(i * 33.33, (j) => lm(0.3 + j * 0.01 + 0.004 * gaussian(rng), 0.2 + j * 0.02 + 0.004 * gaussian(rng)));
      const out = s.push(raw);
      if (i < 30) continue;
      for (let j = 0; j < 33; j++) {
        const tx = 0.3 + j * 0.01, ty = 0.2 + j * 0.02;
        rawSq += (raw.landmarks![j]!.x - tx) ** 2 + (raw.landmarks![j]!.y - ty) ** 2;
        smSq += (out.landmarks![j]!.x - tx) ** 2 + (out.landmarks![j]!.y - ty) ** 2;
        n++;
      }
    }
    const reduction = 1 - Math.sqrt(smSq / n) / Math.sqrt(rawSq / n);
    expect(reduction).toBeGreaterThanOrEqual(0.5);
  });

  it('smooths world landmarks and the visibility with an EMA', () => {
    const s = new PoseSmoother();
    s.push(frameAt(0, () => lm(0.5, 0.5, 0, 0.9)));
    const out = s.push(frameAt(33, () => lm(0.6, 0.5, 0, 0.7)));
    expect(out.landmarks![0]!.visibility).toBeCloseTo(0.8, 10);
    expect(out.world![0]!.x).toBeGreaterThan(0);
    expect(out.world![0]!.x).toBeLessThan(0.1);
  });

  it('holds a low-visibility landmark for up to holdMs, then reports it missing', () => {
    const s = new PoseSmoother();
    for (let i = 0; i < 10; i++) s.push(frameAt(i * 33, () => lm(0.5, 0.5)));
    const good = s.push(frameAt(330, () => lm(0.5, 0.5)));
    const goodKnee = good.landmarks![25]!;
    // knee drops out with a wild guess for the position
    const drop = (t: number) => frameAt(t, (j) => (j === 25 ? lm(0.9, 0.1, 0, 0.2) : lm(0.5, 0.5)));
    const h1 = s.push(drop(363));
    expect(h1.held).toEqual([25]);
    expect(h1.landmarks![25]!.x).toBe(goodKnee.x);
    expect(h1.landmarks![25]!.visibility).toBeGreaterThanOrEqual(0.5);
    const h2 = s.push(drop(330 + 150));
    expect(h2.held).toEqual([25]);
    const gone = s.push(drop(330 + 160));
    expect(gone.held).toEqual([]);
    expect(gone.landmarks![25]!.visibility).toBeLessThan(0.5);
    expect(gone.landmarks![25]!.x).toBe(0.9);
    expect(gone.world![25]!.visibility).toBeLessThan(0.5);
  });

  it('reports a landmark with non-finite coordinates as missing (visibility 0) once the hold expires', () => {
    const s = new PoseSmoother();
    for (let i = 0; i < 10; i++) s.push(frameAt(i * 33, () => lm(0.5, 0.5)));
    const bad = (t: number) => frameAt(t, (j) => (j === 27 ? lm(Number.NaN, 0.5, 0, 0.9) : lm(0.5, 0.5)));
    const held = s.push(bad(330));
    expect(held.held).toEqual([27]);
    expect(Number.isFinite(held.landmarks![27]!.x)).toBe(true);
    const gone = s.push(bad(330 + 200));
    expect(gone.held).toEqual([]);
    expect(gone.landmarks![27]!.visibility).toBe(0);
    expect(gone.world![27]!.visibility).toBe(0);
  });

  it('emits held landmarks for a short null gap, null after the hold window, and restarts after a long gap', () => {
    const s = new PoseSmoother();
    for (let i = 0; i < 10; i++) s.push(frameAt(i * 33, () => lm(0.4, 0.4)));
    const shortGap = s.push({ t: 297 + 100, landmarks: null, world: null });
    expect(shortGap.landmarks).not.toBeNull();
    expect(shortGap.held.length).toBe(33);
    const longGap = s.push({ t: 297 + 200, landmarks: null, world: null });
    expect(longGap.landmarks).toBeNull();
    expect(longGap.held).toEqual([]);
    // after > 500 ms the filters restart: the first new sample passes through unchanged
    const back = s.push(frameAt(297 + 900, () => lm(0.8, 0.7)));
    expect(back.landmarks![0]!.x).toBe(0.8);
    expect(back.landmarks![0]!.y).toBe(0.7);
  });

  it('reset clears all state', () => {
    const s = new PoseSmoother();
    s.push(frameAt(0, () => lm(0.1, 0.1)));
    s.reset();
    const out = s.push(frameAt(10, () => lm(0.9, 0.9)));
    expect(out.landmarks![3]!.x).toBe(0.9);
  });
});
