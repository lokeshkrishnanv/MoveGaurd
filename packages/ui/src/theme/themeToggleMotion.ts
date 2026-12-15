/**
 * anime.js v5 choreography for the ThemeToggle (no JSX). One timeline describes dark → light; `play()` runs it
 * forward and `reverse()` backward from wherever it is, so a toggle mid-flight reverses without a jump
 * (docs/reference/animejs-v5.md §4). Under reduced motion (or without matchMedia, e.g. jsdom) no timeline is
 * built and the CSS `data-state` rules render the static state instantly.
 */
import { createScope, createTimeline, cubicBezier, type Scope, type Timeline } from 'animejs';
import { getDotPlan, type DotPose } from './dotPlan';
import {
  THEME_TOGGLE_DARK as DARK,
  THEME_TOGGLE_DURATION,
  THEME_TOGGLE_FACE_STOPS,
  THEME_TOGGLE_INK_STOPS,
  THEME_TOGGLE_LIGHT as LIGHT,
  THEME_TOGGLE_TRAVEL,
} from './themeToggleTokens';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export interface ThemeToggleParts {
  track: HTMLElement;
  thumb: HTMLElement;
  face: HTMLElement;
  ink: HTMLElement;
  coolRim: HTMLElement;
  warmRim: HTMLElement;
  coolGlow: HTMLElement;
  warmGlow: HTMLElement;
  dots: HTMLElement[];
}

/** Finds the art elements rendered by <ThemeToggle> (or the gallery lab) inside `root`. */
export function queryThemeToggleParts(root: HTMLElement): ThemeToggleParts | null {
  const one = (part: string) => root.querySelector<HTMLElement>(`[data-tt="${part}"]`);
  const track = one('track');
  const thumb = one('thumb');
  const face = one('face');
  const ink = one('ink');
  const coolRim = one('cool-rim');
  const warmRim = one('warm-rim');
  const coolGlow = one('cool-glow');
  const warmGlow = one('warm-glow');
  const dots = Array.from(root.querySelectorAll<HTMLElement>('[data-tt="dot"]'));
  if (!track || !thumb || !face || !ink || !coolRim || !warmRim || !coolGlow || !warmGlow) return null;
  if (dots.length !== getDotPlan().count) return null;
  return { track, thumb, face, ink, coolRim, warmRim, coolGlow, warmGlow, dots };
}

/** Symmetric, tactile slide: quick departure, soft landing, identical when played backwards. */
const SLIDE_EASE = cubicBezier(0.68, 0, 0.3, 1);
const DOT_EASE = 'inOut(1.8)';
/** Per-dot segment durations (moon → scatter → sunrise → sun) and the stagger window, in ms. */
const SEGMENTS = [190, 190, 180] as const;
const STAGGER = THEME_TOGGLE_DURATION - (SEGMENTS[0] + SEGMENTS[1] + SEGMENTS[2]);

function dotTrack(key: keyof DotPose, poses: [DotPose, DotPose, DotPose, DotPose]) {
  const [moon, scatter, sunrise, sun] = poses;
  return [
    { from: moon[key], to: scatter[key], duration: SEGMENTS[0], ease: DOT_EASE },
    { to: sunrise[key], duration: SEGMENTS[1], ease: DOT_EASE },
    { to: sun[key], duration: SEGMENTS[2], ease: DOT_EASE },
  ];
}

/**
 * Builds the dark → light timeline (paused at the dark state; `from` values are applied immediately).
 * Total length is THEME_TOGGLE_DURATION (620 ms).
 */
