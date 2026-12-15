/**
 * Baseline vs current comparison per measurement, with units, signed change and an improved / stable /
 * worsened marker (glyph + word, never colour alone). The direction comes from the analysis (which accounts
 * for the minimal detectable change); this component only displays it.
 */
import type { BaselineDirection, Side } from '@moveguard/core';
import './charts.css';
import { cx } from './internal/cx';
import { formatNumber, joinList, plural } from './internal/format';

export interface BaselineCompareItem {
  id: string;
  /** Measurement name, e.g. "Knee-in angle at landing" */
  label: string;
  side?: Side;
  baseline: number | null;
  current: number | null;
  /** From the analysis; omitted or null renders "Not comparable" when values are missing, or no marker */
  direction?: BaselineDirection | null;
  /** Formats one value including its unit, e.g. (v) => `${v.toFixed(1)}°` */
  formatValue?: (value: number) => string;
  /** Unit suffix used when `formatValue` is not given, e.g. "°", "%", " s" */
  unit?: string;
  /** Default: current − baseline */
  delta?: number | null;
}

export interface BaselineCompareProps {
  items: readonly BaselineCompareItem[];
  /** Table caption (default "Baseline comparison") */
  title?: string;
  /** Column header, e.g. "Baseline (3 Mar 2026)" */
  baselineLabel?: string;
  currentLabel?: string;
  showTitle?: boolean;
  description?: string;
  emptyMessage?: string;
  className?: string;
}

export const DIRECTION_LABELS: Readonly<Record<BaselineDirection, string>> = {
  improved: 'Improved',
  stable: 'Stable',
  worsened: 'Worsened',
};

export interface BaselineRowModel {
  id: string;
  label: string;
  side?: Side;
  baselineText: string;
  currentText: string;
  deltaText: string;
  direction: BaselineDirection | null;
  statusText: string;
}

export function buildBaselineRows(items: readonly BaselineCompareItem[]): BaselineRowModel[] {
  return items.map((item) => {
    const fmt = item.formatValue ?? ((v: number) => `${formatNumber(v, 1)}${item.unit ?? ''}`);
    const b = finite(item.baseline);
    const c = finite(item.current);
    const comparable = b !== null && c !== null;
    const delta = finite(item.delta) ?? (comparable ? (c as number) - (b as number) : null);
    let deltaText = 'Not comparable';
    if (delta !== null && comparable) {
      const magnitude = fmt(Math.abs(delta));
      const zero = /^[^1-9]*$/.test(magnitude);
      deltaText = zero ? magnitude : `${delta > 0 ? '+' : '−'}${magnitude}`;
    }
    const direction = comparable ? item.direction ?? null : null;
    return {
      id: item.id,
      label: item.label,
      side: item.side,
      baselineText: b === null ? 'No data' : fmt(b),
      currentText: c === null ? 'No data' : fmt(c),
      deltaText,
      direction,
      statusText: direction ? DIRECTION_LABELS[direction] : comparable ? '' : 'Not comparable',
    };
  });
}

export function summarizeBaseline(rows: readonly BaselineRowModel[]): string {
  const counts: Record<BaselineDirection, number> = { improved: 0, stable: 0, worsened: 0 };
  let notComparable = 0;
  for (const r of rows) {
    if (r.direction) counts[r.direction] += 1;
    else if (r.statusText === 'Not comparable') notComparable += 1;
  }
  const parts: string[] = [];
  if (counts.improved) parts.push(`${counts.improved} improved`);
  if (counts.stable) parts.push(`${counts.stable} stable`);
  if (counts.worsened) parts.push(`${counts.worsened} worsened`);
  if (notComparable) parts.push(`${plural(notComparable, 'measurement', 'measurements')} not comparable`);
  return parts.length ? `${joinList(parts)}.` : `${plural(rows.length, 'measurement', 'measurements')}.`;
}

export function BaselineCompare({
  items,
  title = 'Baseline comparison',
  baselineLabel = 'Baseline',
  currentLabel = 'Current',
  showTitle = true,
  description,
  emptyMessage = 'No baseline to compare with yet',
  className,
}: BaselineCompareProps) {
  if (!items.length) {
    return (
      <figure className={cx('mg-viz mg-viz-baseline is-empty', className)}>
        {showTitle && <figcaption className="mg-viz-title">{title}</figcaption>}
        <div className="mg-viz-empty">
          <p>{emptyMessage}</p>
        </div>
      </figure>
    );
  }
  const rows = buildBaselineRows(items);
  return (
    <div className={cx('mg-viz mg-viz-baseline', className)}>
      {description && <p className="mg-viz-desc">{description}</p>}
      <table className="mg-viz-baseline__table">
        <caption className={showTitle ? 'mg-viz-title mg-viz-baseline__caption' : 'mg-viz-sr'}>
          {title}
          <span className="mg-viz-sr">. {summarizeBaseline(rows)}</span>
        </caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col" className="is-num">
              {baselineLabel}
            </th>
            <th scope="col" className="is-num">
              {currentLabel}
            </th>
            <th scope="col" className="is-num">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-direction={row.direction ?? undefined}>
              <th scope="row" className="mg-viz-baseline__measure">
                {row.side && (
                  <>
                    <span className={`mg-viz-side-tag mg-viz-side-tag--${row.side}`} aria-hidden="true">
                      {row.side === 'left' ? 'L' : 'R'}
                    </span>
                    <span className="mg-viz-sr">{row.side === 'left' ? 'Left: ' : 'Right: '}</span>
                  </>
                )}
                {row.label}
              </th>
              <td className={cx('is-num', row.baselineText === 'No data' && 'is-missing')}>{row.baselineText}</td>
              <td className={cx('is-num', row.currentText === 'No data' && 'is-missing')}>{row.currentText}</td>
              <td className="is-num mg-viz-baseline__change">
                <span className="mg-viz-baseline__change-inner">
                  {row.deltaText !== 'Not comparable' && <span className="mg-viz-baseline__delta">{row.deltaText}</span>}
                  {row.direction ? (
                    <span className={`mg-viz-status mg-viz-status--${row.direction}`}>
                      <DirectionGlyph direction={row.direction} />
                      {row.statusText}
                    </span>
                  ) : row.statusText ? (
                    <span className="mg-viz-status mg-viz-status--none">{row.statusText}</span>
                  ) : null}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Check (improved), dash (stable), cross (worsened): distinct shapes that carry no value direction. */
export function DirectionGlyph({ direction }: { direction: BaselineDirection }) {
  const d =
    direction === 'improved' ? 'M2.5 6.5l2.5 2.5 4.5-5.5' : direction === 'worsened' ? 'M3.25 3.25l5.5 5.5M8.75 3.25l-5.5 5.5' : 'M2.5 6h7';
  return (
    <svg className="mg-viz-status__glyph" viewBox="0 0 12 12" aria-hidden="true" focusable="false" data-glyph={direction}>
      <path d={d} />
    </svg>
  );
}

function finite(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
