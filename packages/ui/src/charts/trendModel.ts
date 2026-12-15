/**
 * Pure layout model for <TrendChart>: normalises series, splits them into runs at missing values,
 * computes scales, ticks, gap markers, bands and the accessible text summary. No React, no DOM.
 */
import type { RiskCategory } from '@moveguard/core';
import { formatLongDate, formatNumber, plural, toTime, type DateInput } from './internal/format';
import type { GlyphShape, ValueBand } from './internal/risk';
import { clamp, linearScale, niceDomain, ticksFor, type Domain } from './internal/scale';

export type SeriesTone = 'primary' | 'secondary' | 'tertiary' | 'left' | 'right';
export type MarkerShape = Exclude<GlyphShape, 'ring'>;

export interface TrendPoint {
  /** Date of the measurement: Date, ISO string or epoch milliseconds */
  date: DateInput;
  /** null = no measurement for this date; drawn as a break with a "No data" marker */
  value: number | null;
  /** Optional context shown in the tooltip and table, e.g. "Retake needed" */
  note?: string;
}

export interface TrendSeries {
  id: string;
  label: string;
  points: readonly TrendPoint[];
  /** Colour role. Defaults by position: primary, secondary, tertiary. Use left/right for body sides. */
  tone?: SeriesTone;
  /** Marker shape, so series never differ by colour alone. Defaults by position. */
  marker?: MarkerShape;
  dashed?: boolean;
}

export interface NormalizedPoint {
  t: number;
  value: number | null;
  note?: string;
}

export interface NormalizedSeries {
  id: string;
  label: string;
  tone: SeriesTone;
  marker: MarkerShape;
  dashed: boolean;
  points: NormalizedPoint[];
}

const DEFAULT_TONES: readonly SeriesTone[] = ['primary', 'secondary', 'tertiary'];
const DEFAULT_MARKERS: readonly MarkerShape[] = ['circle', 'square', 'diamond', 'triangle'];

/** Parses dates, drops unparseable ones, turns non-finite values into gaps and sorts by time. */
export function normalizeSeries(series: readonly TrendSeries[]): NormalizedSeries[] {
  return series.map((s, i) => {
    const points: NormalizedPoint[] = [];
    for (const p of s.points) {
      const t = toTime(p.date);
      if (!Number.isFinite(t)) continue;
      const value = typeof p.value === 'number' && Number.isFinite(p.value) ? p.value : null;
      points.push(p.note ? { t, value, note: p.note } : { t, value });
    }
    points.sort((a, b) => a.t - b.t);
    return {
      id: s.id,
      label: s.label,
      tone: s.tone ?? DEFAULT_TONES[i % DEFAULT_TONES.length],
      marker: s.marker ?? DEFAULT_MARKERS[i % DEFAULT_MARKERS.length],
      dashed: s.dashed ?? false,
      points,
    };
  });
}

/** Contiguous runs of measured points. A missing value ends a run, so lines break across gaps. */
export function splitRuns(points: readonly NormalizedPoint[]): NormalizedPoint[][] {
  const runs: NormalizedPoint[][] = [];
  let current: NormalizedPoint[] = [];
  for (const p of points) {
    if (p.value === null) {
      if (current.length) runs.push(current);
      current = [];
    } else {
      current.push(p);
    }
  }
  if (current.length) runs.push(current);
  return runs;
}

export interface TrendSummaryOptions {
  title: string;
  formatValue: (value: number) => string;
  formatDate?: (date: Date) => string;
  baseline?: { value: number; label?: string } | null;
}

