import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { RiskBadge } from './RiskBadge';

afterEach(cleanup);

describe('<RiskBadge>', () => {
  it.each([
    ['low', 'circle', 'Low'],
    ['moderate', 'triangle', 'Moderate'],
    ['elevated', 'diamond', 'Elevated'],
  ] as const)('%s uses the %s shape and the word label', (category, shape, label) => {
    const { container } = render(<RiskBadge category={category} />);
    const badge = container.querySelector('.mg-viz-badge')!;
    expect(badge.getAttribute('data-category')).toBe(category);
    const shapes = badge.querySelectorAll('[data-shape]');
    expect(shapes).toHaveLength(1);
    expect(shapes[0].getAttribute('data-shape')).toBe(shape);
    expect(badge.querySelector('.mg-viz-badge__label')?.textContent).toBe(label);
    expect(screen.getByRole('img', { name: `Risk category: ${label}` })).toBe(badge);
    expect(badge.textContent).toBe(label);
  });

  it('shows a rounded score with screen-reader context', () => {
    const { container } = render(<RiskBadge category="low" score={22.4} size="large" />);
    const badge = container.querySelector('.mg-viz-badge')!;
    expect(badge.classList.contains('mg-viz-badge--large')).toBe(true);
    expect(badge.querySelector('.mg-viz-badge__score')?.textContent).toBe('22');
    expect(badge.getAttribute('aria-label')).toBe('Risk category: Low, score 22 out of 100');
  });

  it('uses a dashed ring and no number when not scored', () => {
    const { container } = render(<RiskBadge status="retake_required" category="low" score={30} />);
    const badge = container.querySelector('.mg-viz-badge')!;
    expect(badge.querySelector('[data-shape]')?.getAttribute('data-shape')).toBe('ring');
    expect(badge.getAttribute('aria-label')).toBe('Risk category: Retake needed');
    expect(badge.textContent).toBe('Retake needed');
  });

  it('defaults to unavailable without a category', () => {
    render(<RiskBadge />);
    expect(screen.getByRole('img', { name: 'Risk category: Unavailable' }).textContent).toBe('Unavailable');
  });
});
