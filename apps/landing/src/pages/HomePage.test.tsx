/** One failing home-page section shows its own fallback; the sections around it keep rendering. */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

// The WebGL hero and the pinned 3D section are covered by their own boundaries; stub them out here.
vi.mock('../hero/Hero', () => ({ default: () => <section id="home">hero</section> }));
vi.mock('../transform/TransformSection', () => ({ default: () => <section id="movement-analysis">transform</section> }));
vi.mock('../sections/Demo', () => ({
  Demo: () => {
    throw new Error('demo failed');
  },
}));

const { default: HomePage } = await import('./HomePage');

describe('HomePage section isolation', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  beforeAll(() => {
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterAll(() => consoleError.mockRestore());

  it('replaces only the failing section, keeping its id for deep links', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <HomePage />
      </MemoryRouter>,
    );
    const demo = document.getElementById('demo')!;
    expect(demo.classList.contains('lp-section-fallback')).toBe(true);
    expect(demo.textContent).toContain('This section could not be displayed.');
    expect(screen.getByRole('heading', { name: 'Frequently asked questions' })).toBeTruthy();
    expect(document.getElementById('privacy')?.classList.contains('lp-section-fallback')).toBe(false);
  });
});
