/**
 * The bespoke MoveGuard theme switch (DESIGN_SYSTEM §7, MASTER_PROMPT Part 13).
 * A <button role="switch"> named "Dark theme": checked = dark. Space/Enter toggle it (native button behaviour).
 * The choice is applied, persisted and broadcast with `setTheme`, so every toggle on the page stays in sync.
 * The dot-matrix morph is an anime.js timeline (themeToggleMotion.ts); reduced motion switches instantly.
 */
import { useLayoutEffect, useMemo, useRef, type ButtonHTMLAttributes, type CSSProperties, type MouseEvent, type Ref } from 'react';
import { cx } from '../components/internal/cx';
import { mergeRefs } from '../components/internal/refs';
import type { ThemeName } from './theme';
import { ThemeToggleArt } from './ThemeToggleArt';
import { themeToggleHeight, type ThemeToggleSize } from './themeToggleTokens';
import { createThemeToggleMotion, type ThemeToggleMotion } from './themeToggleMotion';
import { useTheme } from './useTheme';
import './ThemeToggle.css';

export interface ThemeToggleProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'role' | 'type' | 'children' | 'aria-checked' | 'onChange'> {
  /** 'sm' (26 px tall), 'md' (32 px, default), 'lg' (40 px) or a track height in px. Width is twice the height. */
  size?: ThemeToggleSize;
  /** Accessible name. The switch is "on" when the dark theme is active. Default "Dark theme". */
  label?: string;
  /** Called after the user changes the theme with this toggle. */
  onThemeChange?: (theme: ThemeName) => void;
  ref?: Ref<HTMLButtonElement>;
}

export function ThemeToggle({
  size,
  label = 'Dark theme',
  onThemeChange,
  onClick,
  className,
  style,
  ref,
  ...rest
}: ThemeToggleProps) {
  const { theme, setTheme } = useTheme();
  const isDark = theme === 'dark';
  const rootRef = useRef<HTMLButtonElement | null>(null);
  const motionRef = useRef<ThemeToggleMotion | null>(null);
  const setRefs = useMemo(() => mergeRefs(rootRef, ref), [ref]);

  // Build the timeline once per mount (StrictMode-safe: cleanup reverts it, the re-run rebuilds it).
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const motion = createThemeToggleMotion(root, root.getAttribute('data-state') === 'dark');
    motionRef.current = motion;
    return () => {
      motion.revert();
      motionRef.current = null;
    };
  }, []);

  // Animate whenever the theme changes, whichever toggle (or tab) changed it.
  useLayoutEffect(() => {
    motionRef.current?.setDark(isDark);
  }, [isDark]);

  const handleClick = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event);
    if (event.defaultPrevented) return;
    const next: ThemeName = isDark ? 'light' : 'dark';
    setTheme(next);
    onThemeChange?.(next);
  };

  const sizeStyle = { '--mg-tt-h': `${themeToggleHeight(size)}px` } as CSSProperties;

  return (
    <button
      {...rest}
      ref={setRefs}
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label={label}
      className={cx('mg-theme-toggle', className)}
      data-state={isDark ? 'dark' : 'light'}
      style={{ ...sizeStyle, ...style }}
      onClick={handleClick}
    >
      <ThemeToggleArt />
    </button>
  );
}
