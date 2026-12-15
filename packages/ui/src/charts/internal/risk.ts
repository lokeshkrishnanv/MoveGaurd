/**
 * Risk and confidence encoding shared by every chart (docs/DESIGN_SYSTEM.md §2.5).
 * Colour is never the only carrier: each category has a fixed shape and a word label.
 */
import type { ConfidenceLevel, RiskCategory, RiskSource } from '@moveguard/core';

export type RiskShape = 'circle' | 'triangle' | 'diamond';
/** Shapes used by chart markers: the three risk shapes, a square, and the dashed "not scored" ring. */
export type GlyphShape = RiskShape | 'square' | 'ring';
export type NotScoredStatus = 'retake_required' | 'unavailable';
export type ScoreStatus = 'scored' | NotScoredStatus;

export interface RiskCategoryMeta {
  label: string;
  shape: RiskShape;
}

export const RISK_CATEGORY_META: Readonly<Record<RiskCategory, RiskCategoryMeta>> = {
  low: { label: 'Low', shape: 'circle' },
  moderate: { label: 'Moderate', shape: 'triangle' },
  elevated: { label: 'Elevated', shape: 'diamond' },
};

export const NOT_SCORED_LABELS: Readonly<Record<NotScoredStatus, string>> = {
  retake_required: 'Retake needed',
  unavailable: 'Unavailable',
};

export const CONFIDENCE_META: Readonly<Record<ConfidenceLevel, { label: string; segments: 1 | 2 | 3 }>> = {
  high: { label: 'High', segments: 3 },
  medium: { label: 'Medium', segments: 2 },
  low: { label: 'Low', segments: 1 },
};

export function riskCategoryLabel(category: RiskCategory): string {
  return RISK_CATEGORY_META[category].label;
}

export function isRiskCategory(value: unknown): value is RiskCategory {
  return value === 'low' || value === 'moderate' || value === 'elevated';
}

/**
 * Source caption shown with every score: "Trained model vX" or "Development heuristic (not validated)".
 * Accepts versions with or without a leading "v".
 */
export function riskSourceLabel(source: RiskSource, modelVersion?: string | null): string {
  if (source === 'heuristic-dev') return 'Development heuristic (not validated)';
  const version = modelVersion?.trim();
  if (!version) return 'Trained model';
  return `Trained model ${/^v/i.test(version) ? version : `v${version}`}`;
}

/** A horizontal band on a value axis, e.g. a risk category range on a score trend. */
export interface ValueBand {
  from: number;
  to: number;
  label: string;
  /** Adds the category tint and shape glyph to the band label. */
  category?: RiskCategory;
}

/**
 * Score ranges of the development heuristic categories (docs/ANALYSIS_SPEC.md §9:
 * low < 35, moderate 35 to 64, elevated ≥ 65). Use on 0–100 score trends.
 */
export const RISK_SCORE_BANDS: readonly ValueBand[] = [
  { from: 0, to: 35, label: 'Low', category: 'low' },
  { from: 35, to: 65, label: 'Moderate', category: 'moderate' },
  { from: 65, to: 100, label: 'Elevated', category: 'elevated' },
];
