import { describe, expect, it } from 'vitest';
import {
  CLIP_NONE,
  angleThrough,
  distanceToSegment,
  halfPlanePolygon,
  lineXAtY,
  pointOnLine,
  polygonArea,
  sideOf,
  toClipPath,
  type Rect,
  type Vec2,
} from './geometry';

const deg = (d: number) => (d * Math.PI) / 180;
const desktop: Rect = { x: 0, y: 0, width: 1440, height: 900 };

/** Anchor above the viewport, hang point at angle theta and distance L. */
function line(anchor: Vec2, theta: number, L: number): [Vec2, Vec2] {
  return [anchor, pointOnLine(anchor, theta, L)];
}

describe('wipe geometry', () => {
  it('splits at a vertical line: State B is the band right of it', () => {
    const [p, q] = line({ x: 950, y: -1200 }, 0, 1400);
    const b = halfPlanePolygon(desktop, p, q, -1);
    const a = halfPlanePolygon(desktop, p, q, 1);
    expect(polygonArea(b)).toBeCloseTo((1440 - 950) * 900, 6);
    expect(polygonArea(a)).toBeCloseTo(950 * 900, 6);
  });

  it('complementary halves always add up to the full rectangle', () => {
    const anchor = { x: 942, y: -1280 };
    for (let d = -55; d <= 55; d += 2.5) {
      const [p, q] = line(anchor, deg(d), 1390);
      const total = polygonArea(halfPlanePolygon(desktop, p, q, 1)) + polygonArea(halfPlanePolygon(desktop, p, q, -1));
      expect(total).toBeCloseTo(1440 * 900, 3);
    }
  });

  it('swinging toward the text (negative angle) grows State B', () => {
    const anchor = { x: 942, y: -1280 };
    let last = 0;
    for (let d = 10; d >= -40; d -= 5) {
      const [p, q] = line(anchor, deg(d), 1390);
      const area = polygonArea(halfPlanePolygon(desktop, p, q, -1));
      expect(area).toBeGreaterThanOrEqual(last);
      last = area;
    }
  });

  it('crosses the top edge where trigonometry says (anchor off-screen)', () => {
    const anchor = { x: 639, y: -802 };
    const [p, q] = line(anchor, deg(23), 1280);
    expect(lineXAtY(p, q, 0)).toBeCloseTo(639 + 802 * Math.tan(deg(23)), 6);
    const b = halfPlanePolygon(desktop, p, q, -1);
    const topCut = b.find((v) => v.y === 0 && v.x > 0 && v.x < 1440);
    expect(topCut?.x).toBeCloseTo(979.4, 0);
  });

  it('returns the full rectangle or nothing when the line misses it', () => {
    // Line entirely left of the viewport: everything is State B.
    const [p, q] = line({ x: -200, y: -500 }, deg(-10), 600);
    expect(polygonArea(halfPlanePolygon(desktop, p, q, -1))).toBeCloseTo(1440 * 900, 6);
    expect(halfPlanePolygon(desktop, p, q, 1)).toEqual([]);
    expect(toClipPath([])).toBe(CLIP_NONE);
    // Line entirely right of it: everything is State A.
    const [p2, q2] = line({ x: 1700, y: -300 }, deg(5), 400);
    expect(halfPlanePolygon(desktop, p2, q2, -1)).toEqual([]);
  });

  it('handles near-vertical and steep lines', () => {
    const [p, q] = line({ x: 720, y: -10 }, 1e-9, 500);
    expect(polygonArea(halfPlanePolygon(desktop, p, q, -1))).toBeCloseTo(720 * 900, 0);
    const [p2, q2] = line({ x: 1300, y: 0 }, deg(-80), 800);
    const b = halfPlanePolygon(desktop, p2, q2, -1);
    // A steep line leaves through the left edge: B (right of / below the line) is most of the screen.
    expect(polygonArea(b)).toBeGreaterThan(1440 * 900 * 0.5);
    expect(polygonArea(b) + polygonArea(halfPlanePolygon(desktop, p2, q2, 1))).toBeCloseTo(1440 * 900, 3);
  });

  it('works for a narrow phone window with an offset origin', () => {
    const win: Rect = { x: 0, y: 620, width: 390, height: 540 };
    const anchor = { x: 281, y: 632 };
    const [p, q] = line(anchor, 0, 60);
    const b = halfPlanePolygon(win, p, q, -1);
    expect(polygonArea(b)).toBeCloseTo((390 - 281) * 540, 6);
    for (const v of b) {
      expect(v.y).toBeGreaterThanOrEqual(620);
      expect(v.y).toBeLessThanOrEqual(1160);
    }
    const [p2, q2] = line(anchor, deg(-45), 60);
    const b2 = halfPlanePolygon(win, p2, q2, -1);
    expect(polygonArea(b2)).toBeGreaterThan((390 - 281) * 540);
  });

  it('is independent of the direction the two points are given in', () => {
    const p = { x: 900, y: -900 };
    const q = { x: 700, y: 400 };
    const r = { x: 100, y: 450 };
    expect(Math.sign(sideOf(p, q, r))).toBe(Math.sign(sideOf(q, p, r)));
    expect(sideOf(p, q, r)).toBeGreaterThan(0); // screen-left of the line
  });

  it('finds the swing angle through a corner and measures distances', () => {
    const anchor = { x: 942, y: -1280 };
    const corner = { x: 64, y: 720 };
    const theta = angleThrough(anchor, corner);
    expect(theta).toBeLessThan(0);
    const q = pointOnLine(anchor, theta, 1390);
    expect(lineXAtY(anchor, q, 720)).toBeCloseTo(64, 6);
    expect(distanceToSegment({ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(5, 9);
    expect(distanceToSegment({ x: 0, y: 20 }, { x: 0, y: 0 }, { x: 0, y: 10 })).toBeCloseTo(10, 9);
  });

  it('formats a stable clip-path string', () => {
    const s = toClipPath([
      { x: 0, y: 0 },
      { x: 10.04, y: 0 },
      { x: 10, y: 5.55 },
    ]);
    expect(s).toBe('polygon(0.0px 0.0px, 10.0px 0.0px, 10.0px 5.5px)');
  });
});
