import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AngleReadout } from './AngleReadout';
import { BaselineCompare, buildBaselineRows } from './BaselineCompare';
import { ConfidenceMeter } from './ConfidenceMeter';
import { formatNumber, formatSigned } from './internal/format';
import { niceDomain, niceStep, ticksFor } from './internal/scale';
import { Sparkline, summarizeSparkline } from './Sparkline';
import { buildSymmetry, SymmetryBar } from './SymmetryBar';

afterEach(cleanup);

describe('<ConfidenceMeter>', () => {
  it.each([
    ['high', 3, 'High'],
    ['medium', 2, 'Medium'],
    ['low', 1, 'Low'],
  ] as const)('%s fills %i segments with the word label', (level, filled, word) => {
    const { container } = render(<ConfidenceMeter level={level} value={0.72} />);
    expect(screen.getByRole('img', { name: `Confidence: ${word}, 72%` })).toBeTruthy();
    expect(container.querySelectorAll('.mg-viz-confidence__segment')).toHaveLength(3);
    expect(container.querySelectorAll('.mg-viz-confidence__segment.is-filled')).toHaveLength(filled);
  });

  it('omits the percentage when unknown', () => {
    render(<ConfidenceMeter level="medium" />);
    expect(screen.getByRole('img', { name: 'Confidence: Medium' })).toBeTruthy();
  });
});

describe('<SymmetryBar>', () => {
  const labels = { title: 'Landing load', left: 'Left', right: 'Right' };

  it('describes a distribution and its difference', () => {
    render(<SymmetryBar label="Landing load" left={46} right={54} />);
    expect(
      screen.getByRole('img', { name: 'Landing load: Left 46%, right 54%. 8 percentage points more on the right.' }),
    ).toBeTruthy();
    expect(screen.getByText('8 pts more on the right')).toBeTruthy();
    expect(screen.getByText('L')).toBeTruthy();
    expect(screen.getByText('R')).toBeTruthy();
  });

  it('normalises raw shares and reports an even split', () => {
    expect(buildSymmetry(0.3, 0.3, 'distribution', String, labels).differenceText).toBe('Even split');
    expect(buildSymmetry(1, 3, 'distribution', String, labels).leftText).toBe('25%');
  });

  it('compares two measurements in their unit', () => {
    const fmt = (v: number) => `${formatNumber(v, 1)}°`;
    const model = buildSymmetry(12, 4, 'values', fmt, labels);
    expect(model.differenceText).toBe('8° higher on the left');
    expect(model.leftExtent).toBe(50);
    expect(model.rightExtent).toBeCloseTo(16.667, 2);
    expect(buildSymmetry(5, 5, 'values', fmt, labels).differenceText).toBe('No difference');
  });

  it('labels missing data honestly', () => {
    expect(buildSymmetry(null, 54, 'distribution', String, labels).summary).toBe('Landing load: no data.');
    const partial = buildSymmetry(12, null, 'values', String, labels);
    expect(partial.status).toBe('partial');
    expect(partial.rightText).toBe('No data');
    expect(partial.differenceText).toBe('Not comparable, no data for the right side');
  });
});

describe('<Sparkline>', () => {
  it('summarises values and marks gaps', () => {
    const { container } = render(<Sparkline label="Risk score" values={[52, 48, null, 41, 38]} />);
    expect(screen.getByRole('img', { name: 'Risk score: latest 38, lowest 38, highest 52, 1 value missing.' })).toBeTruthy();
    expect(container.querySelectorAll('.mg-viz-sparkline__line')).toHaveLength(2);
    expect(container.querySelectorAll('.mg-viz-sparkline__gap')).toHaveLength(1);
    expect(container.querySelectorAll('.mg-viz-sparkline__last')).toHaveLength(1);
  });

  it('shows "No data" when empty', () => {
    render(<Sparkline label="Cadence" values={[null, null]} />);
    expect(screen.getByRole('img', { name: 'Cadence: no data.' }).textContent).toBe('No data');
    expect(summarizeSparkline([], 'X', String)).toBe('X: no data.');
  });
});

