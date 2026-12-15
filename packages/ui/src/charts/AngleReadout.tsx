/**
 * Monospace angle readout with a small glyph whose opening matches the measured angle.
 * Missing values read "No data" (never a bare dash).
 */
import type { Side } from '@moveguard/core';
import './charts.css';
import { cx } from './internal/cx';
import { formatNumber } from './internal/format';

export interface AngleReadoutProps {
  /** Degrees; null when unavailable */
  value: number | null;
  /** e.g. "Knee flexion" */
  label: string;
  side?: Side;
  /** Decimal places (default 0) */
  precision?: number;
  /** Secondary text after the label, e.g. "peak" or "at initial contact" */
  note?: string;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export function AngleReadout({ value, label, side, precision = 0, note, size = 'md', className }: AngleReadoutProps) {
  const has = typeof value === 'number' && Number.isFinite(value);
  const number = has ? formatNumber(value as number, precision) : null;
  const name = side ? `${side === 'left' ? 'Left' : 'Right'} ${lowerFirst(label)}` : label;
  const ariaLabel = `${name}${note ? `, ${note}` : ''}: ${number === null ? 'no data' : `${number} degrees`}`;
  return (
    <span
      className={cx('mg-viz mg-viz-angle', `mg-viz-angle--${size}`, !has && 'is-missing', className)}
      role="img"
      aria-label={ariaLabel}
    >
      <AngleGlyph degrees={has ? (value as number) : null} />
      <span className="mg-viz-angle__text">
        <span className="mg-viz-angle__label">
          {side && <span className={`mg-viz-side-tag mg-viz-side-tag--${side}`}>{side === 'left' ? 'L' : 'R'}</span>}
          {label}
          {note && <span className="mg-viz-angle__note"> {note}</span>}
        </span>
        <span className="mg-viz-angle__value">
          {number === null ? (
            'No data'
          ) : (
            <>
              {number}
              <span className="mg-viz-angle__unit">°</span>
            </>
          )}
        </span>
      </span>
    </span>
  );
}

/**
 * Two rays from a vertex with an arc between them, opened to the measured angle (at least 25° so small values
 * still read as an angle); a dashed arc at 45° when the value is unknown. Decorative: the number carries the value.
 */
export function AngleGlyph({ degrees }: { degrees: number | null }) {
  const a = degrees === null ? 45 : Math.max(25, Math.min(180, Math.abs(degrees)));
  const vx = 12;
  const vy = 17;
  const rad = (a * Math.PI) / 180;
  const ray = 9.5;
  const arc = 5;
  const ex = vx + ray * Math.cos(rad);
  const ey = vy - ray * Math.sin(rad);
  const ax = vx + arc * Math.cos(rad);
  const ay = vy - arc * Math.sin(rad);
  return (
    <svg className="mg-viz-angle__glyph" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={`M${vx + ray} ${vy}H${vx}L${r(ex)} ${r(ey)}`} className="mg-viz-angle__rays" />
      <path
        d={`M${vx + arc} ${vy}A${arc} ${arc} 0 0 0 ${r(ax)} ${r(ay)}`}
        className={cx('mg-viz-angle__arc', degrees === null && 'is-unknown')}
      />
    </svg>
  );
}

function r(v: number): number {
  return Math.round(v * 100) / 100;
}

/** "Knee flexion" → "knee flexion" after a side word; keeps acronyms such as "ACL". */
function lowerFirst(text: string): string {
  return /^[A-Z][a-z]/.test(text) ? text[0].toLowerCase() + text.slice(1) : text;
}
