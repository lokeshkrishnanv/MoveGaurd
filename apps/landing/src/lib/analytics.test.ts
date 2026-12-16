import { describe, expect, it } from 'vitest';
import { analyticsBeforeSend, analyticsUrl } from './analytics';

describe('analytics URL', () => {
  it('drops campaign parameters and the fragment', () => {
    expect(analyticsUrl('https://moveguard.vercel.app/?utm_source=newsletter&utm_medium=email#how-it-works')).toBe(
      'https://moveguard.vercel.app/',
    );
  });

  it('keeps the page path', () => {
    expect(analyticsUrl('https://moveguard.vercel.app/privacy?ref=abc')).toBe('https://moveguard.vercel.app/privacy');
  });

  it('rewrites only the url of the event', () => {
    expect(analyticsBeforeSend({ type: 'pageview', url: 'https://moveguard.vercel.app/terms?utm_campaign=winter' })).toEqual({
      type: 'pageview',
      url: 'https://moveguard.vercel.app/terms',
    });
  });
});
