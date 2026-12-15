/**
 * Wipe geometry: the pendulum line (anchor -> hang point), extended infinitely, splits a rectangle.
 * Screen coordinates in CSS px, y down. State A is on the screen-left of the line, State B on the right.
 */

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 1 keeps the screen-left part of the line, -1 the screen-right part. */
export type Side = 1 | -1;

/**
 * Signed side test, normalised so the line direction points down the screen: > 0 screen-left,
 * < 0 screen-right, 0 on the line. Works for anchors outside the rectangle (e.g. above the viewport).
 */
export function sideOf(p: Vec2, q: Vec2, r: Vec2): number {
  let dx = q.x - p.x;
  let dy = q.y - p.y;
  if (dy < 0 || (dy === 0 && dx < 0)) {
    dx = -dx;
    dy = -dy;
  }
  return dx * (r.y - p.y) - dy * (r.x - p.x);
}

/**
 * Part of `rect` lying on one side of the infinite line through p (anchor) and q (hang point).
 * Returns the polygon in the same coordinates (clockwise from the top-left corner), or [] if empty.
 */
export function halfPlanePolygon(rect: Rect, p: Vec2, q: Vec2, side: Side): Vec2[] {
  if (p.x === q.x && p.y === q.y) return side === 1 ? rectCorners(rect) : [];
  const corners = rectCorners(rect);
  const out: Vec2[] = [];
  for (let i = 0; i < 4; i++) {
    const a = corners[i]!;
    const b = corners[(i + 1) % 4]!;
    const fa = side * sideOf(p, q, a);
    const fb = side * sideOf(p, q, b);
    if (fa >= 0) out.push(a);
    if (fa >= 0 !== fb >= 0) {
      const t = fa / (fa - fb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out.length >= 3 ? out : [];
}

export function rectCorners(r: Rect): Vec2[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ];
}

/** Shoelace area of a polygon (absolute value). */
export function polygonArea(poly: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

/** Empty clip (hides the layer entirely). */
export const CLIP_NONE = 'polygon(0px 0px, 0px 0px, 0px 0px)';

/** CSS clip-path for a polygon in px (rounded to 0.1 px so identical frames give identical strings). */
export function toClipPath(poly: readonly Vec2[]): string {
  if (poly.length < 3) return CLIP_NONE;
  return `polygon(${poly.map((v) => `${v.x.toFixed(1)}px ${v.y.toFixed(1)}px`).join(', ')})`;
}

/** x of the line through p and q at height y (Infinity for a horizontal line). */
export function lineXAtY(p: Vec2, q: Vec2, y: number): number {
  const dy = q.y - p.y;
  if (dy === 0) return Infinity;
  return p.x + ((y - p.y) * (q.x - p.x)) / dy;
}

/**
 * Swing angle (rad, from straight down, negative = toward screen-left) at which the line through the
 * anchor passes exactly through `corner` (screen px). Used to find how far the object must swing to
 * put a region entirely on the B side.
 */
export function angleThrough(anchor: Vec2, corner: Vec2): number {
  return Math.atan2(corner.x - anchor.x, corner.y - anchor.y);
}

/** Point at distance `length` from the anchor along swing angle `theta` (screen px, y down). */
export function pointOnLine(anchor: Vec2, theta: number, length: number): Vec2 {
  return { x: anchor.x + Math.sin(theta) * length, y: anchor.y + Math.cos(theta) * length };
}

/** Distance from point r to segment a-b (screen px). */
export function distanceToSegment(r: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  const t = len2 > 0 ? Math.min(1, Math.max(0, ((r.x - a.x) * abx + (r.y - a.y) * aby) / len2)) : 0;
  const dx = a.x + abx * t - r.x;
  const dy = a.y + aby * t - r.y;
  return Math.sqrt(dx * dx + dy * dy);
}