describe('<BaselineCompare>', () => {
  const items = [
    { id: 'a', label: 'Knee-in angle', side: 'left' as const, baseline: 14.2, current: 9.8, unit: '°', direction: 'improved' as const },
    { id: 'b', label: 'Trunk lean', baseline: 6, current: 9, unit: '°', direction: 'worsened' as const },
    { id: 'c', label: 'Time to stabilise', baseline: 0.62, current: 0.6, formatValue: (v: number) => `${v.toFixed(2)} s`, direction: 'stable' as const },
    { id: 'd', label: 'Squat depth', baseline: null, current: 0.8, unit: ' LL' },
  ];

  it('renders a captioned table with units, signed change and status words with glyphs', () => {
    const { container } = render(<BaselineCompare items={items} baselineLabel="Baseline (5 Jan)" currentLabel="Today" />);
    const table = screen.getByRole('table', { name: /Baseline comparison\. 1 improved, 1 stable, 1 worsened and 1 measurement not comparable\./ });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(5);
    expect(within(rows[1]).getByText('14.2°')).toBeTruthy();
    expect(within(rows[1]).getByText('9.8°')).toBeTruthy();
    expect(within(rows[1]).getByText('−4.4°')).toBeTruthy();
    expect(within(rows[1]).getByText('Improved')).toBeTruthy();
    expect(within(rows[2]).getByText('+3°')).toBeTruthy();
    expect(within(rows[2]).getByText('Worsened')).toBeTruthy();
    expect(within(rows[3]).getByText('Stable')).toBeTruthy();
    expect(within(rows[4]).getByText('No data')).toBeTruthy();
    expect(container.querySelectorAll('[data-glyph]')).toHaveLength(3);
    expect(screen.getByText('Baseline (5 Jan)')).toBeTruthy();
  });

  it('never shows a direction when a value is missing', () => {
    const rows = buildBaselineRows([{ id: 'x', label: 'X', baseline: 1, current: null, direction: 'improved' }]);
    expect(rows[0].direction).toBeNull();
    expect(rows[0].statusText).toBe('Not comparable');
  });

  it('shows an empty message without items', () => {
    render(<BaselineCompare items={[]} />);
    expect(screen.getByText('No baseline to compare with yet')).toBeTruthy();
  });
});

describe('<AngleReadout>', () => {
  it('shows a mono degree value with a side tag', () => {
    const { container } = render(<AngleReadout value={142.4} label="Knee flexion" side="left" note="peak" />);
    expect(container.querySelector('.mg-viz-angle__value')?.textContent).toBe('142°');
    expect(screen.getByRole('img', { name: 'Left knee flexion, peak: 142 degrees' })).toBeTruthy();
    expect(container.querySelector('.mg-viz-side-tag')?.textContent).toBe('L');
    expect(container.querySelector('.mg-viz-angle__glyph')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says "No data" when unavailable', () => {
    const { container } = render(<AngleReadout value={null} label="Trunk lean" />);
    expect(container.querySelector('.mg-viz-angle__value')?.textContent).toBe('No data');
    expect(screen.getByRole('img', { name: 'Trunk lean: no data' })).toBeTruthy();
  });
});

describe('scale and format helpers', () => {
  it('produces nice steps, domains and ticks', () => {
    expect(niceStep(100, 5)).toBe(20);
    expect(niceStep(9, 4)).toBe(2.5);
    expect(niceDomain(3.2, 17.8, 4)).toEqual([0, 20]);
    expect(niceDomain(5, 5)).toEqual([4.4, 5.6]);
    expect(ticksFor([0, 100], 5)).toEqual([0, 20, 40, 60, 80, 100]);
    expect(ticksFor([0, 1], 4)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('formats numbers with a real minus sign', () => {
    expect(formatNumber(-1.25, 1)).toBe('−1.3');
    expect(formatNumber(2.0, 1)).toBe('2');
    expect(formatSigned(3.21)).toBe('+3.2');
    expect(formatSigned(-0.04)).toBe('0');
  });
});
