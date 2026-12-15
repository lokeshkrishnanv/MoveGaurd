/** Reads the pose colours from CSS custom properties (docs/DESIGN_SYSTEM.md §6, tokens.css). */
import type { PoseThemeColors } from './types';

/**
 * Light-theme values from tokens.css, used only when CSS is unavailable (tests, detached elements).
 * In the browser the live custom properties always win.
 */
export const DEFAULT_POSE_COLORS: Readonly<PoseThemeColors> = {
  bone: '#40349d',
  left: '#1d6f8a',
  right: '#743dc1',
  joint: '#1d1b19',
  jointFill: '#fffdf8',
  highlight: '#ff8129',
  label: '#1d1b19',
  labelBg: '#fffdf8',
  muted: '#6b6458',
  font: 'ui-monospace, monospace',
};

export const POSE_COLOR_VARIABLES: Readonly<Record<keyof PoseThemeColors, string>> = {
  bone: '--mg-bone',
  left: '--mg-left',
  right: '--mg-right',
  joint: '--mg-joint',
  jointFill: '--mg-surface-raised',
  highlight: '--mg-orange',
  label: '--mg-text',
  labelBg: '--mg-surface-raised',
  muted: '--mg-text-muted',
  font: '--mg-font-mono',
};

/**
 * Resolves the pose colours for `element` (its theme scope: `[data-theme]` on <html> or any ancestor).
 * Call at draw time, or cache and refresh when the theme changes. `overrides` win over CSS values.
 */
export function resolveThemeColors(
  element?: Element | null,
  overrides?: Partial<PoseThemeColors> | null,
): PoseThemeColors {
  const colors: PoseThemeColors = { ...DEFAULT_POSE_COLORS };
  if (element && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    const style = window.getComputedStyle(element);
    for (const key of Object.keys(POSE_COLOR_VARIABLES) as (keyof PoseThemeColors)[]) {
      const value = style.getPropertyValue(POSE_COLOR_VARIABLES[key]).trim();
      if (value) colors[key] = value;
    }
  }
  if (overrides) {
    for (const key of Object.keys(overrides) as (keyof PoseThemeColors)[]) {
      const value = overrides[key];
      if (typeof value === 'string' && value) colors[key] = value;
    }
  }
  return colors;
}
