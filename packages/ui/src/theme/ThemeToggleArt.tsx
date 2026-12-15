/**
 * The decorative layers of the theme switch (track, thumb, glows, rims, 53 dots). Hidden from assistive technology;
 * the accessible control is the <button role="switch"> in ThemeToggle. Each dot carries its moon and sun poses as
 * constant CSS variables so CSS alone can render either rest state (no flash, reduced motion, no script).
 */
import type { CSSProperties } from 'react';
import { getDotPlan } from './dotPlan';

const round = (v: number, digits: number) => Number(v.toFixed(digits));

let dotStyles: CSSProperties[] | null = null;

function getDotStyles(): CSSProperties[] {
  if (dotStyles) return dotStyles;
  const plan = getDotPlan();
  dotStyles = plan.moon.map((moon, i) => {
    const sun = plan.sun[i];
    return {
      '--ma': round(moon.a, 2),
      '--mr': round(moon.r, 4),
      '--ms': round(moon.s, 3),
      '--ua': round(sun.a, 2),
      '--ur': round(sun.r, 4),
      '--us': round(sun.s, 3),
    } as CSSProperties;
  });
  return dotStyles;
}

export function ThemeToggleArt() {
  const styles = getDotStyles();
  return (
    <span className="mg-theme-toggle__track" data-tt="track" aria-hidden="true">
      <span className="mg-theme-toggle__thumb" data-tt="thumb">
        <span className="mg-theme-toggle__glow mg-theme-toggle__glow--cool" data-tt="cool-glow" />
        <span className="mg-theme-toggle__glow mg-theme-toggle__glow--warm" data-tt="warm-glow" />
        <span className="mg-theme-toggle__face" data-tt="face" />
        <span className="mg-theme-toggle__rim mg-theme-toggle__rim--cool" data-tt="cool-rim" />
        <span className="mg-theme-toggle__rim mg-theme-toggle__rim--warm" data-tt="warm-rim" />
        <span className="mg-theme-toggle__dots" data-tt="ink">
          {styles.map((style, i) => (
            <span key={i} className="mg-theme-toggle__dot" data-tt="dot" style={style} />
          ))}
        </span>
      </span>
    </span>
  );
}
