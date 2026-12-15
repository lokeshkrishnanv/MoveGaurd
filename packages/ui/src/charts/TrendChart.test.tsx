import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { RISK_SCORE_BANDS } from './internal/risk';
import { TrendChart } from './TrendChart';
import { buildTrendModel, normalizeSeries, splitRuns, summarizeTrend, thinTicks, type TrendSeries } from './trendModel';

afterEach(cleanup);

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const deg = (v: number) => `${Math.round(v)}°`;

const knee: TrendSeries = {
  id: 'left',
  label: 'Left knee',
  tone: 'left',
  points: [
    { date: '2026-01-05', value: 10 },
    { date: '2026-01-19', value: null, note: 'Retake needed' },
    { date: '2026-02-02', value: 12 },
    { date: '2026-02-16', value: 14 },
    { date: '2026-03-02', value: null },
    { date: '2026-03-16', value: 15 },
  ],
};

describe('trend model', () => {
  it('splits series into runs at missing values', () => {
    const [s] = normalizeSeries([knee]);
    const runs = splitRuns(s.points);
    expect(runs.map((r) => r.map((p) => p.value))).toEqual([[10], [12, 14], [15]]);
  });

  it('sorts points, drops unparseable dates and treats NaN as missing', () => {
    const [s] = normalizeSeries([
      {
        id: 'x',
        label: 'X',
        points: [
          { date: '2026-02-01', value: 2 },
          { date: 'not a date', value: 5 },
          { date: new Date('2026-01-01'), value: Number.NaN },
          { date: Date.UTC(2026, 2, 1), value: 3 },
        ],
      },
    ]);
    expect(s.points.map((p) => p.value)).toEqual([null, 2, 3]);
  });

  it('builds lines only for runs of two or more points and one gap marker per missing date', () => {
    const model = buildTrendModel({
      title: 'Knee-in angle',
      series: normalizeSeries([knee]),
      width: 640,
      height: 240,
      formatValue: deg,
      formatDate: isoDate,
    });
    expect(model.series[0].paths).toHaveLength(1);
    expect(model.series[0].markers).toHaveLength(4);
    expect(model.series[0].gaps).toHaveLength(2);
    expect(model.gapMarkers).toHaveLength(2);
    expect(model.points).toHaveLength(6);
    expect(model.points.filter((p) => p.value === null).map((p) => p.text)).toEqual([
      'Left knee, 2026-01-19: No data (Retake needed)',
      'Left knee, 2026-03-02: No data',
    ]);
  });

  it('summarises latest, range and missing dates', () => {
    const text = summarizeTrend(normalizeSeries([knee]), {
      title: 'Knee-in angle',
      formatValue: deg,
      formatDate: isoDate,
      baseline: { value: 11, label: 'Baseline' },
    });
    expect(text).toBe(
      'Knee-in angle, 6 dates from 2026-01-05 to 2026-03-16. Left knee: latest 15° on 2026-03-16, lowest 10°, highest 15°, no data on 2 dates. Baseline: 11°.',
    );
  });

  it('keeps the latest tick and spaces labels apart', () => {
    const ticks = thinTicks(
      [
        { x: 10, label: '1 Jan' },
        { x: 20, label: '2 Jan' },
        { x: 90, label: '9 Jan' },
        { x: 98, label: '10 Jan' },
      ],
      10,
    );
    expect(ticks.map((t) => t.label)).toEqual(['1 Jan', '10 Jan']);
  });

  it('clamps bands to the domain and hides labels of thin bands', () => {
    const model = buildTrendModel({
      title: 'Score',
      series: normalizeSeries([{ id: 's', label: 'Score', points: [{ date: '2026-01-01', value: 40 }, { date: '2026-02-01', value: 30 }] }]),
      width: 600,
      height: 240,
      formatValue: (v) => String(Math.round(v)),
      yDomain: [0, 100],
      bands: RISK_SCORE_BANDS,
    });
    expect(model.bands.map((b) => b.label)).toEqual(['Low', 'Moderate', 'Elevated']);
    expect(model.bands.every((b) => b.h > 0 && b.showLabel)).toBe(true);
  });
});

