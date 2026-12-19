/**
 * The anime.js Draggable adapter, driven with the real anime.js Draggable and the event sequences browsers
 * send (pointer events first, then mouse or touch events).
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ObjectHit } from './bridge';
import { createObjectDrag } from './drag';
import { HIT_PAD, PointerSwing } from './interaction';
import { gravityForPeriod, STEP } from './physics/pendulum';
import { SwingController } from './physics/swing';
import { angleThrough } from './wipe/geometry';

/** A vertical object hanging from an anchor above the canvas; canvas px = client px in these tests. */
const HIT: ObjectHit = {
  valid: true,
  anchor: { x: 400, y: -300 },
  top: { x: 400, y: 100 },
  bottom: { x: 400, y: 300 },
  radius: 40,
  lengthPx: 500,
};
const PUSH = 0.3;

// jsdom calls requestAnimationFrame callbacks with timestamps from another clock than performance.now(),
// which stalls anime.js's engine. Give it frames on the same clock, before anime.js loads.
vi.hoisted(() => {
  globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => setTimeout(() => callback(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
});

beforeAll(() => {
  // jsdom has no ResizeObserver; the Draggable observes its container with one.
  if (typeof ResizeObserver === 'undefined') {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
  }
});
afterAll(() => vi.unstubAllGlobals());

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

function setup() {
  const trigger = document.createElement('div');
  const text = document.createElement('p');
  const link = document.createElement('a');
  link.href = '#how-it-works';
  trigger.append(text, link);
  document.body.append(trigger);
  const swing = new SwingController({ params: { length: 5, gravity: gravityForPeriod(5, 2.4) } });
  const pointer = new PointerSwing(swing, () => HIT, () => PUSH);
  const holds: boolean[] = [];
  const drag = createObjectDrag({ trigger, pointer, toCanvas: (x, y) => ({ x, y }), onHold: (held) => holds.push(held) });
  cleanups.push(() => {
    drag.dispose();
    trigger.remove();
  });
  return { trigger, text, link, swing, pointer, drag, holds };
}

function pointerEvent(target: EventTarget, type: string, pointerType: string, x: number, y: number): void {
  target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType, clientX: x, clientY: y }));
}
function mouse(target: EventTarget, type: string, x: number, y: number, button = 0): MouseEvent {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button });
  target.dispatchEvent(e);
  return e;
}
/** jsdom has no Touch constructor; anime.js and the adapter read only changedTouches[0].clientX/Y. */
function touch(target: EventTarget, type: string, x: number, y: number): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(e, 'changedTouches', { value: [{ clientX: x, clientY: y }] });
  target.dispatchEvent(e);
  return e;
}
/** A mouse press as browsers send it: pointerdown, then the compatibility mousedown. */
function mousePress(target: Element, x: number, y: number, button = 0): void {
  pointerEvent(target, 'pointerdown', 'mouse', x, y);
  mouse(target, 'mousedown', x, y, button);
}
function touchPress(target: Element, x: number, y: number): void {
  pointerEvent(target, 'pointerdown', 'touch', x, y);
  touch(target, 'touchstart', x, y);
}
const frames = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('object drag (anime.js Draggable as the input)', () => {
  it('grabs only from a press on the object; other presses reach the page untouched', () => {
    const { text, link, drag, pointer } = setup();
    const seen: string[] = [];
    const note = (e: Event) => seen.push(e.type);
    document.addEventListener('mousedown', note);
    document.addEventListener('touchstart', note);
    cleanups.push(() => {
      document.removeEventListener('mousedown', note);
      document.removeEventListener('touchstart', note);
    });

    mousePress(text, 700, 200); // beside the object
    mousePress(link, 400, 200); // a link over the object
    mousePress(text, 400, 200, 2); // secondary button
    touchPress(link, 400, 200);
    mousePress(text, 400 + HIT.radius + HIT_PAD.mouse + 6, 200); // within the touch padding, outside the mouse padding
    expect(drag.draggable.grabbed).toBe(false);
    expect(pointer.dragging).toBe(false);
    expect(seen).toEqual(['mousedown', 'mousedown', 'mousedown', 'touchstart', 'mousedown']);

    // anime.js handles the grab itself (and stops its propagation).
    touchPress(text, 400 + HIT.radius + HIT_PAD.mouse + 6, 200);
    expect(drag.holding).toBe(true);
    expect(drag.draggable.grabbed).toBe(true);
    expect(seen).toHaveLength(5);
  });

  it("feeds the Draggable's pointer into the swing's spring-damper and moves no element", () => {
    const { text, trigger, swing, holds } = setup();
    mousePress(text, 420, 200);
    expect(swing.isDragging).toBe(true);
    for (let i = 1; i <= 10; i++) mouse(document, 'mousemove', 420 - i * 10, 200 + i);
    const expected = angleThrough(HIT.anchor, { x: 320, y: 210 }) - angleThrough(HIT.anchor, { x: 420, y: 200 });
    expect(swing.pendulum.activeDrive?.target).toBeCloseTo(expected, 9);
    expect(trigger.style.transform).toBe('');
    // Vertical page scroll stays with the browser (y: false).
    expect(trigger.style.touchAction).toBe('pan-y');
    expect(holds).toEqual([true]);
    mouse(document, 'mouseup', 320, 210);
    expect(holds).toEqual([true, false]);
    expect(swing.isDragging).toBe(false);
  });

  it('physics, not the Draggable, owns the release motion', async () => {
    const { text, trigger, swing, drag } = setup();
    mousePress(text, 400, 200);
    // A quick sideways drag: the spring pulls the pendulum after the pointer and gives it angular velocity.
    for (let i = 1; i <= 12; i++) {
      mouse(document, 'mousemove', 400 - i * 15, 200);
      swing.update(1 / 60);
    }
    await frames(80);
    // anime.js follows the pointer on its proxy, a plain object that nothing renders.
    expect(drag.draggable.x).toBeLessThan(-100);
    const atRelease = { ...swing.pendulum.state };
    expect(atRelease.omega).toBeLessThan(-0.1);

    mouse(document, 'mouseup', 220, 200);
    // The simulation lets go and keeps the momentum the spring gave it...
    expect(swing.isDragging).toBe(false);
    expect(swing.pendulum.activeDrive).toBeNull();
    expect(swing.pendulum.state).toEqual(atRelease);
    // ...while the Draggable's own release is cancelled: its proxy is back at 0 and stays there.
    expect(drag.draggable.x).toBe(0);
    await frames(150);
    expect(drag.draggable.x).toBe(0);
    expect(drag.draggable.velocity).toBe(0);
    expect(trigger.style.transform).toBe('');

    // Momentum carries the object further, then gravity brings it back through rest.
    let min = atRelease.theta;
    let crossed = false;
    for (let i = 0; i < 240 * 3; i++) {
      swing.update(STEP);
      min = Math.min(min, swing.pendulum.state.theta);
      if (swing.pendulum.state.theta > 0) crossed = true;
    }
    expect(min).toBeLessThan(atRelease.theta - 0.01);
    expect(crossed).toBe(true);
    expect(drag.draggable.x).toBe(0);
  });

  it('a touch tap pushes once; the compatibility mouse events after it are ignored', () => {
    const { text, swing, drag } = setup();
    const push = vi.spyOn(swing, 'push');
    touchPress(text, 430, 200);
    expect(drag.holding).toBe(true);
    touch(text, 'touchend', 430, 200);
    // What a browser sends after an unprevented tap:
    mouse(text, 'mousemove', 430, 200);
    mouse(text, 'mousedown', 430, 200);
    mouse(document, 'mouseup', 430, 200);
    mouse(text, 'click', 430, 200);
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith(-1, PUSH);
    expect(drag.draggable.grabbed).toBe(false);
  });

  it('a mouse tap pushes; a release far from the press does not', () => {
    const { text, swing } = setup();
    const push = vi.spyOn(swing, 'push');
    mousePress(text, 370, 200);
    mouse(document, 'mouseup', 370, 200);
    expect(push).toHaveBeenCalledWith(1, PUSH);
    // Straight down: anime.js reports no movement (y: false), the release point still rules out a tap.
    mousePress(text, 370, 200);
    mouse(document, 'mousemove', 370, 230);
    mouse(document, 'mouseup', 370, 230);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('when the browser takes a touch over (page scroll), lets go with momentum and ignores the rest', () => {
    const { text, swing, drag, holds } = setup();
    const push = vi.spyOn(swing, 'push');
    touchPress(text, 400, 200);
    touch(text, 'touchmove', 380, 205);
    expect(swing.pendulum.activeDrive).not.toBeNull();
    pointerEvent(text, 'pointercancel', 'touch', 380, 205);
    expect(swing.isDragging).toBe(false);
    expect(swing.pendulum.activeDrive).toBeNull();
    expect(holds).toEqual([true, false]);
    // Touch events keep coming while the page scrolls.
    touch(text, 'touchmove', 300, 400);
    expect(swing.pendulum.activeDrive).toBeNull();
    touch(text, 'touchend', 300, 400);
    expect(push).not.toHaveBeenCalled();
    expect(drag.draggable.grabbed).toBe(false);

    // A touch the browser cancels outright is not a tap either.
    touchPress(text, 430, 200);
    touch(text, 'touchcancel', 430, 200);
    expect(push).not.toHaveBeenCalled();
    expect(swing.isDragging).toBe(false);
  });

  it('dispose ends an active grab and leaves no listener or inline style behind', () => {
    const { text, trigger, swing, drag, holds } = setup();
    touchPress(text, 400, 200);
    touch(text, 'touchmove', 370, 200);
    // During a drag anime.js blocks page scroll on the trigger and lets it ignore pointers (no click after).
    expect(touch(text, 'touchmove', 360, 200).defaultPrevented).toBe(true);
    expect(trigger.style.pointerEvents).toBe('none');

    drag.dispose();
    expect(swing.isDragging).toBe(false);
    expect(holds).toEqual([true, false]);
    expect(trigger.getAttribute('style') ?? '').toBe('');
    // Nothing left that blocks scrolling: a later touch on the hero scrolls the page as usual.
    touch(text, 'touchstart', 400, 200);
    expect(touch(text, 'touchmove', 400, 320).defaultPrevented).toBe(false);
    touch(text, 'touchend', 400, 320);
    mousePress(text, 400, 200);
    expect(swing.isDragging).toBe(false);
    drag.dispose();
  });
});