export function buildThemeToggleTimeline(parts: ThemeToggleParts): Timeline {
  const T = THEME_TOGGLE_DURATION;
  const plan = getDotPlan();
  const tl = createTimeline({ autoplay: false });

  tl.add(parts.thumb, { x: { from: '0%', to: THEME_TOGGLE_TRAVEL }, duration: T, ease: SLIDE_EASE }, 0);
  tl.add(
    parts.track,
    {
      backgroundColor: { from: DARK.track, to: LIGHT.track },
      boxShadow: { from: DARK.trackShadow, to: LIGHT.trackShadow },
      duration: T,
      ease: 'inOut(2)',
    },
    0,
  );
  tl.add(
    parts.face,
    {
      backgroundColor: [
        { from: DARK.face, to: THEME_TOGGLE_FACE_STOPS[0], duration: T * 0.28 },
        { to: THEME_TOGGLE_FACE_STOPS[1], duration: T * 0.27 },
        { to: LIGHT.face, duration: T * 0.45 },
      ],
      ease: 'inOut(1.6)',
    },
    0,
  );
  tl.add(
    parts.ink,
    {
      color: [
        { from: DARK.ink, to: THEME_TOGGLE_INK_STOPS[0], duration: T * 0.2 },
        { to: THEME_TOGGLE_INK_STOPS[1], duration: T * 0.3 },
        { to: LIGHT.ink, duration: T * 0.5 },
      ],
      ease: 'inOut(1.6)',
    },
    0,
  );
  // Cool violet halo flares as the dots scatter, then hands over to the warm amber glow.
  tl.add(
    parts.coolGlow,
    { opacity: [{ from: 0, to: 0.9, duration: T * 0.3 }, { to: 0, duration: T * 0.35 }], ease: 'inOut(2)' },
    0,
  );
  tl.add(
    parts.warmGlow,
    { opacity: [{ from: 0, to: 1, duration: T * 0.45 }, { to: LIGHT.warmGlow, duration: T * 0.4 }], ease: 'inOut(2)' },
    T * 0.15,
  );
  tl.add(parts.coolRim, { opacity: { from: DARK.coolRim, to: LIGHT.coolRim }, duration: T * 0.45, ease: 'inOut(2)' }, 0);
  tl.add(parts.warmRim, { opacity: { from: DARK.warmRim, to: LIGHT.warmRim }, duration: T * 0.45, ease: 'inOut(2)' }, T * 0.55);

  parts.dots.forEach((dot, i) => {
    const poses: [DotPose, DotPose, DotPose, DotPose] = [plan.moon[i], plan.scatter[i], plan.sunrise[i], plan.sun[i]];
    tl.add(
      dot,
      {
        '--a': dotTrack('a', poses),
        '--r': dotTrack('r', poses),
        '--s': dotTrack('s', poses),
        opacity: dotTrack('o', poses),
      },
      plan.stagger[i] * STAGGER,
    );
  });
  return tl;
}

export interface ThemeToggleMotion {
  /** Animate (or, under reduced motion, let CSS switch instantly) to the given state. */
  setDark(dark: boolean): void;
  /** Stop everything and restore the original inline styles. */
  revert(): void;
  /** The live timeline, or null when motion is reduced/unavailable. */
  readonly timeline: Timeline | null;
}

function canMatchMedia(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function';
}

/**
 * Creates the scoped motion controller for one toggle. Call inside useLayoutEffect and revert on cleanup.
 * The scope rebuilds the timeline automatically when the reduced-motion preference changes.
 */
export function createThemeToggleMotion(root: HTMLElement, initialDark: boolean): ThemeToggleMotion {
  let dark = initialDark;
  let timeline: Timeline | null = null;
  const parts = queryThemeToggleParts(root);
  const matchable = canMatchMedia();
  const scope: Scope = createScope(matchable ? { root, mediaQueries: { reduceMotion: REDUCED_MOTION_QUERY } } : { root });

  scope.add(() => {
    timeline = null;
    if (!parts || !matchable || scope.matches.reduceMotion) return; // CSS renders the static state
    const tl = buildThemeToggleTimeline(parts);
    if (!dark) tl.seek(tl.duration);
    timeline = tl;
  });

  return {
    get timeline() {
      return timeline;
    },
    setDark(next: boolean) {
      if (next === dark) return;
      dark = next;
      if (!timeline) return;
      if (dark) timeline.reverse();
      else timeline.play();
    },
    revert() {
      timeline = null;
      scope.revert();
    },
  };
}