describe('<TrendChart>', () => {
  it('draws breaks and labelled "No data" markers for missing values', () => {
    const { container } = render(
      <TrendChart title="Knee-in angle" series={[knee]} formatValue={deg} formatDate={isoDate} />,
    );
    expect(container.querySelectorAll('path.mg-viz-trend__line')).toHaveLength(1);
    expect(container.querySelectorAll('.mg-viz-trend__marker')).toHaveLength(4);
    expect(container.querySelectorAll('.mg-viz-trend__gap')).toHaveLength(2);
    expect(container.querySelectorAll('.mg-viz-trend__gap-marker')).toHaveLength(2);
    expect(within(container.querySelector('svg') as unknown as HTMLElement).getAllByText('No data').length).toBeGreaterThanOrEqual(1);
  });

  it('exposes the summary as the accessible name and a data table', () => {
    render(<TrendChart title="Knee-in angle" series={[knee]} formatValue={deg} formatDate={isoDate} />);
    const img = screen.getByRole('img', { name: /^Knee-in angle, 6 dates from 2026-01-05 to 2026-03-16\./ });
    expect(img.getAttribute('aria-label')).toContain('no data on 2 dates');
    const table = screen.getByRole('table', { name: 'Knee-in angle' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(7);
    expect(within(rows[2]).getByText('No data (Retake needed)')).toBeTruthy();
  });

  it('makes every point keyboard reachable with one tab stop', async () => {
    const user = userEvent.setup();
    render(
      <>
        <button type="button">before</button>
        <TrendChart title="Knee-in angle" series={[knee]} formatValue={deg} formatDate={isoDate} />
      </>,
    );
    const group = screen.getByRole('group', { name: 'Knee-in angle: data points' });
    const points = within(group).getAllByRole('button');
    expect(points).toHaveLength(6);
    expect(points.filter((p) => p.tabIndex === 0)).toHaveLength(1);

    await user.click(screen.getByText('before'));
    await user.tab();
    expect(document.activeElement).toBe(points[0]);
    expect(points[0].getAttribute('aria-label')).toBe('Left knee, 2026-01-05: 10°');
    // Tooltip mirrors the focused point.
    expect(document.querySelector('.mg-viz-tooltip')?.textContent).toContain('10°');

    await user.keyboard('{ArrowRight}');
    expect(document.activeElement).toBe(points[1]);
    expect(points[1].getAttribute('aria-label')).toContain('No data');
    await user.keyboard('{End}');
    expect(document.activeElement).toBe(points[5]);
    await user.keyboard('{Home}');
    expect(document.activeElement).toBe(points[0]);
    await user.keyboard('{Escape}');
    expect(document.querySelector('.mg-viz-tooltip')).toBeNull();
  });

  it('moves between series at the same date with up and down', async () => {
    const user = userEvent.setup();
    const right: TrendSeries = {
      id: 'right',
      label: 'Right knee',
      tone: 'right',
      points: knee.points.map((p) => ({ date: p.date, value: p.value === null ? 6 : p.value - 4 })),
    };
    render(<TrendChart title="Knee-in angle" series={[knee, right]} formatValue={deg} formatDate={isoDate} />);
    const points = within(screen.getByRole('group', { name: 'Knee-in angle: data points' })).getAllByRole('button');
    expect(points).toHaveLength(12);
    points[0].focus();
    await user.keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Right knee, 2026-01-05: 6°');
    await user.keyboard('{ArrowUp}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Left knee, 2026-01-05: 10°');
    expect(screen.getByRole('list', { name: 'Legend' })).toBeTruthy();
  });

  it('draws the baseline and category bands with text labels', () => {
    const { container } = render(
      <TrendChart
        title="Movement risk score"
        series={[{ id: 's', label: 'Score', points: [{ date: '2026-01-01', value: 52 }, { date: '2026-02-01', value: 38 }] }]}
        yDomain={[0, 100]}
        bands={RISK_SCORE_BANDS}
        baseline={{ value: 52, label: 'Baseline' }}
        formatValue={(v) => String(Math.round(v))}
      />,
    );
    const svg = container.querySelector('svg')!;
    const inSvg = within(svg as unknown as HTMLElement);
    expect(inSvg.getByText('Baseline 52')).toBeTruthy();
    for (const label of ['Low', 'Moderate', 'Elevated']) expect(inSvg.getByText(label)).toBeTruthy();
    expect(svg.querySelectorAll('[data-shape]').length).toBeGreaterThanOrEqual(5);
  });

  it('shows a clear empty state when there is no data', () => {
    render(
      <TrendChart
        title="Trunk lean"
        series={[{ id: 'a', label: 'Trunk lean', points: [{ date: '2026-01-01', value: null }] }]}
        emptyMessage="No measurements yet"
      />,
    );
    expect(screen.getByText('No measurements yet')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('group')).toBeNull();
  });
});
