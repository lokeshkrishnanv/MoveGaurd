import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { Nav } from './Nav';

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.hash}</output>;
}

function setup(path = '/') {
  let searches = 0;
  render(
    <MemoryRouter initialEntries={[path]}>
      <Nav onOpenSearch={() => searches++} />
      <Routes>
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </MemoryRouter>,
  );
  const button = screen.getByRole('button', { name: 'Open menu' });
  const menu = document.getElementById('lp-mobile-menu')!;
  return { button, menu, searches: () => searches };
}

describe('mobile navigation menu', () => {
  afterEach(() => {
    cleanup();
    document.documentElement.classList.remove('lp-scroll-lock');
  });

  it('opens with aria-expanded, moves focus into the menu and locks page scrolling', () => {
    const { button, menu } = setup();
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(button.getAttribute('aria-controls')).toBe('lp-mobile-menu');
    expect(menu.hidden).toBe(true);
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(menu.hidden).toBe(false);
    expect(menu.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.textContent).toBe('Home');
    expect(document.documentElement.classList.contains('lp-scroll-lock')).toBe(true);
  });

  it('closes on Escape and returns focus to the menu button', () => {
    const { button, menu } = setup();
    fireEvent.click(button);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.hidden).toBe(true);
    expect(button.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(button);
    expect(document.documentElement.classList.contains('lp-scroll-lock')).toBe(false);
  });

  it('keeps Tab focus inside the open menu (wrapping to the menu button)', () => {
    const { button, menu } = setup();
    fireEvent.click(button);
    const focusables = Array.from(menu.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
    focusables[focusables.length - 1]!.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(document.activeElement).toBe(button);
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(focusables[focusables.length - 1]);
  });

  it('closes when a link is chosen and navigates to the section', () => {
    const { button, menu } = setup('/privacy');
    fireEvent.click(button);
    const faq = Array.from(menu.querySelectorAll('a')).find((a) => a.textContent === 'FAQ')!;
    expect(faq.getAttribute('href')).toBe('/#faq');
    fireEvent.click(faq);
    expect(menu.hidden).toBe(true);
    expect(screen.getByTestId('location').textContent).toBe('/#faq');
  });

  it('offers search from the menu and shows a single primary app action per bar', () => {
    const { button, searches } = setup();
    fireEvent.click(button);
    const appLinks = screen.getAllByRole('link', { name: 'Open the app' });
    expect(appLinks.length).toBe(2); // header bar + menu
    expect(appLinks[0]!.getAttribute('href')).toMatch(/^http:\/\/localhost:5174\//);
    expect(screen.queryByText(/sign in|get started|create account/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Search the site' }));
    expect(searches()).toBe(1);
  });
});
