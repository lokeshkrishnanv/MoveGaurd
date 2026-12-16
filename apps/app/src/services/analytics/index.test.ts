import { describe, expect, it } from 'vitest';
import { analyticsBeforeSend, analyticsUrl } from './index';

const ORIGIN = 'https://moveguard-app.vercel.app';

describe('analytics URL', () => {
  it('replaces assessment, session and grant identifiers', () => {
    expect(analyticsUrl(`${ORIGIN}/results/a1b2c3d4-0000-4000-8000-000000000001`)).toBe(`${ORIGIN}/results/[id]`);
    expect(analyticsUrl(`${ORIGIN}/assess/session/s-12345/processing`)).toBe(`${ORIGIN}/assess/session/[id]/processing`);
    expect(analyticsUrl(`${ORIGIN}/clinician/athletes/grant-987`)).toBe(`${ORIGIN}/clinician/athletes/[id]`);
  });

  it('drops the share token in the fragment and campaign parameters in the query', () => {
    expect(analyticsUrl(`${ORIGIN}/clinician#token=secret-share-token`)).toBe(`${ORIGIN}/clinician`);
    expect(analyticsUrl(`${ORIGIN}/welcome?utm_source=newsletter&theme=dark`)).toBe(`${ORIGIN}/welcome`);
  });

  it('keeps routes without personal identifiers as they are', () => {
    expect(analyticsUrl(`${ORIGIN}/assess/squat/capture`)).toBe(`${ORIGIN}/assess/squat/capture`);
    expect(analyticsUrl(`${ORIGIN}/exercises/glute-bridge`)).toBe(`${ORIGIN}/exercises/glute-bridge`);
    expect(analyticsUrl(`${ORIGIN}/dashboard`)).toBe(`${ORIGIN}/dashboard`);
  });

  it('rewrites only the url of the event', () => {
    expect(analyticsBeforeSend({ type: 'pageview', url: `${ORIGIN}/results/abc?x=1` })).toEqual({
      type: 'pageview',
      url: `${ORIGIN}/results/[id]`,
    });
  });
});
