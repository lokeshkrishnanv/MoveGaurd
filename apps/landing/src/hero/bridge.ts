/**
 * Mutable state shared between the DOM side of the hero (pointer input, layers) and the R3F frame loop.
 * Nothing here goes through React state: the frame loop reads and writes it every frame.
 */
import type { HeroLayout } from './layout';
import { SwingController } from './physics/swing';
import { CLIP_NONE, halfPlanePolygon, pointOnLine, toClipPath, type Vec2 } from './wipe/geometry';

/** Projected object for pointer hit tests (canvas px). */
export interface ObjectHit {
  valid: boolean;
  /** Hang point. */
  top: Vec2;
  /** Lowest point along the cord direction. */
  bottom: Vec2;
  /** Half the object's on-screen width. */
  radius: number;
  /** Anchor (pivot). */
  anchor: Vec2;
  /** Pivot to centre of mass (px), for converting pointer speed into angular acceleration. */
  lengthPx: number;
}

export interface HeroBridge {
  swing: SwingController;
  layout: HeroLayout | null;
  /** The State B layer whose clip-path is the wipe. */
  layerB: HTMLElement | null;
  /** Last clip-path written (skip identical writes). */
  clip: string;
  hit: ObjectHit;
  /** "Show analysis view" is on: the wipe edge slides left, parallel to the cord, until the whole hero is State B. */
  analysis: boolean;
  /** Progress of that slide, 0 (edge on the cord) .. 1 (whole window State B); advanced by the frame loop. */
  analysisProgress: number;
  /**
   * The 3D scene is drawing the cord with its object and owns the physics and the wipe. While false
   * (scene loading, meshes building, WebGL unavailable) the hero draws the wipe itself (`restWipe`).
   */
  live: boolean;
}

export function createBridge(reducedMotion: boolean): HeroBridge {
  return {
    swing: new SwingController({ reducedMotion }),
    layout: null,
    layerB: null,
    clip: CLIP_NONE,
    hit: { valid: false, top: { x: 0, y: 0 }, bottom: { x: 0, y: 0 }, radius: 0, anchor: { x: 0, y: 0 }, lengthPx: 1 },
    analysis: false,
    analysisProgress: 0,
    live: false,
  };
}

/** Writes the wipe polygon to the State B layer (only when it changed). */
export function writeClip(bridge: HeroBridge, clip: string): void {
  if (clip === bridge.clip || !bridge.layerB) return;
  bridge.layerB.style.clipPath = clip;
  bridge.clip = clip;
}

/** Duration of the analysis-view edge slide (s). */
export const ANALYSIS_SLIDE_S = 0.9;

/** Advances the analysis-view slide and returns its eased amount, 0..1 (instant under reduced motion). */
export function stepAnalysis(bridge: HeroBridge, delta: number, reducedMotion: boolean): number {
  const target = bridge.analysis ? 1 : 0;
  const p = bridge.analysisProgress;
  if (reducedMotion) bridge.analysisProgress = target;
  else if (p !== target) {
    const step = Math.min(0.1, Math.max(0, delta)) / ANALYSIS_SLIDE_S;
    bridge.analysisProgress = target > p ? Math.min(target, p + step) : Math.max(target, p - step);
  }
  const t = bridge.analysisProgress;
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * Horizontal shift (px, toward screen-left) that puts the whole window on the B side of the line through
 * `p` and `q` (canvas px, `q` below `p`), plus a margin.
 */
export function clearShift(p: Vec2, q: Vec2, height: number, margin = 24): number {
  const dy = q.y - p.y;
  const xAt = (y: number) => (Math.abs(dy) < 1e-6 ? p.x : p.x + ((q.x - p.x) * (y - p.y)) / dy);
  return Math.max(0, Math.max(xAt(0), xAt(height)) + margin);
}

/**
 * The wipe drawn without the 3D scene: the line through the anchor at swing angle `theta` (no
 * out-of-plane swing), slid toward screen-left by the eased analysis amount (0..1, see stepAnalysis),
 * exactly as the scene draws it. Returns the State B clip-path in hero px.
 */
export function restWipe(layout: HeroLayout, theta: number, analysisAmount: number): string {
  const win = layout.window;
  const p = layout.anchor;
  const q = pointOnLine(p, theta, layout.cordLength);
  const shift = analysisAmount > 0 ? analysisAmount * clearShift(p, q, win.height) : 0;
  const ep = { x: p.x - shift + win.x, y: p.y + win.y };
  const eq = { x: q.x - shift + win.x, y: q.y + win.y };
  return toClipPath(halfPlanePolygon(win, ep, eq, -1));
}
