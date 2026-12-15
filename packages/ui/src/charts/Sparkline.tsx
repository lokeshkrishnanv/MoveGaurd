/**
 * Word-sized trend line. Missing values break the line and leave a small dashed tick on the baseline.
 * Accessible name summarises latest, lowest and highest values.
 */
import './charts.css';
import { cx } from './internal/cx';
import { formatNumber, plural } from './internal/format';
import { linearScale, type Domain } from './internal/scale';
import type { SeriesTone } from './trendModel';

export interface SparklineProps {
  values: readonly (number | null)[];
  /** Accessible summary prefix, e.g. "Risk score, last 6 assessments" */
  label: string;
  formatValue?: (value: number) => string;
  width?: number;
  height?: number;
  /** Fixed value range; default fitted to the data */
  domain?: readonly [number, number];
  tone?: SeriesTone;
  /** Dot on the latest value (default true) */
  showLast?: boolean;
  className?: string;
}

export function summarizeSparkline(
  values: readonly (number | null)[],
  label: string,
  formatValue: (value: number) => string,
): string {
  const measured = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (!measured.length) return `${label}: no data.`;
  const missing = values.length - measured.length;
  let text = `${label}: latest ${formatValue(measured[measured.length - 1])}`;
  if (measured.length > 1) {
    text += `, lowest ${formatValue(Math.min(...measured))}, highest ${formatValue(Math.max(...measured))}`;
  }
  if (missing > 0) text += `, ${plural(missing, 'value', 'values')} missing`;
  return `${text}.`;
}

export function Sparkline({
  values,
  label,
  formatValue = (v) => formatNumber(v, 1),
  width = 96,
  height = 28,
  domain,
  tone = 'primary',
  showLast = true,
  className,
}: SparklineProps) {
  const summary = summarizeSparkline(values, label, formatValue);
  const clean = values.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null));
  const measured = clean.filter((v): v is number => v !== null);
  const pad = 3;

  if (!measured.length) {
    return (
      <span className={cx('mg-viz mg-viz-sparkline is-empty', className)} role="img" aria-label={summary}>
        <span className="mg-viz-sparkline__empty">No data</span>
      </span>
    );
  }

  let yDomain: Domain;
  if (domain && domain[1] > domain[0]) {
    yDomain = domain;
  } else {
    const lo = Math.min(...measured);
    const hi = Math.max(...measured);
    yDomain = lo === hi ? [lo - 1, hi + 1] : [lo, hi];
  }
  const xs = linearScale([0, Math.max(1, clean.length - 1)], [pad, width - pad]);
  const ys = linearScale(yDomain, [height - pad, pad]);

  const runs: { x: number; y: number }[][] = [];
  let run: { x: number; y: number }[] = [];
  clean.forEach((v, i) => {
    if (v === null) {
      if (run.length) runs.push(run);
      run = [];
      return;
    }
    run.push({ x: round(xs(i)), y: round(ys(v)) });
  });
  if (run.length) runs.push(run);

  let lastIndex = -1;
  for (let i = clean.length - 1; i >= 0; i--) {
    if (clean[i] !== null) {
      lastIndex = i;
      break;
    }
  }

  return (
    <svg
      className={cx('mg-viz mg-viz-sparkline', `mg-viz-tone--${tone}`, className)}
      role="img"
      aria-label={summary}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
    >
      {runs.map((points, i) =>
        points.length > 1 ? (
          <path
            key={i}
            d={points.map((p, j) => `${j ? 'L' : 'M'}${p.x} ${p.y}`).join(' ')}
            className="mg-viz-sparkline__line"
          />
        ) : (
          <circle key={i} cx={points[0].x} cy={points[0].y} r={1.6} className="mg-viz-sparkline__dot" />
        ),
      )}
      {clean.map((v, i) =>
        v === null ? (
          <line key={`gap-${i}`} x1={xs(i)} x2={xs(i)} y1={height - 1} y2={height - 6} className="mg-viz-sparkline__gap" />
        ) : null,
      )}
      {showLast && lastIndex >= 0 && (
        <circle cx={xs(lastIndex)} cy={ys(clean[lastIndex] as number)} r={2.6} className="mg-viz-sparkline__last" />
      )}
    </svg>
  );
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}
