/**
 * Time-series chart for progress screens: dates on x, one or more series, missing values drawn as breaks with
 * a "No data" marker, optional baseline reference line and subtle category bands. Points are reachable by
 * keyboard (one tab stop, arrow keys move between points) and show a tooltip on focus or hover.
 */
import { useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import './charts.css';
import { cx } from './internal/cx';
import { formatLongDate } from './internal/format';
import { useElementSize } from './internal/hooks';
import { RISK_CATEGORY_META, type ValueBand } from './internal/risk';
import { SvgShape } from './internal/shapes';
import {
  buildTrendModel,
  defaultTrendFormat,
  nearestPoint,
  neighbourInSeries,
  normalizeSeries,
  type InteractivePoint,
  type MarkerShape,
  type SeriesTone,
  type TrendModel,
  type TrendSeries,
} from './trendModel';

export interface TrendChartProps {
  /** Accessible name and (with `showTitle`) visible caption, e.g. "Movement risk score" */
  title: string;
  series: readonly TrendSeries[];
  /** y-value formatting incl. unit, e.g. `(v) => `${Math.round(v)}°`` */
  formatValue?: (value: number) => string;
  /** Full date used in tooltips, the summary and the data table */
  formatDate?: (date: Date) => string;
  /** Short date used on the x axis */
  formatTick?: (date: Date) => string;
  /** Fixed value range, e.g. [0, 100] for scores. Default: fitted to the data. */
  yDomain?: readonly [number, number];
  /** Small axis caption above the y labels, e.g. "Score" or "Degrees" */
  yLabel?: string;
  baseline?: { value: number; label?: string } | null;
  bands?: readonly ValueBand[];
  /** Plot height in px (default 240). Width follows the container. */
  height?: number;
  showTitle?: boolean;
  /** Default: shown when there is more than one series */
  showLegend?: boolean;
  /** Visually hidden data table for screen readers (default true) */
  showTable?: boolean;
  description?: string;
  emptyMessage?: string;
  className?: string;
}

const TOOLTIP_EDGE = 96;

export function TrendChart({
  title,
  series,
  formatValue = defaultTrendFormat,
  formatDate = formatLongDate,
  formatTick,
  yDomain,
  yLabel,
  baseline = null,
  bands,
  height = 240,
  showTitle = false,
  showLegend,
  showTable = true,
  description,
  emptyMessage = 'No data yet',
  className,
}: TrendChartProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [plotRef, size] = useElementSize<HTMLDivElement>(640, height);
  const width = Math.max(260, Math.round(size.width));
  const normalized = useMemo(() => normalizeSeries(series), [series]);
  const model = useMemo(
    () =>
      buildTrendModel({
        title,
        series: normalized,
        width,
        height,
        formatValue,
        formatDate,
        formatTick,
        yDomain,
        baseline,
        bands,
        hasYLabel: !!yLabel,
      }),
    [title, normalized, width, height, formatValue, formatDate, formatTick, yDomain, baseline, bands, yLabel],
  );

  const [focusIndex, setFocusIndex] = useState(0);
  const [focused, setFocused] = useState<number | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  const descId = `${uid}-desc`;
  const helpId = `${uid}-help`;
  const clipId = `${uid}-clip`;
  const legendVisible = showLegend ?? normalized.length > 1;

  if (model.empty) {
    return (
      <figure className={cx('mg-viz mg-viz-trend mg-viz-trend--empty', className)}>
        {showTitle && <figcaption className="mg-viz-title">{title}</figcaption>}
        {description && <p className="mg-viz-desc">{description}</p>}
        <div className="mg-viz-empty" style={{ minHeight: Math.min(height, 180) }}>
          <svg className="mg-viz-empty__glyph" viewBox="0 0 48 24" aria-hidden="true" focusable="false">
            <path d="M2 22h44M2 22V2" />
            <path d="M8 16l8-5 6 3" className="mg-viz-empty__trace" />
            <path d="M30 9l6-4 6 2" className="mg-viz-empty__trace" />
          </svg>
          <p>{emptyMessage}</p>
          <span className="mg-viz-sr">{model.summary}</span>
        </div>
      </figure>
    );
  }

  const points = model.points;
  const safeFocus = Math.min(focusIndex, points.length - 1);
  const tipIndex = hovered ?? focused;
  const tipPoint = tipIndex !== null ? points[tipIndex] : undefined;

  const moveTo = (index: number) => {
    setFocusIndex(index);
    setFocused(index);
    buttons.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const last = points.length - 1;
    let next = -1;
    switch (event.key) {
      case 'ArrowRight':
        next = Math.min(last, safeFocus + 1);
        break;
      case 'ArrowLeft':
        next = Math.max(0, safeFocus - 1);
        break;
      case 'ArrowDown':
        next = neighbourInSeries(points, safeFocus, 1);
        break;
      case 'ArrowUp':
        next = neighbourInSeries(points, safeFocus, -1);
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = last;
        break;
      case 'Escape':
        if (focused !== null || hovered !== null) {
          setFocused(null);
          setHovered(null);
          event.preventDefault();
        }
        return;
      default:
        return;
    }
    event.preventDefault();
    if (next >= 0) moveTo(next);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    if (!(rect.width > 0)) return;
    const x = ((event.clientX - rect.left) * width) / rect.width;
    const y = event.clientY - rect.top;
    const index = nearestPoint(points, x, y);
    setHovered(index >= 0 ? index : null);
  };

  return (
    <figure className={cx('mg-viz mg-viz-trend', className)}>
      {showTitle && <figcaption className="mg-viz-title">{title}</figcaption>}
      {description && (
        <p className="mg-viz-desc" id={descId}>
          {description}
        </p>
      )}
      {legendVisible && <TrendLegend model={model} baselineLabel={baseline?.label ?? 'Baseline'} />}
      <div
        className="mg-viz-trend__plot"
        ref={plotRef}
        style={{ height }}
        onPointerMove={onPointerMove}
        onPointerLeave={() => setHovered(null)}
      >
        <svg
          className="mg-viz-trend__svg"
          role="img"
          aria-label={model.summary}
          aria-describedby={description ? descId : undefined}
          viewBox={`0 0 ${width} ${height}`}
          width="100%"
          height={height}
          preserveAspectRatio="none"
        >
          <defs>
            <clipPath id={clipId}>
              <rect x={model.plot.x - 8} y={model.plot.y - 8} width={model.plot.w + 16} height={model.plot.h + 16} />
            </clipPath>
          </defs>
          <TrendBackdrop model={model} yLabel={yLabel} />
          <g clipPath={`url(#${clipId})`} className="mg-viz-reveal">
            {model.series.map((s) => (
              <g key={s.id} className={cx('mg-viz-trend__series', `mg-viz-tone--${s.tone}`)} data-series={s.id}>
                {s.paths.map((d, i) => (
                  <path key={i} d={d} className={cx('mg-viz-trend__line', s.dashed && 'mg-viz-trend__line--dashed')} />
                ))}
                {s.markers.map((m) => (
                  <SvgShape key={m.t} shape={s.marker} cx={m.x} cy={m.y} r={4} className="mg-viz-trend__marker" />
                ))}
                {s.gaps.map((g) => (
                  <SvgShape
                    key={g.t}
                    shape={s.marker}
                    cx={g.x}
                    cy={model.plot.y + model.plot.h - 7 - g.slot * 12}
                    r={3.6}
                    className="mg-viz-trend__gap-marker"
                  />
                ))}
              </g>
            ))}
          </g>
          {tipPoint && <circle className="mg-viz-trend__active" cx={tipPoint.x} cy={tipPoint.y} r={8.5} />}
        </svg>

        <div
          className="mg-viz-trend__points"
          role="group"
          aria-label={`${title}: data points`}
          aria-describedby={helpId}
          onKeyDown={onKeyDown}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(null);
          }}
        >
          {points.map((p, i) => (
            <button
              key={p.key}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              className="mg-viz-trend__point"
              style={{ left: `${(p.x / width) * 100}%`, top: p.y }}
              tabIndex={i === safeFocus ? 0 : -1}
              aria-label={p.text}
              data-gap={p.value === null ? 'true' : undefined}
              onFocus={() => {
                setFocusIndex(i);
                setFocused(i);
              }}
              onClick={() => moveTo(i)}
            />
          ))}
          <span id={helpId} className="mg-viz-sr">
            Use the arrow keys to move between data points.
          </span>
        </div>

        {tipPoint && <TrendTooltip point={tipPoint} model={model} width={width} />}
      </div>

      {showTable && (
        // Wrapped: tables ignore width/overflow, so hiding the table itself would still widen the page.
        <div className="mg-viz-sr">
          <table>
            <caption>{title}</caption>
            <thead>
              <tr>
                <th scope="col">Date</th>
                {model.series.map((s) => (
                  <th scope="col" key={s.id}>
                    {s.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {model.dates.map((t) => (
                <tr key={t}>
                  <th scope="row">{formatDate(new Date(t))}</th>
                  {model.series.map((s) => {
                    const p = s.points.find((q) => q.t === t);
                    const text = p && p.value !== null ? formatValue(p.value) : 'No data';
                    return <td key={s.id}>{p?.note ? `${text} (${p.note})` : text}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}

function TrendBackdrop({ model, yLabel }: { model: TrendModel; yLabel?: string }) {
  const { plot } = model;
  const bottom = plot.y + plot.h;
  const right = plot.x + plot.w;
  return (
    <g aria-hidden="true">
      {model.bands.map((b, i) => (
        <rect
          key={`band-${i}`}
          x={plot.x}
          y={b.y}
          width={plot.w}
          height={b.h}
          className={cx('mg-viz-trend__band', b.category && `mg-viz-trend__band--${b.category}`)}
        />
      ))}
      {model.yTicks.map((t) => (
        <g key={`y-${t.value}`}>
          <line x1={plot.x} x2={right} y1={t.y} y2={t.y} className="mg-viz-grid" />
          <text x={plot.x - 8} y={t.y} className="mg-viz-axis-label" textAnchor="end" dominantBaseline="middle">
            {t.label}
          </text>
        </g>
      ))}
      {yLabel && (
        <text x={0} y={9} className="mg-viz-axis-caption" dominantBaseline="middle">
          {yLabel}
        </text>
      )}
      <line x1={plot.x} x2={right} y1={bottom} y2={bottom} className="mg-viz-axis" />
      {model.xTicks.map((t) => (
        <g key={`x-${t.x}`}>
          <line x1={t.x} x2={t.x} y1={bottom} y2={bottom + 4} className="mg-viz-axis" />
          <text x={t.x} y={bottom + 17} className="mg-viz-axis-label" textAnchor="middle">
            {t.label}
          </text>
        </g>
      ))}
      {model.gapMarkers.map((g) => (
        <g key={`gap-${g.t}`} className="mg-viz-trend__gap" data-gap-time={g.t}>
          <line x1={g.x} x2={g.x} y1={plot.y} y2={bottom} className="mg-viz-trend__gap-line" />
          {g.showLabel && (
            <text x={g.x} y={plot.y + 10} textAnchor="middle" className="mg-viz-trend__gap-label">
              No data
            </text>
          )}
        </g>
      ))}
      {model.baseline && (
        <g className="mg-viz-trend__baseline">
          <line x1={plot.x} x2={right} y1={model.baseline.y} y2={model.baseline.y} />
          <text x={plot.x + 6} y={model.baseline.y - 5} className="mg-viz-trend__baseline-label">
            {model.baseline.label}
          </text>
        </g>
      )}
      {model.bands.map((b, i) =>
        b.showLabel ? (
          <g key={`band-label-${i}`} className={cx('mg-viz-trend__band-label', b.category && `mg-viz-ink--${b.category}`)}>
            {b.category && (
              <SvgShape
                shape={RISK_CATEGORY_META[b.category].shape}
                cx={right + 12}
                cy={b.labelY}
                r={3.6}
                className={`mg-viz-shape mg-viz-shape--${b.category}`}
              />
            )}
            <text x={right + (b.category ? 21 : 8)} y={b.labelY} dominantBaseline="middle">
              {b.label}
            </text>
          </g>
        ) : null,
      )}
    </g>
  );
}

function TrendTooltip({ point, model, width }: { point: InteractivePoint; model: TrendModel; width: number }) {
  const siblings = model.points.filter((p) => p.t === point.t);
  const align = point.x < TOOLTIP_EDGE ? 'start' : point.x > width - TOOLTIP_EDGE ? 'end' : 'center';
  const below = point.y < 84;
  return (
    <div
      className="mg-viz-tooltip"
      data-align={align}
      data-placement={below ? 'bottom' : 'top'}
      style={{ left: `${(point.x / width) * 100}%`, top: below ? point.y + 14 : point.y - 14 }}
      aria-hidden="true"
    >
      <span className="mg-viz-tooltip__date">{point.dateText}</span>
      {siblings.map((p) => {
        const s = model.series[p.seriesIndex];
        return (
          <span key={p.key} className={cx('mg-viz-tooltip__row', p.key === point.key && 'is-active')}>
            <MarkerKey tone={s.tone} marker={s.marker} hollow={p.value === null} />
            <span className="mg-viz-tooltip__label">{p.seriesLabel}</span>
            <span className="mg-viz-tooltip__value">{p.valueText}</span>
            {p.note && <span className="mg-viz-tooltip__note">{p.note}</span>}
          </span>
        );
      })}
    </div>
  );
}

function TrendLegend({ model, baselineLabel }: { model: TrendModel; baselineLabel: string }) {
  const hasGaps = model.gapMarkers.length > 0;
  return (
    <ul className="mg-viz-legend" aria-label="Legend">
      {model.series.map((s) => (
        <li key={s.id}>
          <svg viewBox="0 0 28 12" className={cx('mg-viz-legend__key', `mg-viz-tone--${s.tone}`)} aria-hidden="true">
            <line x1={1} x2={27} y1={6} y2={6} className={cx('mg-viz-trend__line', s.dashed && 'mg-viz-trend__line--dashed')} />
            <SvgShape shape={s.marker} cx={14} cy={6} r={3.6} className="mg-viz-trend__marker" />
          </svg>
          {s.label}
        </li>
      ))}
      {model.baseline && (
        <li>
          <svg viewBox="0 0 28 12" className="mg-viz-legend__key mg-viz-trend__baseline" aria-hidden="true">
            <line x1={1} x2={27} y1={6} y2={6} />
          </svg>
          {baselineLabel}
        </li>
      )}
      {hasGaps && (
        <li>
          <svg viewBox="0 0 28 12" className="mg-viz-legend__key" aria-hidden="true">
            <line x1={14} x2={14} y1={-2} y2={8} className="mg-viz-trend__gap-line" />
            <circle cx={14} cy={8.5} r={3.2} className="mg-viz-trend__gap-marker mg-viz-trend__gap-marker--neutral" />
          </svg>
          No data
        </li>
      )}
    </ul>
  );
}

/** Small inline swatch: the series' marker shape in its tone (hollow for missing values). */
export function MarkerKey({ tone, marker, hollow = false }: { tone: SeriesTone; marker: MarkerShape; hollow?: boolean }) {
  return (
    <svg viewBox="0 0 12 12" className={cx('mg-viz-marker-key', `mg-viz-tone--${tone}`)} aria-hidden="true" focusable="false">
      <SvgShape
        shape={marker}
        cx={6}
        cy={6}
        r={3.4}
        className={hollow ? 'mg-viz-trend__gap-marker' : 'mg-viz-trend__marker'}
      />
    </svg>
  );
}

export type { TrendPoint, TrendSeries, SeriesTone, MarkerShape } from './trendModel';
