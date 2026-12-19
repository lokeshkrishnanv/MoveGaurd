/**
 * Campaign attribution (utm-attribution-without-consent, p16-utm). The app records utm_* only when the landing site
 * marked them as consented with mg_attr=1, strips both from the address bar either way, and a device-only profile
 * never stores them (they are kept for the browser session only).
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import type { UserProfile } from '@moveguard/core';
import { ATTRIBUTION_STORAGE_KEY } from '../../config';
import { buildOnboardingProfile } from '../../features/onboarding/onboardingProfile';
import { captureAttribution, readAttribution } from './attribution';
import { LocalRepository } from './local/LocalRepository';

function load(path: string) {
  window.history.replaceState({ idx: 0 }, '', path);
  return captureAttribution(window);
}

const here = () => window.location.pathname + window.location.search + window.location.hash;

beforeEach(() => {
  sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('campaign attribution', () => {
  it('ignores utm_* without the consent marker, and removes them from the address bar', () => {
    expect(load('/?utm_source=partner&utm_content=recipient-123&theme=dark#top')).toBeNull();
    expect(sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
    expect(readAttribution()).toBeNull();
    expect(here()).toBe('/?theme=dark#top');
    expect(window.history.state).toEqual({ idx: 0 });
    expect(buildOnboardingProfile({ existing: null, name: '', attribution: readAttribution(), now: new Date() }).attribution).toBeUndefined();
  });

  it('records them with mg_attr=1 and strips the marker too', () => {
    expect(load('/dashboard?mg_attr=1&utm_source=newsletter&utm_campaign=spring&lang=en')).toEqual({ utm_source: 'newsletter', utm_campaign: 'spring' });
    expect(JSON.parse(sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY) ?? 'null')).toEqual({ utm_source: 'newsletter', utm_campaign: 'spring' });
    expect(here()).toBe('/dashboard?lang=en');
  });

  it('treats any other marker value as no consent', () => {
    expect(load('/?mg_attr=0&utm_source=x')).toBeNull();
    expect(load('/?mg_attr=yes&utm_source=x')).toBeNull();
    expect(load('/?MG_ATTR=1&UTM_SOURCE=x')).toBeNull();
    expect(readAttribution()).toBeNull();
    expect(here()).toBe('/');
  });

  it('strips a lone marker and leaves addresses without parameters untouched', () => {
    expect(load('/?mg_attr=1')).toBeNull();
    expect(here()).toBe('/');
    expect(load('/progress?x=1')).toBeNull();
    expect(here()).toBe('/progress?x=1');
  });

  it('keeps the first consented attribution of the tab', () => {
    load('/?mg_attr=1&utm_source=first');
    load('/?mg_attr=1&utm_source=second');
    expect(readAttribution()).toEqual({ utm_source: 'first' });
  });

  it('never stores campaign parameters in a device-only profile, including ones saved by earlier versions', async () => {
    globalThis.indexedDB = new IDBFactory();
    const repo = new LocalRepository();
    const legacy: UserProfile = {
      ...buildOnboardingProfile({ existing: null, name: 'Sam', attribution: null, now: new Date('2026-12-19T09:00:00Z') }),
      attribution: { utm_source: 'partner', utm_content: 'recipient-123' },
    };
    const saved = await repo.saveProfile(legacy);
    expect(saved.attribution).toBeUndefined();
    expect((await repo.peek()).profile?.attribution).toBeUndefined();
    await repo.close();
  });
});
