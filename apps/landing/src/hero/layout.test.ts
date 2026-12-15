import { describe, expect, it } from 'vitest';
import { computeLayout, modelScale, physicsFor, swingAmplitudes, type LayoutMeasure } from './layout';
import { smallAnglePeriod } from './physics/pendulum';
import { halfPlanePolygon, pointOnLine, polygonArea, sideOf } from './wipe/geometry';

const wide: LayoutMeasure = {
  mode: 'wide',
  hero: { width: 1440, height: 900 },
  window: { x: 0, y: 0, width: 1440, height: 900 },
  stage: { x: 732, y: 120, width: 421, height: 450 },
  sweep: { x: 64, y: 230, width: 644, height: 620 },
  statement: { x: 64, y: 720, width: 560, height: 130 },
};

const stacked: LayoutMeasure = {
  mode: 'stacked',
  hero: { width: 390, height: 1500 },
  window: { x: 0, y: 640, width: 390, height: 560 },
  stage: { x: 172, y: 720, width: 218, height: 290 },
  sweep: { x: 16, y: 1030, width: 240, height: 150 },
  statement: { x: 16, y: 1030, width: 240, height: 150 },
};

describe('hero layout', () => {
  it('wide: anchor above the viewport at the stage centre, line right of the copy at rest', () => {
    const l = computeLayout(wide);
    expect(l.anchor.x).toBeCloseTo(732 + 421 / 2, 6);
    expect(l.anchor.y).toBeLessThan(0);
    expect(l.anchor.x / 1440).toBeGreaterThan(0.6);
    expect(l.anchor.x / 1440).toBeLessThan(0.7);
    // At rest the whole copy column is on the A side.
    const hang = pointOnLine(l.anchor, 0, l.cordLength);
    for (const c of [
      { x: 64, y: 230 },
      { x: 708, y: 850 },
    ]) {
      expect(sideOf(l.anchor, hang, c)).toBeGreaterThan(0);
    }
  });

  it('wide: holding the analysis view puts the whole statement on the B side', () => {
    const l = computeLayout(wide);
    expect(l.holdAngle).toBeLessThan(0);
    const hang = pointOnLine(l.anchor, l.holdAngle, l.cordLength);
    const s = wide.statement;
    for (const c of [
      { x: s.x, y: s.y },
      { x: s.x, y: s.y + s.height },
      { x: s.x + s.width, y: s.y },
    ]) {
      expect(sideOf(l.anchor, hang, c)).toBeLessThan(0);
    }
  });

  it('wide: a swing of sweepAngle clears the whole copy column', () => {
    const l = computeLayout(wide);
    const hang = pointOnLine(l.anchor, l.sweepAngle, l.cordLength);
    const b = halfPlanePolygon({ x: 64, y: 230, width: 644, height: 620 }, l.anchor, hang, -1);
    expect(polygonArea(b)).toBeCloseTo(644 * 620, 0);
    expect(Math.abs(l.sweepAngle)).toBeLessThan((50 * Math.PI) / 180);
  });

  it('stacked: anchor inside the window, statement on the A side at rest and B side when held', () => {
    const l = computeLayout(stacked);
    expect(l.window).toEqual(stacked.window);
    expect(l.anchor.y).toBeGreaterThan(0);
    const toCanvas = (x: number, y: number) => ({ x, y: y - stacked.window.y });
    const rest = pointOnLine(l.anchor, 0, l.cordLength);
    const corner = toCanvas(stacked.statement.x + stacked.statement.width, stacked.statement.y + stacked.statement.height);
    expect(sideOf(l.anchor, rest, corner)).toBeGreaterThan(0);
    const held = pointOnLine(l.anchor, l.holdAngle, l.cordLength);
    expect(sideOf(l.anchor, held, toCanvas(stacked.statement.x, stacked.statement.y))).toBeLessThan(0);
  });

  it('analysis view: the whole copy column is on the B side and the object stays in view horizontally', () => {
    for (const m of [wide, stacked]) {
      const l = computeLayout(m);
      expect(l.analysisAngle).toBeLessThanOrEqual(l.holdAngle);
      expect(l.analysisAngle).toBeLessThanOrEqual(l.sweepAngle + 1e-9);
      const held = pointOnLine(l.anchor, l.analysisAngle, l.cordLength);
      const toCanvas = (x: number, y: number) => ({ x: x - m.window.x, y: y - m.window.y });
      for (const r of [m.sweep, m.statement]) {
        expect(sideOf(l.anchor, held, toCanvas(r.x, r.y))).toBeLessThan(0);
        expect(sideOf(l.anchor, held, toCanvas(r.x, r.y + r.height))).toBeLessThan(0);
      }
      expect(held.x).toBeGreaterThan(0);
      expect(held.x).toBeLessThan(m.window.width);
    }
  });

  it('fits the model in its zone and derives a calm period', () => {
    const l = computeLayout(wide);
    const frame = { height: 2.15, width: 1.4, inertia: 1 };
    const s = modelScale(l, frame);
    expect(frame.height * s * l.ppu).toBeLessThanOrEqual(450 + 1e-6);
    expect(frame.width * s * l.ppu).toBeLessThanOrEqual(421);
    const phys = physicsFor(l, frame, s);
    expect(smallAnglePeriod(phys)).toBeCloseTo(2.4, 6);
    const st = computeLayout(stacked);
    expect(st.period).toBeGreaterThanOrEqual(1.75);
    expect(st.period).toBeLessThanOrEqual(2.4);
    const amp = swingAmplitudes(l);
    expect(amp.push).toBeLessThan(Math.abs(l.holdAngle));
    expect(amp.intro).toBeLessThan(amp.push);
  });
});
