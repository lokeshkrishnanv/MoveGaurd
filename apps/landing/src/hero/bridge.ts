/**
 * Mutable state shared between the DOM side of the hero (pointer input, layers) and the R3F frame loop.
 * Nothing here goes through React state: the frame loop reads and writes it every frame.
 */
import type { HeroLayout } from './layout';
import { SwingController } from './physics/swing';
import { CLIP_NONE, type Vec2 } from './wipe/geometry';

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
}

export function createBridge(reducedMotion: boolean): HeroBridge {
  return {
    swing: new SwingController({ reducedMotion }),
    layout: null,
    layerB: null,
    clip: CLIP_NONE,
    hit: { valid: false, top: { x: 0, y: 0 }, bottom: { x: 0, y: 0 }, radius: 0, anchor: { x: 0, y: 0 }, lengthPx: 1 },
  };
}

/** Writes the wipe polygon to the State B layer (only when it changed). */
export function writeClip(bridge: HeroBridge, clip: string): void {
  if (clip === bridge.clip || !bridge.layerB) return;
  bridge.layerB.style.clipPath = clip;
  bridge.clip = clip;
}
