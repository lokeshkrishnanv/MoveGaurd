/**
 * MoveGuard logo (original artwork). The mark is a suspended line hanging from a pivot with a joint node at its end,
 * mid-swing, with a dotted rest axis and an angle arc: the pendulum of the landing hero read as a measurement.
 * Strokes and the wordmark use currentColor; the joint node uses the brand pink.
 */
import type { SVGProps } from 'react';
import { cx } from './internal/cx';
import './Logo.css';

export type LogoVariant = 'mark' | 'wordmark' | 'lockup';

export interface LogoProps extends Omit<SVGProps<SVGSVGElement>, 'children' | 'ref'> {
  variant?: LogoVariant;
  /** Height in px (the width follows the artwork). Default 32. */
  size?: number;
  /** Accessible name (default "MoveGuard"). */
  title?: string;
  /** Hide from assistive technology (when the name is already given by adjacent text or a parent label). */
  decorative?: boolean;
}

/** Wordmark advance width in viewBox units, measured with Newsreader Variable at 23 px / weight 520. */
const WORD_WIDTH = 117;
const WORD_GAP = 9;
const MARK = 32;

function MarkArt() {
  return (
    <g className="mg-logo__mark">
      <path className="mg-logo__pivot" d="M10 4.5h12" />
      <path className="mg-logo__axis" d="M16 8.5v18.5" />
      <path className="mg-logo__arc" d="M16 13.5A9 9 0 0 0 18.97 12.99" />
      <g className="mg-logo__swing">
        <path className="mg-logo__line" d="M16 4.5L23 24.5" />
        <circle className="mg-logo__node" cx="23" cy="24.5" r="3.6" />
      </g>
    </g>
  );
}

function WordArt({ x }: { x: number }) {
  return (
    <text className="mg-logo__word" x={x} y="23" textLength={WORD_WIDTH} lengthAdjust="spacingAndGlyphs">
      MoveGuard
    </text>
  );
}

export function Logo({ variant = 'lockup', size = 32, title = 'MoveGuard', decorative = false, className, ...rest }: LogoProps) {
  const width = variant === 'mark' ? MARK : variant === 'wordmark' ? WORD_WIDTH + 2 : MARK + WORD_GAP + WORD_WIDTH + 2;
  const a11y = decorative ? { 'aria-hidden': true as const } : { role: 'img' as const, 'aria-label': title };
  return (
    <svg
      {...rest}
      {...a11y}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${MARK}`}
      height={size}
      width={(size * width) / MARK}
      focusable="false"
      className={cx('mg-logo', `mg-logo--${variant}`, className)}
    >
      {variant !== 'wordmark' && <MarkArt />}
      {variant !== 'mark' && <WordArt x={variant === 'wordmark' ? 1 : MARK + WORD_GAP} />}
    </svg>
  );
}
