/**
 * Hero composition: turns DOM measurements (where CSS placed the copy, the statement and the object zone)
 * into the pendulum geometry, camera framing and physics constants. Pure functions, unit-tested.
 *
 * Canvas px: origin at the top-left of the canvas (= the wipe window), y down. World units: PPU px per
 * unit on the swing plane z = 0, origin at the canvas centre, y up.
 */
import { gravityForPeriod, MAX_ANGLE } from './physics/pendulum';
import { angleThrough, type Rect, type Vec2 } from './wipe/geometry';

export type HeroMode = 'wide' | 'stacked';

export interface LayoutMeasure {
  mode: HeroMode;
  hero: { width: number; height: number };
  /** Region the wipe and the canvas cover (hero px): the whole hero (wide) or the stage window (stacked). */
  window: Rect;
  /** Object zone (hero px): its centre x is the anchor x, its top the rest hang point. */
  stage: Rect;
  /** Text the largest swings must be able to sweep across (hero px). */
  sweep: Rect;
  /** The A/B statement (hero px): entirely on the B side while the analysis view is held. */
  statement: Rect;
}

export interface ObjectFrame {
  /** Model height below the hang point (model units). */
  height: number;
  /** Model width at its default yaw (model units). */
  width: number;
  /** Relative inertia (MODEL_META.inertia). */
  inertia: number;
}

export interface HeroLayout {
  mode: HeroMode;
  /** Canvas rectangle in hero px (also the wipe window). */
  window: Rect;
  /** px per world unit on the swing plane. */
  ppu: number;
  /** Vertical field of view (degrees). */
  fov: number;
  cameraDistance: number;
  /** Anchor (pivot) in canvas px; may lie above the canvas. */
  anchor: Vec2;
  /** Cord length, anchor to hang point (px). */
  cordLength: number;
  /** Object zone available below the hang point (px). */
  budget: { width: number; height: number };
  /** Swing angle that puts the whole statement on the B side (rad, negative = toward the text). */
  holdAngle: number;
  /** Swing angle at which the edge clears the whole sweep region (rad, negative). */
  sweepAngle: number;
  /**
   * Kept for composition checks (the analysis view now slides the edge instead of holding an angle): the further-left of `holdAngle` and
   * `sweepAngle`, so the whole copy column (eyebrow and headline included) shows State B. In the wide
   * layout this parks the object in the open band above the copy instead of across the headline.
   */
  analysisAngle: number;
  /** Small-angle period of the swing (s). */
  period: number;
}

export const PPU = 100;
export const FOV = 30;
/** In the wide layout the anchor is placed so a swing of this size clears the whole text column. */
export const WIDE_SWEEP_ANGLE = (44 * Math.PI) / 180;
/** Anchor inset below the top of the stacked window (px): the ceiling fixture is visible there. */
export const STACKED_ANCHOR_INSET = 14;
/** Calm period at desktop scale (s); shorter cords swing a little faster. */
export const WIDE_PERIOD = 2.4;
export const MIN_PERIOD = 1.75;
/** Centre of mass below the hang point, as a fraction of the model height. */
export const COM_FRACTION = 0.48;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function computeLayout(m: LayoutMeasure): HeroLayout {
  const win = m.window;
  const toCanvas = (x: number, y: number): Vec2 => ({ x: x - win.x, y: y - win.y });
  const anchorX = m.stage.x + m.stage.width / 2 - win.x;
  const stageTop = m.stage.y - win.y;
  const sweepCorner = toCanvas(m.sweep.x, m.sweep.y);

  let anchorY: number;
  if (m.mode === 'wide') {
    // Long pendulum: the pivot sits above the viewport, far enough that WIDE_SWEEP_ANGLE clears the column.
    const reach = Math.max(0, anchorX - sweepCorner.x);
    const ideal = sweepCorner.y - reach / Math.tan(WIDE_SWEEP_ANGLE);
    anchorY = clamp(ideal, -1.6 * win.height, -0.3 * win.height);
  } else {
    anchorY = STACKED_ANCHOR_INSET;
  }
  const anchor = { x: anchorX, y: anchorY };
  const cordLength = Math.max(24, stageTop - anchorY);

  // Hold: the line passes just left of the statement's top-left corner (the binding corner for a
  // leftward swing: the line moves further left lower down).
  const st = toCanvas(m.statement.x, m.statement.y);
  const holdAngle = clamp(angleThrough(anchor, { x: st.x - 16, y: Math.max(st.y - 10, anchor.y + 1) }), -MAX_ANGLE + 0.06, -0.08);
  const sweepAngle = clamp(angleThrough(anchor, { x: sweepCorner.x - 8, y: Math.max(sweepCorner.y, anchor.y + 1) }), -MAX_ANGLE, -0.05);
  const analysisAngle = clamp(Math.min(holdAngle, sweepAngle), -MAX_ANGLE + 0.06, -0.08);

  const effective = cordLength + COM_FRACTION * m.stage.height;
  const period = m.mode === 'wide' ? WIDE_PERIOD : clamp(MIN_PERIOD + ((effective - 200) / 1000) * (WIDE_PERIOD - MIN_PERIOD), MIN_PERIOD, WIDE_PERIOD);

  return {
    mode: m.mode,
    window: { ...win },
    ppu: PPU,
    fov: FOV,
    cameraDistance: win.height / 2 / (PPU * Math.tan(((FOV / 2) * Math.PI) / 180)),
    anchor,
    cordLength,
    budget: { width: Math.max(40, m.stage.width), height: Math.max(60, m.stage.height) },
    holdAngle,
    sweepAngle,
    analysisAngle,
    period,
  };
}

/** Uniform model scale (world units per model unit) that fits the object zone, with spin margin. */
export function modelScale(layout: HeroLayout, frame: ObjectFrame): number {
  const byHeight = layout.budget.height / (frame.height * layout.ppu);
  const byWidth = (layout.budget.width * 0.92) / (frame.width * layout.ppu);
  return Math.max(0.05, Math.min(byHeight, byWidth));
}

/** Pendulum constants for the current object: effective length to the centre of mass and gravity. */
export function physicsFor(layout: HeroLayout, frame: ObjectFrame, scale: number): { length: number; gravity: number; inertia: number } {
  const length = layout.cordLength / layout.ppu + COM_FRACTION * frame.height * scale;
  return { length, gravity: gravityForPeriod(length, layout.period), inertia: frame.inertia };
}

/** Canvas px -> world (z = 0). */
export function canvasToWorld(layout: HeroLayout, p: Vec2): { x: number; y: number } {
  return { x: (p.x - layout.window.width / 2) / layout.ppu, y: (layout.window.height / 2 - p.y) / layout.ppu };
}

/** Swing amplitudes derived from the composition (rad, positive magnitudes). */
export function swingAmplitudes(layout: HeroLayout): { push: number; nudge: number; switchKick: number; intro: number } {
  const hold = Math.abs(layout.holdAngle);
  return {
    push: clamp(hold * 0.85, 0.12, 0.62),
    nudge: clamp(hold * 0.3, 0.05, 0.2),
    switchKick: clamp(hold * 0.72, 0.1, 0.55),
    intro: clamp(hold * 0.42, 0.06, 0.24),
  };
}
