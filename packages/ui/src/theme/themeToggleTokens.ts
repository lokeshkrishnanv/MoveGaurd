/**
 * Colour and geometry constants for the ThemeToggle art. The same values are written in ThemeToggle.css for the
 * static (no-animation / reduced-motion) states; keep both in sync. Raw colours are allowed here only (the switch
 * art is bespoke and must look identical whichever page theme surrounds it).
 */

/** Visual state of the switch parts at rest. */
export interface ThemeToggleFrame {
  track: string;
  trackShadow: string;
  face: string;
  ink: string;
  coolRim: number;
  warmRim: number;
  warmGlow: number;
}

export const THEME_TOGGLE_DARK: ThemeToggleFrame = {
  track: '#24222b',
  trackShadow:
    'inset 0px 0px 0px 1px rgba(0, 0, 0, 0.55), inset 0px 2px 5px rgba(0, 0, 0, 0.6), 0px 1px 0px rgba(255, 255, 255, 0.08)',
  face: '#34313f',
  ink: '#f6f3ff',
  coolRim: 1,
  warmRim: 0,
  warmGlow: 0,
};

export const THEME_TOGGLE_LIGHT: ThemeToggleFrame = {
  track: '#ece8e0',
  trackShadow:
    'inset 0px 0px 0px 1px rgba(29, 27, 25, 0.24), inset 0px 2px 4px rgba(29, 27, 25, 0.18), 0px 1px 0px rgba(255, 255, 255, 0.75)',
  face: '#fffdf8',
  ink: '#27231f',
  coolRim: 0,
  warmRim: 1,
  warmGlow: 0.8,
};

/** Mid-transition colours: the thumb passes through a violet dusk and an amber glow. */
export const THEME_TOGGLE_FACE_STOPS = ['#5d4673', '#eba45c'] as const;
export const THEME_TOGGLE_INK_STOPS = ['#ffe8c8', '#4b2f1a'] as const;

/**
 * Thumb travel as a percentage of its own width: track width = 2 h, padding = 0.09375 h, thumb = 0.8125 h,
 * so the thumb moves h, which is 1 / 0.8125 = 123.077 % of its width at every size.
 */
export const THEME_TOGGLE_TRAVEL = '123.077%';

/** Total transition time (matches --mg-dur-theme). */
export const THEME_TOGGLE_DURATION = 620;

export type ThemeToggleSize = 'sm' | 'md' | 'lg' | number;

/** Track height in px for a size token or number (width is always twice the height). */
export function themeToggleHeight(size: ThemeToggleSize | undefined): number {
  if (typeof size === 'number' && Number.isFinite(size)) return Math.min(Math.max(size, 20), 240);
  if (size === 'sm') return 26;
  if (size === 'lg') return 40;
  return 32;
}
