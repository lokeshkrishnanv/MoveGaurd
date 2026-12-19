/**
 * The anime.js Draggable as the pointer and touch input for the hanging object (MASTER_PROMPT Part 14: use
 * its draggable functionality "while ensuring the 3D object's actual physical response is handled by the
 * pendulum simulation"; docs/reference/animejs-v5.md §10).
 *
 * The Draggable reports the gesture. Only the simulation moves the object and its cord:
 * - its target is a plain object that nothing renders, so it never moves an element;
 * - grab and drag: its pointer position (client px) goes to PointerSwing, which moves the target of the
 *   swing's spring-damper (physics/swing.ts);
 * - release: its own throw is switched off (no velocity, no snapping) and cancelled (stop, reset). The
 *   pendulum keeps the angular velocity the spring gave it, so momentum and gravity make the swing. The
 *   Draggable's velocity is not used: it has no sign and often reads 0 at release.
 *
 * What the Draggable cannot do here, and how it is combined with the hero's own code:
 * - Object-only grabs. It cannot hit-test 3D geometry. Its trigger is the State A layer (the whole hero),
 *   and every press is checked against the projected object (PointerSwing.isOver on bridge.hit) before
 *   anime.js sees it. A press on the copy, a CTA or a control never starts a grab, so the page behaves as
 *   if there were no Draggable. A grab element over the object would not work: the object's hit area
 *   overlaps the variation tabs at rest and passes over the copy and the CTAs while it swings, and an
 *   element on top would take those clicks.
 * - Pointer Events. It listens to mouse and touch events, so the compatibility mouse events that follow a
 *   touch tap would grab a second time (a double push). A mousedown counts only after a mouse or pen
 *   pointerdown. The hit padding still follows the pointer type (HIT_PAD).
 * - Pointer capture. Not needed: after a grab it follows the gesture with document listeners, and touch
 *   events stay with the touched element.
 * - Browser scroll takeover. y: false gives the trigger touch-action: pan-y (the hero's own value), so a
 *   vertical swipe still scrolls the page. The browser then cancels the pointer (pointercancel) but keeps
 *   sending touch events: the grab lets go with momentum and the rest of the gesture is ignored.
 * - Cleanup. revert() leaves on the trigger the touch listeners that block scrolling during a drag (only
 *   the Draggable's own release removes them), so dispose() ends an active grab first.
 */
import { createDraggable, type Draggable } from 'animejs';
import type { PointerSwing } from './interaction';
import type { Vec2 } from './wipe/geometry';

/** A press that starts on one of these (CTAs, links, tabs, controls) never grabs the object. */
export const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="tab"], [tabindex]:not([tabindex="-1"])';

export interface ObjectDragOptions {
  /** Element whose presses may grab the object: the State A layer. */
  trigger: HTMLElement;
  pointer: PointerSwing;
  /** Client px to canvas px; null while the hero has no layout. */
  toCanvas: (clientX: number, clientY: number) => Vec2 | null;
  /** The object was grabbed (true) or let go (false): grab cursor and text-selection state. */
  onHold?: (held: boolean) => void;
  /** Clock for tap timing (ms), on the same time origin as event timestamps. */
  now?: () => number;
}

export interface ObjectDrag {
  /** The anime.js instance (read only; tests). */
  readonly draggable: Draggable;
  /** True while a press holds the object. */
  readonly holding: boolean;
  /** Ends an active grab (the momentum is kept) and removes every listener and inline style. Idempotent. */
  dispose: () => void;
}

/** Client position of a mouse or touch event (the touch that changed). */
function clientPoint(e: Event): { x: number; y: number } | null {
  const touches = (e as TouchEvent).changedTouches;
  if (touches) {
    const t = touches[0];
    return t ? { x: t.clientX, y: t.clientY } : null;
  }
  const m = e as MouseEvent;
  return typeof m.clientX === 'number' ? { x: m.clientX, y: m.clientY } : null;
}

