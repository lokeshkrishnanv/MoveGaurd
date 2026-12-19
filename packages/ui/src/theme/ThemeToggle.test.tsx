import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DOT_COUNT, getDotPlan, moonPoints, solveAssignment, sunPoints, sunrisePoints } from './dotPlan';
import { THEME_COLORS, THEME_STORAGE_KEY, setTheme } from './theme';
import { ThemeToggle } from './ThemeToggle';
import { ThemeToggleArt } from './ThemeToggleArt';
import { createThemeToggleMotion } from './themeToggleMotion';
import { THEME_TOGGLE_DURATION } from './themeToggleTokens';

const root = document.documentElement;
const originalMatchMedia = window.matchMedia;

/** jsdom has no matchMedia: install one that answers `reduce` for the reduced-motion query. */
function stubMatchMedia(reduce: boolean) {
  window.matchMedia = vi.fn((query: string) => ({
    matches: query.includes('prefers-reduced-motion') ? reduce : false,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => false),
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  localStorage.clear();
  root.setAttribute('data-theme', 'light');
});

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
  root.removeAttribute('data-theme');
  root.style.colorScheme = '';
});

describe('<ThemeToggle>', () => {
  it('is a button with role="switch", named "Dark theme", checked when the page is dark', () => {
    render(<ThemeToggle />);
    const toggle = screen.getByRole('switch', { name: 'Dark theme' });
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.getAttribute('type')).toBe('button');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    act(() => setTheme('dark', { animate: false }));
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(toggle.getAttribute('data-state')).toBe('dark');
  });

  it('toggles with a click, Space and Enter, and persists every choice', async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);
    const toggle = screen.getByRole('switch', { name: 'Dark theme' });

    await user.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(root.style.colorScheme).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');

    toggle.focus();
    await user.keyboard(' ');
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');

    await user.keyboard('{Enter}');
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(root.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('restores the stored theme on a new visit', () => {
    root.removeAttribute('data-theme');
    localStorage.setItem(THEME_STORAGE_KEY, 'dark');
    render(<ThemeToggle />);
    expect(screen.getByRole('switch', { name: 'Dark theme' }).getAttribute('aria-checked')).toBe('true');
  });

  it('keeps every toggle on the page in sync and reports only its own changes', async () => {
    const user = userEvent.setup();
    const first = vi.fn();
    const second = vi.fn();
    render(
      <>
        <ThemeToggle onThemeChange={first} />
        <ThemeToggle onThemeChange={second} label="Dark theme (footer)" />
      </>,
    );
    await user.click(screen.getByRole('switch', { name: 'Dark theme' }));
    expect(screen.getByRole('switch', { name: 'Dark theme (footer)' }).getAttribute('aria-checked')).toBe('true');
    expect(first).toHaveBeenCalledWith('dark');
    expect(second).not.toHaveBeenCalled();
  });

  it('follows changes made in another tab', () => {
    render(<ThemeToggle />);
    act(() => {
      localStorage.setItem(THEME_STORAGE_KEY, 'dark');
      window.dispatchEvent(new StorageEvent('storage', { key: THEME_STORAGE_KEY, newValue: 'dark' }));
    });
    expect(screen.getByRole('switch', { name: 'Dark theme' }).getAttribute('aria-checked')).toBe('true');
  });

  it('points the browser UI colour (meta theme-color) at the active theme on every toggle', async () => {
    // index.html carries one theme-color meta per system scheme; both must follow the chosen theme.
    const metas = (['light', 'dark'] as const).map((scheme) => {
      const meta = document.createElement('meta');
      meta.name = 'theme-color';
      meta.media = `(prefers-color-scheme: ${scheme})`;
      meta.content = THEME_COLORS[scheme];
      document.head.appendChild(meta);
      return meta;
    });
    try {
      const user = userEvent.setup();
      render(<ThemeToggle />);
      const toggle = screen.getByRole('switch', { name: 'Dark theme' });
      await user.click(toggle);
      expect(metas.map((m) => m.content)).toEqual([THEME_COLORS.dark, THEME_COLORS.dark]);
      await user.click(toggle);
      expect(metas.map((m) => m.content)).toEqual([THEME_COLORS.light, THEME_COLORS.light]);
      expect(THEME_COLORS).toEqual({ light: '#fbf8f2', dark: '#161513' });
    } finally {
      metas.forEach((m) => m.remove());
    }
  });

  it('draws a 40 to 60 dot matrix of real elements, hidden from assistive technology', () => {
    const { container } = render(<ThemeToggle size="lg" />);
    const toggle = screen.getByRole('switch');
    const dots = container.querySelectorAll('[data-tt="dot"]');
    expect(dots).toHaveLength(DOT_COUNT);
    expect(DOT_COUNT).toBeGreaterThanOrEqual(40);
    expect(DOT_COUNT).toBeLessThanOrEqual(60);
    expect(container.querySelector('[data-tt="track"]')?.getAttribute('aria-hidden')).toBe('true');
    expect(toggle.textContent).toBe('');
    expect(toggle.style.getPropertyValue('--mg-tt-h')).toBe('40px');
  });

  it('switches instantly (no timeline) under reduced motion', async () => {
    stubMatchMedia(true);
    const user = userEvent.setup();
    render(<ThemeToggle />);
    const toggle = screen.getByRole('switch');
    await user.click(toggle);
    expect(toggle.getAttribute('data-state')).toBe('dark');
    // No inline animation values were written over the CSS rest state.
    expect((toggle.querySelector('[data-tt="thumb"]') as HTMLElement).style.transform).toBe('');
  });
});