/** Plain-language summary used as the chart's accessible name. */
export function summarizeTrend(series: readonly NormalizedSeries[], options: TrendSummaryOptions): string {
  const { title, formatValue, baseline } = options;
  const fmtDate = options.formatDate ?? formatLongDate;
  const dates = uniqueTimes(series);
  const hasValue = series.some((s) => s.points.some((p) => p.value !== null));
  if (!dates.length || !hasValue) return `${title}: no data yet.`;

  const parts: string[] = [];
  parts.push(
    dates.length === 1
      ? `${title}, 1 date: ${fmtDate(new Date(dates[0]))}.`
      : `${title}, ${dates.length} dates from ${fmtDate(new Date(dates[0]))} to ${fmtDate(new Date(dates[dates.length - 1]))}.`,
  );
  for (const s of series) {
    const measured = s.points.filter((p) => p.value !== null) as (NormalizedPoint & { value: number })[];
    const missing = s.points.length - measured.length;
    if (!measured.length) {
      parts.push(`${s.label}: no data.`);
      continue;
    }
    const latest = measured[measured.length - 1];
    let text = `${s.label}: latest ${formatValue(latest.value)} on ${fmtDate(new Date(latest.t))}`;
    if (measured.length > 1) {
      let lo = measured[0].value;
      let hi = measured[0].value;
      for (const p of measured) {
        if (p.value < lo) lo = p.value;
        if (p.value > hi) hi = p.value;
      }
      text += `, lowest ${formatValue(lo)}, highest ${formatValue(hi)}`;
    }
    if (missing > 0) text += `, no data on ${plural(missing, 'date', 'dates')}`;
    parts.push(`${text}.`);
  }
  if (baseline && Number.isFinite(baseline.value)) {
    parts.push(`${baseline.label ?? 'Baseline'}: ${formatValue(baseline.value)}.`);
  }
  return parts.join(' ');
}

export function uniqueTimes(series: readonly NormalizedSeries[]): number[] {
  const set = new Set<number>();
  for (const s of series) for (const p of s.points) set.add(p.t);
  return [...set].sort((a, b) => a - b);
}

// ───────────────────────────── Layout ─────────────────────────────

export interface TrendModelInput {
  /** Chart title; starts the accessible summary */
  title: string;
  series: readonly NormalizedSeries[];
  width: number;
  height: number;
  formatValue: (value: number) => string;
  /** Long date (tooltips, summary). Default: "3 Mar 2026" in the user's locale. */
  formatDate?: (date: Date) => string;
  /** Axis tick date. Default: "3 Mar" (or with a 2-digit year when the range crosses years). */
  formatTick?: (date: Date) => string;
  yDomain?: Domain;
  baseline?: { value: number; label?: string } | null;
  bands?: readonly ValueBand[];
  /** Reserve room above the plot for a y-axis caption */
  hasYLabel?: boolean;
}

export interface PlotRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TrendMarker {
  x: number;
  y: number;
  t: number;
  value: number;
}

export interface TrendGap {
  x: number;
  t: number;
  /** stacking slot from the bottom when several series miss the same date */
  slot: number;
}

export interface TrendModelSeries extends NormalizedSeries {
  paths: string[];
  markers: TrendMarker[];
  gaps: TrendGap[];
}

export interface TrendGapMarker {
  x: number;
  t: number;
  showLabel: boolean;
  seriesLabels: string[];
}

export interface TrendBandModel {
  y: number;
  h: number;
  label: string;
  category?: RiskCategory;
  labelY: number;
  showLabel: boolean;
}

export interface InteractivePoint {
  key: string;
  seriesIndex: number;
  seriesLabel: string;
  t: number;
  value: number | null;
  x: number;
  y: number;
  dateText: string;
  valueText: string;
  note?: string;
  /** Full accessible label, e.g. "Left knee, 3 Mar 2026: 12°" */
  text: string;
}

export interface TrendModel {
  empty: boolean;
  width: number;
  height: number;
  plot: PlotRect;
  yTicks: { y: number; label: string; value: number }[];
  xTicks: { x: number; label: string }[];
  series: TrendModelSeries[];
  gapMarkers: TrendGapMarker[];
  bands: TrendBandModel[];
  baseline: { y: number; label: string } | null;
  points: InteractivePoint[];
  summary: string;
  /** unique dates (epoch ms) in ascending order, for the data table */
  dates: number[];
}

const MONO_CHAR_PX = 6.7; // ≈ 0.6em at the 11px axis font
const AXIS_FONT_GAP = 10;
const X_INSET = 14;
const GAP_SLOT_PX = 12;

function textWidth(text: string): number {
  return text.length * MONO_CHAR_PX;
}

