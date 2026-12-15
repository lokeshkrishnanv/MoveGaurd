import { afterEach, describe, expect, it } from 'vitest';
import { appLink, ATTRIBUTION_STORAGE_KEY, siteUrl } from './config';

describe('appLink', () => {
  afterEach(() => {
    sessionStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('builds absolute app URLs for paths', () => {
    expect(appLink('/')).toBe('http://localhost:5174/');
    expect(appLink('/assess')).toBe('http://localhost:5174/assess');
  });

  it('carries the current theme', () => {
    document.documentElement.setAttribute('data-theme', 'dark');
    expect(new URL(appLink('/')).searchParams.get('theme')).toBe('dark');
    document.documentElement.setAttribute('data-theme', 'light');
    expect(new URL(appLink('/assess')).searchParams.get('theme')).toBe('light');
  });

  it('forwards only valid stored attribution parameters', () => {
    sessionStorage.setItem(
      ATTRIBUTION_STORAGE_KEY,
      JSON.stringify({ utm_source: 'newsletter', utm_campaign: 'winter', evil: 'x', utm_term: 'y'.repeat(150) }),
    );
    const url = new URL(appLink('/'));
    expect(url.searchParams.get('utm_source')).toBe('newsletter');
    expect(url.searchParams.get('utm_campaign')).toBe('winter');
    expect(url.searchParams.has('evil')).toBe(false);
    expect(url.searchParams.has('utm_term')).toBe(false);
  });

  it('ignores malformed attribution and adds extra parameters', () => {
    sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, '{not json');
    const url = new URL(appLink('/', { from: 'landing' }));
    expect(url.searchParams.get('from')).toBe('landing');
    expect([...url.searchParams.keys()].some((k) => k.startsWith('utm_'))).toBe(false);
  });

  it('builds canonical landing URLs', () => {
    expect(siteUrl('/privacy')).toBe('http://localhost:5173/privacy');
  });
});