describe('theme toggle motion', () => {
  function mountArt(): HTMLElement {
    const { container } = render(
      <span className="mg-theme-toggle" data-state="dark">
        <ThemeToggleArt />
      </span>,
    );
    return container.firstElementChild as HTMLElement;
  }

  it('builds one 620 ms timeline that plays forward and reverses from where it is', () => {
    stubMatchMedia(false);
    const art = mountArt();
    const thumb = art.querySelector('[data-tt="thumb"]') as HTMLElement;
    const motion = createThemeToggleMotion(art, true);
    const tl = motion.timeline;
    expect(tl).not.toBeNull();
    expect(tl!.duration).toBe(THEME_TOGGLE_DURATION);
    expect(tl!.paused).toBe(true);

    motion.setDark(false);
    expect(tl!.paused).toBe(false);
    expect(tl!.reversed).toBe(false);

    tl!.seek(250); // mid-flight
    const midFlight = thumb.style.transform;
    expect(midFlight).toContain('translateX');
    motion.setDark(true);
    expect(tl!.reversed).toBe(true);
    // anime.js mirrors the clock when the direction flips; the rendered state does not move (no jump).
    expect(tl!.currentTime).toBe(THEME_TOGGLE_DURATION - 250);
    expect(thumb.style.transform).toBe(midFlight);

    motion.revert();
    expect(motion.timeline).toBeNull();
  });

  it('starts at the light end when created in the light state', () => {
    stubMatchMedia(false);
    const motion = createThemeToggleMotion(mountArt(), false);
    expect(motion.timeline!.currentTime).toBe(THEME_TOGGLE_DURATION);
    motion.revert();
  });

  it('creates no timeline without matchMedia or with reduced motion', () => {
    stubMatchMedia(true);
    const reduced = createThemeToggleMotion(mountArt(), true);
    expect(reduced.timeline).toBeNull();
    expect(() => reduced.setDark(false)).not.toThrow();
    reduced.revert();
  });
});

describe('dot plan', () => {
  it('has the same number of dots in the moon, sunrise and sun patterns', () => {
    expect(moonPoints()).toHaveLength(DOT_COUNT);
    expect(sunrisePoints()).toHaveLength(DOT_COUNT);
    expect(sunPoints()).toHaveLength(DOT_COUNT);
  });

  it('keeps every pose inside the thumb with sane scale and opacity', () => {
    const plan = getDotPlan();
    for (const poses of [plan.moon, plan.scatter, plan.sunrise, plan.sun]) {
      expect(poses).toHaveLength(DOT_COUNT);
      for (const pose of poses) {
        expect(pose.r).toBeGreaterThanOrEqual(0);
        expect(pose.r).toBeLessThanOrEqual(0.85);
        expect(pose.s).toBeGreaterThan(0.3);
        expect(pose.s).toBeLessThanOrEqual(1.2);
        expect(pose.o).toBeGreaterThan(0);
        expect(pose.o).toBeLessThanOrEqual(1);
        expect(Number.isFinite(pose.a)).toBe(true);
      }
    }
    expect(plan.stagger[0]).toBe(0);
    expect(plan.stagger[DOT_COUNT - 1]).toBe(1);
  });

  it('is deterministic and cached', () => {
    expect(getDotPlan()).toBe(getDotPlan());
  });

  it('solves the assignment problem optimally', () => {
    const cost = [
      [4, 1, 3],
      [2, 0, 5],
      [3, 2, 2],
    ];
    const assignment = solveAssignment(cost);
    expect([...assignment].sort()).toEqual([0, 1, 2]);
    expect(assignment.reduce((sum, col, row) => sum + cost[row][col], 0)).toBe(5);
  });
});