export function buildTrendModel(input: TrendModelInput): TrendModel {
  const { series, width, height, formatValue, baseline, bands = [] } = input;
  const fmtDate = input.formatDate ?? formatLongDate;
  const dates = uniqueTimes(series);
  const values: number[] = [];
  for (const s of series) for (const p of s.points) if (p.value !== null) values.push(p.value);
  const summary = summarizeTrend(series, { title: input.title, formatValue, formatDate: fmtDate, baseline });

  const empty = values.length === 0;
  const base: TrendModel = {
    empty,
    width,
    height,
    plot: { x: 0, y: 0, w: width, h: height },
    yTicks: [],
    xTicks: [],
    series: [],
    gapMarkers: [],
    bands: [],
    baseline: null,
    points: [],
    summary,
    dates,
  };
  if (empty) return base;

  // ── y domain ──
  const top = input.hasYLabel ? 30 : 14;
  const bottom = 30;
  const plotH = Math.max(40, height - top - bottom);
  const tickTarget = Math.max(2, Math.min(6, Math.floor(plotH / 44)));
  let yDomain: Domain;
  if (input.yDomain && input.yDomain[1] > input.yDomain[0]) {
    yDomain = input.yDomain;
  } else {
    let lo = Math.min(...values);
    let hi = Math.max(...values);
    if (baseline && Number.isFinite(baseline.value)) {
      lo = Math.min(lo, baseline.value);
      hi = Math.max(hi, baseline.value);
    }
    const pad = (hi - lo) * 0.08;
    yDomain = niceDomain(lo - pad, hi + pad, tickTarget);
  }
  const yTickValues = ticksFor(yDomain, tickTarget);
  const yTickLabels = yTickValues.map((v) => formatValue(v));

  // ── margins ──
  const left = Math.ceil(Math.max(...yTickLabels.map(textWidth), 12) + AXIS_FONT_GAP + 6);
  const bandLabelWidth = bands.length ? Math.max(...bands.map((b) => textWidth(b.label))) + 30 : 0;
  const right = bands.length ? Math.ceil(bandLabelWidth) : 14;
  const plot: PlotRect = { x: left, y: top, w: Math.max(40, width - left - right), h: plotH };

  const xDomain: Domain = [dates[0], dates[dates.length - 1]];
  const xs = linearScale(xDomain, [plot.x + X_INSET, plot.x + plot.w - X_INSET]);
  const ys = linearScale(yDomain, [plot.y + plot.h, plot.y]);
  const yClamped = (v: number) => clamp(ys(v), plot.y - 6, plot.y + plot.h + 6);
  const bottomY = plot.y + plot.h;

  // ── ticks ──
  const yTicks = yTickValues.map((value, i) => ({ y: ys(value), label: yTickLabels[i], value }));
  const crossesYears =
    new Date(dates[0]).getFullYear() !== new Date(dates[dates.length - 1]).getFullYear();
  const fmtTick = input.formatTick ?? (crossesYears ? shortDateWithYear : shortDate);
  const xTicks = thinTicks(
    dates.map((t) => ({ x: xs(t), label: fmtTick(new Date(t)) })),
    10,
  );

  // ── series ──
  const modelSeries: TrendModelSeries[] = [];
  const gapsByTime = new Map<number, string[]>();
  series.forEach((s) => {
    const paths: string[] = [];
    for (const run of splitRuns(s.points)) {
      if (run.length < 2) continue;
      paths.push(run.map((p, i) => `${i ? 'L' : 'M'}${r2(xs(p.t))} ${r2(yClamped(p.value as number))}`).join(' '));
    }
    const markers: TrendMarker[] = [];
    const gaps: TrendGap[] = [];
    for (const p of s.points) {
      if (p.value === null) {
        const labels = gapsByTime.get(p.t) ?? [];
        gaps.push({ x: xs(p.t), t: p.t, slot: labels.length });
        labels.push(s.label);
        gapsByTime.set(p.t, labels);
      } else {
        markers.push({ x: xs(p.t), y: yClamped(p.value), t: p.t, value: p.value });
      }
    }
    modelSeries.push({ ...s, paths, markers, gaps });
  });

  const gapMarkers: TrendGapMarker[] = [];
  let lastLabelX = -Infinity;
  for (const t of [...gapsByTime.keys()].sort((a, b) => a - b)) {
    const x = xs(t);
    const showLabel = x - lastLabelX >= 56;
    if (showLabel) lastLabelX = x;
    gapMarkers.push({ x, t, showLabel, seriesLabels: gapsByTime.get(t) ?? [] });
  }

  // ── bands ──
  const bandModels: TrendBandModel[] = [];
  for (const b of bands) {
    const lo = Math.max(Math.min(b.from, b.to), yDomain[0]);
    const hi = Math.min(Math.max(b.from, b.to), yDomain[1]);
    if (!(hi > lo)) continue;
    const y = ys(hi);
    const h = ys(lo) - y;
    bandModels.push({ y, h, label: b.label, category: b.category, labelY: y + h / 2, showLabel: h >= 13 });
  }

  // ── baseline ──
  let baselineModel: TrendModel['baseline'] = null;
  if (baseline && Number.isFinite(baseline.value) && baseline.value >= yDomain[0] && baseline.value <= yDomain[1]) {
    baselineModel = { y: ys(baseline.value), label: `${baseline.label ?? 'Baseline'} ${formatValue(baseline.value)}` };
  }

  // ── interactive points (time order, then series order) ──
  const points: InteractivePoint[] = [];
  series.forEach((s, seriesIndex) => {
    for (const p of s.points) {
      const dateText = fmtDate(new Date(p.t));
      const valueText = p.value === null ? 'No data' : formatValue(p.value);
      const gap = p.value === null ? modelSeries[seriesIndex].gaps.find((g) => g.t === p.t) : undefined;
      points.push({
        key: `${s.id}:${p.t}`,
        seriesIndex,
        seriesLabel: s.label,
        t: p.t,
        value: p.value,
        x: xs(p.t),
        y: p.value === null ? bottomY - 7 - (gap?.slot ?? 0) * GAP_SLOT_PX : yClamped(p.value),
        dateText,
        valueText,
        note: p.note,
        text: `${s.label}, ${dateText}: ${valueText}${p.note ? ` (${p.note})` : ''}`,
      });
    }
  });
  points.sort((a, b) => a.t - b.t || a.seriesIndex - b.seriesIndex);

  return {
    ...base,
    plot,
    yTicks,
    xTicks,
    series: modelSeries,
    gapMarkers,
    bands: bandModels,
    baseline: baselineModel,
    points,
  };
}

