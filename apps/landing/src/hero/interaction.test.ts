import { describe, expect, it } from 'vitest';
import type { ObjectHit } from './bridge';
import { HIT_PAD, INFLUENCE_RADIUS, PointerSwing, TAP_MS, TAP_SLOP } from './interaction';
import { gravityForPeriod, STEP } from './physics/pendulum';
import { SwingController } from './physics/swing';
import { angleThrough } from './wipe/geometry';

/** A vertical object hanging from an anchor above the canvas (canvas px). */
const HIT: ObjectHit = {
  valid: true,
  anchor: { x: 400, y: -300 },
  top: { x: 400, y: 100 },
  bottom: { x: 400, y: 300 },
  radius: 40,
  lengthPx: 500,
};
const PUSH = 0.3;

function setup(hit: ObjectHit = HIT) {
  const swing = new SwingController({ params: { length: 5, gravity: gravityForPeriod(5, 2.4) } });
  return { swing, pointer: new PointerSwing(swing, () => hit, () => PUSH) };
}

function run(swing: SwingController, seconds: number): void {
  for (let i = 0; i < Math.round(seconds / STEP); i++) swing.update(STEP);
}

describe('PointerSwing hit test', () => {
  it('grabs only on the object or its visible cord, with more padding for touch', () => {
    const { pointer } = setup();
    expect(pointer.isOver({ x: 400, y: 200 }, 'mouse')).toBe(true);
    const justOutsideMouse = { x: 400 + HIT.radius + HIT_PAD.mouse + 1, y: 200 };
    expect(pointer.isOver(justOutsideMouse, 'mouse')).toBe(false);
    expect(pointer.isOver(justOutsideMouse, 'touch')).toBe(true);
    expect(pointer.isOver({ x: 400 + HIT.radius + HIT_PAD.touch + 1, y: 200 }, 'touch')).toBe(false);
    // The cord counts only where it is on screen (canvas y >= 0).
    expect(pointer.isOver({ x: 402, y: 50 }, 'mouse')).toBe(true);
    expect(pointer.isOver({ x: 402, y: -50 }, 'mouse')).toBe(false);
  });

  it('never grabs while the scene does not draw the object', () => {
    const { pointer, swing } = setup({ ...HIT, valid: false });
    expect(pointer.isOver({ x: 400, y: 200 }, 'touch')).toBe(false);
    expect(pointer.down({ x: 400, y: 200 }, 'touch', 0)).toBe(false);
    expect(swing.isDragging).toBe(false);
  });

  it('a press elsewhere does not grab', () => {
    const { pointer, swing } = setup();
    expect(pointer.down({ x: 700, y: 200 }, 'mouse', 0)).toBe(false);
    expect(pointer.dragging).toBe(false);
    expect(swing.pendulum.activeDrive).toBeNull();
  });
});

