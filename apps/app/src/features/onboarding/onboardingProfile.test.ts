import { describe, expect, it } from 'vitest';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { validateProfile } from '../../services/data/profile';
import { buildOnboardingProfile, DEFAULT_DISPLAY_NAME, optionalNameError } from './onboardingProfile';

const NOW = new Date('2026-12-15T08:00:00.000Z');

describe('onboarding profile', () => {
  it('saves a valid minimal profile with the default name when skipped', () => {
    const profile = buildOnboardingProfile({ existing: null, name: '   ', attribution: null, now: NOW });
    expect(profile.displayName).toBe(DEFAULT_DISPLAY_NAME);
    expect(profile.experienceLevel).toBe('new');
    expect(profile.activityContexts).toEqual([]);
    expect(profile.onboardingCompletedAt).toBe(NOW.toISOString());
    expect(profile.consents).toEqual({ termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: NOW.toISOString() });
    expect(profile.attribution).toBeUndefined();
    expect(validateProfile(profile)).toEqual([]);
  });

  it('uses the typed name and includes attribution once', () => {
    const profile = buildOnboardingProfile({ existing: null, name: '  Sam   Lee ', attribution: { utm_source: 'landing' }, now: NOW });
    expect(profile.displayName).toBe('Sam Lee');
    expect(profile.attribution).toEqual({ utm_source: 'landing' });
    expect(validateProfile(profile)).toEqual([]);
  });

  it('treats the name as optional but validates it when given', () => {
    expect(optionalNameError('')).toBeNull();
    expect(optionalNameError('Sam')).toBeNull();
    expect(optionalNameError('x'.repeat(61))).toMatch(/60 characters/);
  });
});
