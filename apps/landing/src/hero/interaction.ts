/**
 * Pointer input for the hanging object, in canvas px: grab (hit test against the projected object), drag
 * via the swing controller's spring, release with momentum, tap = push, and a gentle bounded influence of
 * nearby mouse movement. Pure TypeScript: the anime.js Draggable (drag.ts) feeds it grabs, drags and
 * releases, and the hero's pointermove feeds the cursor influence.
 */
import type { ObjectHit } from './bridge';
import type { SwingController } from './physics/swing';
import { angleThrough, distanceToSegment, type Vec2 } from './wipe/geometry';

/** Pointer movement (px) and duration (ms) under which a press counts as a tap. */
export const TAP_SLOP = 7;
export const TAP_MS = 350;
/** Hit padding around the object (px). */
export const HIT_PAD = { mouse: 10, touch: 24 } as const;
/** Cursor influence radius (px) and gain. */
export const INFLUENCE_RADIUS = 150;
export const INFLUENCE_GAIN = 2.4;

interface Press {
  start: Vec2;
  time: number;
  offset: number;
  moved: boolean;
}

export class PointerSwing {
  private press: Press | null = null;
  private last: { p: Vec2; time: number } | null = null;

  constructor(
    private readonly swing: SwingController,
    private readonly hit: () => ObjectHit,
    private readonly pushAmplitude: () => number,
  ) {}

  get dragging(): boolean {
    return this.press !== null;
  }

  /** True if the point is on (or close to) the object or its cord. */
  isOver(p: Vec2, pointerType: string): boolean {
    const h = this.hit();
    if (!h.valid) return false;
    const pad = pointerType === 'mouse' ? HIT_PAD.mouse : HIT_PAD.touch;
    if (distanceToSegment(p, h.top, h.bottom) <= h.radius + pad) return true;
    // The cord is grabbable too (thin, so a fixed tolerance), but only on screen.
    return p.y >= 0 && distanceToSegment(p, h.anchor, h.top) <= pad;
  }

  /** Pointer pressed. Returns true if the object was grabbed (the caller should capture the pointer). */
  down(p: Vec2, pointerType: string, time: number): boolean {
    if (!this.isOver(p, pointerType)) return false;
    const h = this.hit();
    const pointerAngle = angleThrough(h.anchor, p);
    const theta = this.swing.pendulum.state.theta;
    this.press = { start: p, time, offset: pointerAngle - theta, moved: false };
    this.swing.grab(theta);
    this.last = { p, time };
    return true;
  }

  move(p: Vec2, pointerType: string, time: number): void {
    const prev = this.last;
    this.last = { p, time };
    const press = this.press;
    if (press) {
      if (!press.moved && Math.hypot(p.x - press.start.x, p.y - press.start.y) > TAP_SLOP) press.moved = true;
      const h = this.hit();
      this.swing.drag(angleThrough(h.anchor, p) - press.offset);
      return;
    }
    // Cursor influence: only a mouse, only nearby, bounded and decaying (see Pendulum.pushCursor).
    if (pointerType !== 'mouse' || !prev) return;
    const dt = (time - prev.time) / 1000;
    if (dt <= 0 || dt > 0.1) return;
    const h = this.hit();
    if (!h.valid) return;
    const d = distanceToSegment(p, h.top, h.bottom) - h.radius;
    if (d > INFLUENCE_RADIUS) return;
    const falloff = Math.pow(1 - Math.max(0, d) / INFLUENCE_RADIUS, 2);
    const vx = (p.x - prev.p.x) / dt;
    const accel = (INFLUENCE_GAIN * vx * falloff) / Math.max(120, h.lengthPx);
    if (Math.abs(accel) > 0.02) this.swing.pendulum.pushCursor(accel);
  }

  /** Pointer released: a tap pushes the object away from the tapped side, a drag lets go with momentum. */
  up(p: Vec2, time: number): void {
    const press = this.press;
    if (!press) return;
    this.press = null;
    this.swing.release();
    // A release away from the press point is never a tap, even when no movement was reported on the way
    // (the Draggable reports none until the pointer first moves sideways).
    const moved = press.moved || Math.hypot(p.x - press.start.x, p.y - press.start.y) > TAP_SLOP;
    const tap = !moved && time - press.time <= TAP_MS;
    if (!tap) return;
    const h = this.hit();
    // Side of the object's axis that was tapped (screen px): tapping its right side pushes it left.
    const axisDx = h.bottom.x - h.top.x;
    const axisDy = h.bottom.y - h.top.y;
    const cross = axisDx * (p.y - h.top.y) - axisDy * (p.x - h.top.x);
    const direction: -1 | 1 = Math.abs(cross) < 6 * Math.hypot(axisDx, axisDy) ? -1 : cross < 0 ? -1 : 1;
    this.swing.push(direction, this.pushAmplitude());
  }

  /** The browser took over (scroll) or capture was lost: release, keeping the momentum. */
  cancel(): void {
    if (!this.press) return;
    this.press = null;
    this.swing.release();
  }
}