export function createObjectDrag({ trigger, pointer, toCanvas, onHold, now = () => performance.now() }: ObjectDragOptions): ObjectDrag {
  const doc = trigger.ownerDocument;
  /** Pointer type of the last pointerdown on the trigger: a mouse press, or the touch before compatibility mouse events. */
  let downType = 'mouse';
  /** Pointer type of the press that holds the object. */
  let pressType = 'mouse';
  /** The current press holds the object (PointerSwing accepted the grab). */
  let held = false;
  /** Where the press ended (the Draggable's callbacks get no event), and whether the browser cancelled it. */
  let end: { x: number; y: number; cancelled: boolean } | null = null;
  let disposing = false;
  let disposed = false;

  const letGo = (at: Vec2 | null, cancelled: boolean) => {
    if (!held) return;
    held = false;
    if (at && !cancelled) pointer.up(at, now());
    else pointer.cancel();
    onHold?.(false);
  };

  /** Object-only grabs: the hero's hit test decides which presses reach anime.js. */
  const accepts = (e: Event): boolean => {
    if (disposed) return false;
    let type = 'touch';
    if (e.type === 'mousedown') {
      // Not the primary button, or the compatibility mousedown after a touch (that touch already counted).
      if ((e as MouseEvent).button !== 0 || downType === 'touch') return false;
      type = downType;
    }
    if ((e.target as Element | null)?.closest?.(INTERACTIVE)) return false;
    const c = clientPoint(e);
    const p = c && toCanvas(c.x, c.y);
    if (!p || !pointer.isOver(p, type)) return false;
    pressType = type;
    return true;
  };

  const proxy = { x: 0, y: 0 };
  const draggable = createDraggable(proxy, {
    trigger,
    // Horizontal swings; anime.js gives the trigger touch-action: pan-y, so the page still scrolls vertically.
    x: true,
    y: false,
    // Report every movement: PointerSwing tells a tap from a drag (TAP_SLOP, TAP_MS).
    dragThreshold: 0,
    // No snapping and no throw: the release is the pendulum's.
    snap: 0,
    maxVelocity: 0,
    velocityMultiplier: 0,
    // The hero shows grab and grabbing over the object only (data-grab), not over the whole trigger.
    cursor: false,
    onGrab: (self) => {
      end = null;
      const p = toCanvas(self.pointer[0], self.pointer[1]);
      held = p !== null && pointer.down(p, pressType, now());
      if (held) onHold?.(true);
    },
    onDrag: (self) => {
      if (!held) return;
      const p = toCanvas(self.pointer[0], self.pointer[1]);
      if (p) pointer.move(p, pressType, now());
    },
    onRelease: (self) => {
      const last = end ?? { x: self.pointer[0], y: self.pointer[1], cancelled: false };
      // anime.js has just started its own release toward the drop point: stop it and put the proxy back,
      // so nothing but the simulation moves after a release.
      self.stop();
      self.reset();
      letGo(toCanvas(last.x, last.y), last.cancelled || disposing);
    },
  });

  // anime.js registers the instance itself as its event listener, so every event it handles goes through
  // handleEvent: wrap it to filter presses (see above) and to note where a press ends.
  const handle = draggable.handleEvent.bind(draggable);
  draggable.handleEvent = (e: Event) => {
    if (e.type === 'mousedown' || e.type === 'touchstart') {
      if (!draggable.grabbed && !accepts(e)) return;
    } else if (e.type === 'mouseup' || e.type === 'touchend' || e.type === 'touchcancel') {
      if (e.type === 'mouseup' && (e as MouseEvent).button !== 0) return;
      const c = clientPoint(e);
      if (c) end = { ...c, cancelled: e.type === 'touchcancel' };
    }
    handle(e);
  };

  const onPointerDown = (e: PointerEvent) => {
    downType = e.pointerType || 'mouse';
  };
  // The browser took the gesture over (a vertical swipe became a page scroll): let go with momentum.
  const onPointerCancel = () => letGo(null, true);
  // No native drag and drop of a text selection while the object is held: it would swallow the release.
  const onDragStart = (e: DragEvent) => {
    if (held) e.preventDefault();
  };
  trigger.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  doc.addEventListener('pointercancel', onPointerCancel, true);
  doc.addEventListener('dragstart', onDragStart, true);

  return {
    draggable,
    get holding() {
      return held;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (draggable.grabbed) {
        disposing = true;
        draggable.handleUp();
      }
      letGo(null, true);
      draggable.revert();
      trigger.removeEventListener('pointerdown', onPointerDown, true);
      doc.removeEventListener('pointercancel', onPointerCancel, true);
      doc.removeEventListener('dragstart', onDragStart, true);
    },
  };
}
