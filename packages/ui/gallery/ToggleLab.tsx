/**
 * Theme switch lab (gallery only): live toggles at several sizes plus frozen frames of the real anime.js timeline,
 * so each phase of the morph (scatter, glow, sunrise, sun) can be inspected in a screenshot.
 */
import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { ThemeToggle } from '../src/theme/index';
import { ThemeToggleArt } from '../src/theme/ThemeToggleArt';
import { buildThemeToggleTimeline, queryThemeToggleParts } from '../src/theme/themeToggleMotion';
import { THEME_TOGGLE_DURATION } from '../src/theme/themeToggleTokens';

function FrozenFrame({ progress, height }: { progress: number; height: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const parts = ref.current ? queryThemeToggleParts(ref.current) : null;
    if (!parts) return;
    const tl = buildThemeToggleTimeline(parts);
    tl.seek(progress * THEME_TOGGLE_DURATION);
    return () => {
      tl.revert();
    };
  }, [progress]);
  return (
    <figure className="lab-frame">
      <span ref={ref} className="mg-theme-toggle" data-state="dark" style={{ '--mg-tt-h': `${height}px` } as CSSProperties}>
        <ThemeToggleArt />
      </span>
      <figcaption className="mg-data">{Math.round(progress * THEME_TOGGLE_DURATION)} ms</figcaption>
    </figure>
  );
}

const FRAMES = [0, 0.12, 0.24, 0.36, 0.48, 0.6, 0.72, 0.84, 1];

export function ToggleLab() {
  return (
    <div className="lab">
      <section aria-labelledby="lab-live">
        <h3 id="lab-live" className="mg-title">Live toggles</h3>
        <div className="lab-row">
          <ThemeToggle size="sm" />
          <ThemeToggle />
          <ThemeToggle size="lg" />
          <ThemeToggle size={96} />
          <ThemeToggle size={160} />
        </div>
      </section>
      <section aria-labelledby="lab-frames">
        <h3 id="lab-frames" className="mg-title">Timeline frames (dark to light)</h3>
        <div className="lab-frames">
          {FRAMES.map((p) => (
            <FrozenFrame key={p} progress={p} height={120} />
          ))}
        </div>
        <div className="lab-frames lab-frames--actual">
          {FRAMES.map((p) => (
            <FrozenFrame key={p} progress={p} height={32} />
          ))}
        </div>
      </section>
    </div>
  );
}
