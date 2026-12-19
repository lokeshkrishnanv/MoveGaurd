import { afterEach, describe, expect, it } from 'vitest';
import { clearConsent, setConsent } from '@moveguard/ui';
import { appLink, ATTRIBUTION_MARKER, ATTRIBUTION_STORAGE_KEY, siteUrl } from './config';

describe('appLink', () => {
  afterEach(() => {
    sessionStorage.clear();
    clearConsent();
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

  it('forwards only valid stored attribution parameters, marked with mg_attr=1', () => {
    setConsent({ attribution: true });
    sessionStorage.setItem(
      ATTRIBUTION_STORAGE_KEY,
      JSON.stringify({ utm_source: 'newsletter', utm_campaign: 'winter', evil: 'x', utm_term: 'y'.repeat(150) }),
    );
    const url = new URL(appLink('/'));
    expect(url.searchParams.get('utm_source')).toBe('newsletter');
    expect(url.searchParams.get('utm_campaign')).toBe('winter');
    expect(url.searchParams.has('evil')).toBe(false);
    expect(url.searchParams.has('utm_term')).toBe(false);
    expect(ATTRIBUTION_MARKER).toBe('mg_attr');
    expect(url.searchParams.get('mg_attr')).toBe('1');
  });

  it('forwards nothing, and no marker, without attribution consent', () => {
    sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify({ utm_source: 'newsletter' }));
    for (const consent of [null, false] as const) {
      if (consent === false) setConsent({ attribution: false });
      const url = new URL(appLink('/assess'));
      expect([...url.searchParams.keys()].some((k) => k.startsWith('utm_'))).toBe(false);
      expect(url.searchParams.has('mg_attr')).toBe(false);
    }
  });

  it('adds no marker when consent exists but nothing valid is stored', () => {
    setConsent({ attribution: true });
    expect(new URL(appLink('/')).searchParams.has('mg_attr')).toBe(false);
    sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify({ evil: 'x', utm_source: 'z'.repeat(101) }));
    expect(new URL(appLink('/')).searchParams.has('mg_attr')).toBe(false);
  });

  it('ignores malformed attribution and adds extra parameters, but never utm_* or the marker from them', () => {
    setConsent({ attribution: true });
    sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, '{not json');
    const url = new URL(appLink('/', { from: 'landing', utm_source: 'forged', mg_attr: '1' }));
    expect(url.searchParams.get('from')).toBe('landing');
    expect([...url.searchParams.keys()].some((k) => k.startsWith('utm_'))).toBe(false);
    expect(url.searchParams.has('mg_attr')).toBe(false);
  });

  it('builds canonical landing URLs', () => {
    expect(siteUrl('/privacy')).toBe('http://localhost:5173/privacy');
  });
});
