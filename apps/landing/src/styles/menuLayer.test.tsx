/**
 * The open mobile menu sits above the cookie banner. Phone emulation (360 x 740, first visit) found the banner, which
 * floats over the page at --mg-z-overlay, covering the theme switch and "Get started" at the bottom of the open menu
 * until the banner was answered. jsdom does no stacking, so the layers are checked in the stylesheets, and the markup
 * that switches them is checked on the rendered header.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Nav } from '../sections/Nav';

const read = (rel: string): string =>
  readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

const landing = read('./landing.css');
const consent = read('../../../../packages/ui/src/consent/CookieConsent.css');
const tokens = read('../../../../packages/ui/src/styles/tokens.css');

/** Declarations of the first rule whose selector is exactly `selector` (a top-level rule comes first in these files). */
function declarations(css: string, selector: string): string {
  const m = new RegExp(`(^|[}\\s])${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
  expect(m, selector).not.toBeNull();
  return m![2]!;
}

/** Numeric value of a z-index made of integers, layer tokens, `calc()`, `+` and `-`. */
function zValue(expr: string): number {
  const resolved = expr.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
    const m = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens);
    expect(m, name).not.toBeNull();
    return String(zValue(m![1]!));
  });
  const body = resolved.trim().replace(/^calc\((.*)\)$/, '$1');
  const parts = body.split(/\s+/);
  let value = Number(parts[0]);
  for (let i = 1; i < parts.length; i += 2) value += (parts[i] === '-' ? -1 : 1) * Number(parts[i + 1]);
  expect(Number.isFinite(value), expr).toBe(true);
  return value;
}

const zIndexOf = (css: string, selector: string): number => {
  const m = /z-index:\s*([^;]+);/.exec(declarations(css, selector));
  expect(m, `${selector} z-index`).not.toBeNull();
  return zValue(m![1]!);
};

describe('mobile menu and cookie banner layers', () => {
  afterEach(() => {
    cleanup();
    document.documentElement.classList.remove('lp-scroll-lock');
  });

  it('raises the header, and the menu inside it, above the banner only while the menu is open', () => {
    const banner = zIndexOf(consent, '.mg-consent');
    const header = zIndexOf(landing, '.lp-header');
    const open = zIndexOf(landing, ".lp-header[data-menu='open']");
    expect(header).toBeLessThan(banner);
    expect(open).toBeGreaterThan(banner);
    // dialogs (search, cookie preferences) still open above it
    expect(open).toBeLessThan(zValue('var(--mg-z-dialog)'));
  });

  it('marks the header while the menu is open, and the menu is part of that header', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Nav onOpenSearch={() => undefined} />
      </MemoryRouter>,
    );
    const header = document.querySelector('header.lp-header')!;
    expect(header.getAttribute('data-menu')).toBe('closed');
    fireEvent.click(screen.getByRole('button', { name: 'Open menu' }));
    expect(header.getAttribute('data-menu')).toBe('open');
    expect(header.contains(document.getElementById('lp-mobile-menu'))).toBe(true);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(header.getAttribute('data-menu')).toBe('closed');
  });
});
