import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { clearConsent, setConsent } from '@moveguard/ui';
import { ATTRIBUTION_STORAGE_KEY } from '../config';
import { captureAttribution, parseUtm, readAttribution, startAttribution } from './attribution';

const LANDING = '?utm_source=newsletter&utm_medium=email&utm_campaign=winter&ref=abc&utm_bogus=x';

describe('consent-gated UTM attribution', () => {
  beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    clearConsent();
  });
  afterEach(() => clearConsent());

  it('keeps only the five utm_* keys, trimmed and at most 100 characters', () => {
    expect(parseUtm(LANDING)).toEqual({ utm_source: 'newsletter', utm_medium: 'email', utm_campaign: 'winter' });
    expect(parseUtm(`?utm_source=${'a'.repeat(101)}&utm_term=%20shoes%20`)).toEqual({ utm_term: 'shoes' });
    expect(parseUtm('?ref=abc')).toBeNull();
  });

  it('never stores anything without consent', () => {
    expect(captureAttribution(LANDING, false)).toBe(false);
    const stop = startAttribution(LANDING);
    expect(sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
    setConsent({ attribution: false });
    expect(sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
    stop();
  });

  it('captures the landing parameters once attribution is allowed, and clears them when it is withdrawn', () => {
    const stop = startAttribution(LANDING);
    expect(readAttribution()).toBeNull();
    setConsent({ attribution: true });
    expect(readAttribution()).toEqual({ utm_source: 'newsletter', utm_medium: 'email', utm_campaign: 'winter' });
    setConsent({ attribution: false });
    expect(sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
    setConsent({ attribution: true });
    expect(readAttribution()?.utm_source).toBe('newsletter');
    clearConsent();
    expect(sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
    stop();
  });

  it('captures immediately when consent already exists, and keeps earlier data when the URL has none', () => {
    setConsent({ attribution: true });
    const stop = startAttribution(LANDING);
    expect(readAttribution()?.utm_campaign).toBe('winter');
    stop();
    const stop2 = startAttribution('');
    expect(readAttribution()?.utm_campaign).toBe('winter');
    stop2();
  });
});