describe('PointerSwing drag and release', () => {
  it('moves the spring target with the pointer, from where the object was grabbed', () => {
    const { pointer, swing } = setup();
    expect(pointer.down({ x: 420, y: 200 }, 'mouse', 0)).toBe(true);
    // Grabbing off-centre does not jump: the target starts at the current angle.
    expect(swing.pendulum.activeDrive?.target).toBeCloseTo(0, 9);
    pointer.move({ x: 320, y: 200 }, 'mouse', 100);
    const offset = angleThrough(HIT.anchor, { x: 420, y: 200 });
    const expected = angleThrough(HIT.anchor, { x: 320, y: 200 }) - offset;
    expect(swing.pendulum.activeDrive?.target).toBeCloseTo(expected, 9);
    run(swing, 1);
    expect(swing.pendulum.state.theta).toBeCloseTo(expected, 2);
  });

  it('release keeps the momentum the spring gave the pendulum', () => {
    const { pointer, swing } = setup();
    pointer.down({ x: 400, y: 200 }, 'mouse', 0);
    for (let i = 1; i <= 20; i++) {
      pointer.move({ x: 400 - i * 12, y: 200 }, 'mouse', i * 16);
      swing.update(1 / 60);
    }
    const before = { ...swing.pendulum.state };
    expect(before.omega).toBeLessThan(-0.05);
    pointer.up({ x: 160, y: 200 }, 20 * 16);
    expect(pointer.dragging).toBe(false);
    expect(swing.pendulum.activeDrive).toBeNull();
    expect(swing.pendulum.state.omega).toBe(before.omega);
    run(swing, 0.2);
    expect(swing.pendulum.state.theta).toBeLessThan(before.theta);
  });

  it('a tap pushes the object away from the tapped side', () => {
    const right = setup();
    right.pointer.down({ x: 430, y: 200 }, 'touch', 0);
    right.pointer.up({ x: 430, y: 200 }, 120);
    expect(right.swing.pendulum.state.omega).toBeLessThan(0);

    const left = setup();
    left.pointer.down({ x: 370, y: 200 }, 'touch', 0);
    left.pointer.up({ x: 370, y: 200 }, 120);
    expect(left.swing.pendulum.state.omega).toBeGreaterThan(0);

    // On the axis: toward the text (screen-left).
    const centre = setup();
    centre.pointer.down({ x: 400, y: 200 }, 'mouse', 0);
    centre.pointer.up({ x: 400, y: 200 }, 120);
    expect(centre.swing.pendulum.state.omega).toBeLessThan(0);
  });

  it('a long press, a drag, or a release away from the press point is not a tap', () => {
    const slow = setup();
    slow.pointer.down({ x: 430, y: 200 }, 'mouse', 0);
    slow.pointer.up({ x: 430, y: 200 }, TAP_MS + 50);
    expect(slow.swing.pendulum.state.omega).toBe(0);

    const there = setup();
    there.pointer.down({ x: 430, y: 200 }, 'mouse', 0);
    there.pointer.move({ x: 430, y: 200 + TAP_SLOP + 4 }, 'mouse', 40);
    there.pointer.up({ x: 430, y: 200 }, 80);
    expect(there.swing.pendulum.state.omega).toBe(0);

    // No movement reported (the Draggable reports none until the first sideways move), but released away.
    const away = setup();
    away.pointer.down({ x: 430, y: 200 }, 'mouse', 0);
    away.pointer.up({ x: 430, y: 200 + TAP_SLOP + 4 }, 80);
    expect(away.swing.pendulum.state.omega).toBe(0);
    expect(away.swing.pendulum.activeDrive).toBeNull();
  });

  it('cancel lets go without a push', () => {
    const { pointer, swing } = setup();
    pointer.down({ x: 430, y: 200 }, 'touch', 0);
    pointer.cancel();
    expect(pointer.dragging).toBe(false);
    expect(swing.pendulum.activeDrive).toBeNull();
    expect(swing.pendulum.state.omega).toBe(0);
    pointer.up({ x: 430, y: 200 }, 50);
    expect(swing.pendulum.state.omega).toBe(0);
  });
});

describe('PointerSwing cursor influence', () => {
  it('nearby mouse movement nudges the object, gently', () => {
    const { pointer, swing } = setup();
    pointer.move({ x: 470, y: 200 }, 'mouse', 0);
    pointer.move({ x: 490, y: 200 }, 'mouse', 16);
    run(swing, 0.5);
    expect(swing.pendulum.state.theta).toBeGreaterThan(0);
    expect(swing.pendulum.state.theta).toBeLessThan(0.1);
  });

  it('ignores touch, distant pointers and slow sampling', () => {
    const touch = setup();
    touch.pointer.move({ x: 470, y: 200 }, 'touch', 0);
    touch.pointer.move({ x: 490, y: 200 }, 'touch', 16);
    run(touch.swing, 0.5);
    expect(touch.swing.pendulum.state.theta).toBe(0);

    const far = setup();
    const x = 400 + HIT.radius + INFLUENCE_RADIUS + 20;
    far.pointer.move({ x, y: 200 }, 'mouse', 0);
    far.pointer.move({ x: x + 20, y: 200 }, 'mouse', 16);
    run(far.swing, 0.5);
    expect(far.swing.pendulum.state.theta).toBe(0);

    const gap = setup();
    gap.pointer.move({ x: 470, y: 200 }, 'mouse', 0);
    gap.pointer.move({ x: 490, y: 200 }, 'mouse', 500);
    run(gap.swing, 0.5);
    expect(gap.swing.pendulum.state.theta).toBe(0);
  });
});
