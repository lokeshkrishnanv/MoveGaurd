import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { riskSourceLabel } from './internal/risk';
import { ScoreDial } from './ScoreDial';

afterEach(cleanup);

describe('<ScoreDial>', () => {
  it('renders no number in the retake state, with a dashed ring and the label', () => {
    const { container } = render(<ScoreDial status="retake_required" source="heuristic-dev" score={42} category="moderate" />);
    expect(container.textContent).not.toMatch(/\d/);
    expect(container.querySelector('.mg-viz-dial__value')).toBeNull();
    expect(container.querySelector('.mg-viz-dial__track-dashed')).not.toBeNull();
    expect(container.querySelector('[data-shape="ring"]')).not.toBeNull();
    expect(screen.getByText('Retake needed')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Movement risk score: not scored. Retake needed.' })).toBeTruthy();
    expect(screen.getByText('Development heuristic (not validated)')).toBeTruthy();
  });

  it('renders the unavailable state without a number', () => {
    const { container } = render(<ScoreDial status="unavailable" />);
    expect(container.textContent).not.toMatch(/\d/);
    expect(screen.getByText('Unavailable')).toBeTruthy();
  });

  it('falls back to unavailable when a scored dial has no valid score', () => {
    const { container } = render(<ScoreDial status="scored" category="low" score={Number.NaN} />);
    expect(container.textContent).not.toMatch(/\d/);
    expect(screen.getByText('Unavailable')).toBeTruthy();
  });

  it('shows the score with the category shape, label and model source', () => {
    const { container } = render(<ScoreDial score={41.6} category="moderate" source="model" modelVersion="1.2" />);
    expect(container.querySelector('.mg-viz-dial__value')?.textContent).toBe('42');
    expect(screen.getByText('Moderate')).toBeTruthy();
    expect(container.querySelector('.mg-viz-dial__category [data-shape="triangle"]')).not.toBeNull();
    expect(screen.getByRole('img', { name: 'Movement risk score: 42 out of 100, Moderate.' })).toBeTruthy();
    expect(screen.getByText('Trained model v1.2')).toBeTruthy();
  });

  it('clamps out-of-range scores', () => {
    const { container } = render(<ScoreDial score={140} category="elevated" />);
    expect(container.querySelector('.mg-viz-dial__value')?.textContent).toBe('100');
  });
});

describe('riskSourceLabel', () => {
  it('labels heuristic and model sources', () => {
    expect(riskSourceLabel('heuristic-dev')).toBe('Development heuristic (not validated)');
    expect(riskSourceLabel('model', '2.0.1')).toBe('Trained model v2.0.1');
    expect(riskSourceLabel('model', 'v3')).toBe('Trained model v3');
    expect(riskSourceLabel('model', null)).toBe('Trained model');
  });
});
