import type * as THREE from 'three';

/**
 * Models contract (shared with the hero and the figures agent). Keep it stable: add, never rename.
 *
 * Conventions for every model:
 * - The local origin is the hang point: a small steel eyelet is part of every model, so the hero's
 *   line attaches physically at (0, 0, 0).
 * - The model hangs along -y, centred on x/z, with `height` 1.6 to 2.2 world units and `width` <= 1.6.
 * - The hero renders a model twice per frame (once per mode, with complementary clipping planes).
 *   Geometry is cached at module level and shared between the two renders; only materials differ.
 */
export type VariationId =
  | 'jump-landing'
  | 'squat'
  | 'running'
  | 'knee-alignment'
  | 'symmetry'
  | 'fatigue-drift'
  | 'coaching'
  | 'passport';

/** anatomy = State A look (realistic PBR specimen), analysis = State B look (graphite, accent lines). */
export type RenderMode = 'anatomy' | 'analysis';

/** 'low' for mobile / low power: coarser meshes, no transmission, fewer overlays. */
export type ModelQuality = 'high' | 'low';

export interface VariationModelProps {
  id: VariationId;
  /** anatomy = State A look, analysis = State B look. */
  mode: RenderMode;
  /** Hex, the variation accent (DESIGN_SYSTEM §2.6). */
  accent: string;
  /** Hex, the variation secondary accent. */
  secondaryAccent: string;
  /**
   * World-space planes applied to EVERY material of the model (the line wipe). Points on the negative
   * side are discarded. Keep the array length constant and mutate the Plane objects each frame.
   */
  clippingPlanes?: THREE.Plane[];
  /** 0..1 dissolve amount for transitions, 1 = fully visible (default 1). 0 skips rendering. */
  appear?: number;
  /** 'low' for mobile / low power (default 'high'). */
  quality?: ModelQuality;
  /** No idle animation when true (default false). */
  reducedMotion?: boolean;
}

export interface ModelMeta {
  id: VariationId;
  /** World units from the hang point (y = 0) to the lowest point of the model (positive number). */
  height: number;
  /** World units, the widest horizontal extent of the model at its default yaw. */
  width: number;
  /**
   * Relative rotational inertia about the hang point (1 = the knee joint, ~0.6 light object,
   * ~1.5 heavy assembly). The hero scales its pendulum response (drag, impulses, twist) by it.
   */
  inertia: number;
  /**
   * Rest yaw in radians (rotation about +y) that presents the model's most legible side to a camera
   * looking down -z. Models do not apply it themselves: the hero (and the lab) rotate the model by it.
   */
  defaultYaw: number;
  /** Human-readable name of the 3D object (for stats, debugging and text alternatives). */
  label: string;
}
