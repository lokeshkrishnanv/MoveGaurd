/** Types for the 2D pose renderer (drawPose, PoseCanvas, PoseReplay). */
import type { Landmark } from '@moveguard/core';

/** How the camera frame is fitted into the drawing rectangle (same meaning as CSS object-fit). */
export type FitMode = 'contain' | 'cover';

/**
 * 33 MediaPipe landmarks, either as objects or flat as 132 numbers (x, y, z, visibility per landmark), the
 * ReplayData / AssessmentSubmission wire format. x and y are normalised to the raw (non-mirrored) camera frame.
 */
export type LandmarkInput = readonly Landmark[] | ArrayLike<number>;

export interface PoseRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Colours resolved from CSS custom properties at draw time (see resolveThemeColors). */
export interface PoseThemeColors {
  /** trunk and face bones (--mg-bone: indigo light / periwinkle dark) */
  bone: string;
  /** left body side (--mg-left) */
  left: string;
  /** right body side (--mg-right) */
  right: string;
  /** midline joint outline (--mg-joint) */
  joint: string;
  /** joint ring fill (--mg-surface-raised) */
  jointFill: string;
  /** flagged joint ring and angle arcs (--mg-orange) */
  highlight: string;
  /** annotation text (--mg-text) */
  label: string;
  /** plate behind annotation text (--mg-surface-raised) */
  labelBg: string;
  /** guides and secondary lines (--mg-text-muted) */
  muted: string;
  /** monospace font family for readouts (--mg-font-mono) */
  font: string;
}

export type AnnotationTone = 'highlight' | 'left' | 'right' | 'bone' | 'muted';

/** Arc at `vertex` between the rays to `from` and `to`, labelled with the on-screen angle or `label`. */
export interface AngleAnnotation {
  kind: 'angle';
  vertex: number;
  from: number;
  to: number;
  /** Replaces the computed on-screen angle, e.g. a measured value "14° in" */
  label?: string;
  tone?: AnnotationTone;
}

/** Polyline through landmarks, e.g. hip–knee–ankle alignment. */
export interface LineAnnotation {
  kind: 'line';
  points: readonly number[];
  label?: string;
  tone?: AnnotationTone;
  /** default true */
  dashed?: boolean;
  /** Extends the first-to-last direction beyond both ends by this many CSS pixels */
  extend?: number;
}

/** Text label next to a landmark. */
export interface LabelAnnotation {
  kind: 'label';
  landmark: number;
  text: string;
  tone?: AnnotationTone;
  placement?: 'auto' | 'left' | 'right' | 'above' | 'below';
}

/** Orange ring around flagged joints. */
export interface HighlightAnnotation {
  kind: 'highlight';
  landmarks: readonly number[];
}

/** Horizontal guide at a normalised frame height, e.g. the floor line. */
export interface GuideAnnotation {
  kind: 'guide';
  /** normalised y in the camera frame (0 top, 1 bottom) */
  y: number;
  label?: string;
  tone?: AnnotationTone;
}

export type PoseAnnotation = AngleAnnotation | LineAnnotation | LabelAnnotation | HighlightAnnotation | GuideAnnotation;

export interface DrawPoseOptions {
  /** Destination rectangle in the context's current units (CSS px when the caller applied a DPR transform) */
  rect: PoseRect;
  /** Camera frame size the normalised landmarks refer to */
  source: { width: number; height: number };
  /** default 'contain' */
  fit?: FitMode;
  /** Mirror horizontally (front-camera preview). Labels are never mirrored. */
  mirrored?: boolean;
  colors: PoseThemeColors;
  /** Colour limbs by body side (default true). false = every bone in the bone colour. */
  sideColoring?: boolean;
  /** Landmarks below this visibility are drawn hollow, faded and dashed (default 0.5) */
  visibilityThreshold?: number;
  highlight?: readonly number[];
  annotations?: readonly PoseAnnotation[];
  /** Bone width; default scales with the drawn body size */
  lineWidth?: number;
  jointRadius?: number;
  /** Draw face and hand detail (default true) */
  detail?: boolean;
  /** Clip to `rect` (default true for 'cover', false for 'contain') */
  clip?: boolean;
  /** Multiplier for label sizes and annotation widths (default 1) */
  scale?: number;
}