/** Keeps tick labels at least `gap` px apart; always keeps the last tick (latest date). */
export function thinTicks(ticks: readonly { x: number; label: string }[], gap: number): { x: number; label: string }[] {
  const kept: { x: number; label: string; w: number }[] = [];
  for (const tick of ticks) {
    const w = textWidth(tick.label);
    const prev = kept[kept.length - 1];
    if (!prev || tick.x - w / 2 >= prev.x + prev.w / 2 + gap) kept.push({ ...tick, w });
  }
  const last = ticks[ticks.length - 1];
  if (last && kept[kept.length - 1]?.x !== last.x) {
    const w = textWidth(last.label);
    while (kept.length && last.x - w / 2 < kept[kept.length - 1].x + kept[kept.length - 1].w / 2 + gap) kept.pop();
    kept.push({ ...last, w });
  }
  return kept.map(({ x, label }) => ({ x, label }));
}

/** Index of the next point when moving between series at the same date (Up/Down keys), or -1. */
export function neighbourInSeries(points: readonly InteractivePoint[], index: number, direction: 1 | -1): number {
  // Points are sorted by time, then series, so the adjacent point at the same time is the neighbouring series.
  const current = points[index];
  const next = points[index + direction];
  return current && next && next.t === current.t ? index + direction : -1;
}

/** Nearest point to a pointer position (x first, then y), within `maxDistance` px horizontally. */
export function nearestPoint(points: readonly InteractivePoint[], x: number, y: number, maxDistance = 40): number {
  let best = -1;
  let bestScore = Infinity;
  for (let i = 0; i < points.length; i++) {
    const dx = Math.abs(points[i].x - x);
    if (dx > maxDistance) continue;
    const score = dx * 4 + Math.abs(points[i].y - y);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

export function defaultTrendFormat(value: number): string {
  return formatNumber(value, 1);
}

function shortDate(d: Date): string {
  return shortFormatter.format(d);
}

function shortDateWithYear(d: Date): string {
  return shortYearFormatter.format(d);
}

const shortFormatter = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
const shortYearFormatter = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: '2-digit' });

function r2(v: number): number {
  return Math.round(v * 100) / 100;
}
