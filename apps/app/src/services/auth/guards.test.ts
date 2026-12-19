import { describe, expect, it } from 'vitest';
import type { MeResponse, UserProfile } from '@moveguard/core';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import {
  decideAuthRoute,
  decideClinician,
  decideConsent,
  decideOnboarding,
  decideProtected,
  decideRoot,
  isVerifiedClinician,
  needsConsent,
  safeReturnPath,
  type GuardState,
} from './guards';
import type { AppUser } from './types';

const PROFILE: UserProfile = {
  displayName: 'A',
  activityContexts: [],
  experienceLevel: 'new',
  units: 'metric',
  reassessmentIntervalDays: 28,
  consents: { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: '2026-12-19T00:00:00.000Z' },
  onboardingCompletedAt: '2026-12-15T00:00:00.000Z',
};

/** Accepted before the Privacy Policy changed on 2026-12-19. */
const OLD_CONSENT: UserProfile = { ...PROFILE, consents: { termsVersion: TERMS_VERSION, privacyVersion: '2026-12-14', acceptedAt: '2026-12-15T00:00:00.000Z' } };

const user = (over: Partial<AppUser> = {}): AppUser => ({
  uid: 'u1',
  email: null,
  displayName: null,
  emailVerified: false,
  isLocal: true,
  role: 'athlete',
  clinicianVerified: false,
  ...over,
});

const me = (profile: UserProfile | null, over: Partial<MeResponse> = {}): MeResponse => ({
  uid: 'u1',
  email: null,
  emailVerified: false,
  role: 'athlete',
  clinicianVerified: false,
  profile,
  ...over,
});

const local = (over: Partial<GuardState> = {}): GuardState => ({ mode: 'local', status: 'signed_in', user: user(), me: me(PROFILE), ...over });
const cloud = (over: Partial<GuardState> = {}): GuardState => local({ mode: 'cloud', user: user({ isLocal: false }), ...over });

const onboarded = { requireOnboarded: true };

describe('root redirect', () => {
  it('waits while auth or the profile is loading', () => {
    expect(decideRoot(local({ status: 'loading', user: null, me: null }))).toEqual({ kind: 'loading' });
    expect(decideRoot(local({ me: null }))).toEqual({ kind: 'loading' });
  });

  it('sends a new device profile to onboarding and an onboarded one to the dashboard', () => {
    expect(decideRoot(local({ me: me(null) }))).toEqual({ kind: 'redirect', to: '/onboarding' });
    expect(decideRoot(local({ me: me({ ...PROFILE, onboardingCompletedAt: undefined }) }))).toEqual({ kind: 'redirect', to: '/onboarding' });
    expect(decideRoot(local())).toEqual({ kind: 'redirect', to: '/dashboard' });
  });

  it('sends signed-out people to the right start screen per mode', () => {
    expect(decideRoot(local({ status: 'signed_out', user: null, me: null }))).toEqual({ kind: 'redirect', to: '/welcome' });
    expect(decideRoot(cloud({ status: 'signed_out', user: null, me: null }))).toEqual({ kind: 'redirect', to: '/sign-in' });
  });

  it('shows the profile error instead of looping when the profile failed to load', () => {
    expect(decideRoot(cloud({ me: null, meError: 'failed' }))).toEqual({ kind: 'error' });
  });

  it('explains an unconfigured installation', () => {
    expect(decideRoot(local({ mode: 'unconfigured' }))).toEqual({ kind: 'explain', reason: 'unconfigured' });
  });
});

describe('protected pages', () => {
  it('allows an onboarded profile', () => {
    expect(decideProtected(local(), onboarded)).toEqual({ kind: 'allow' });
  });

  it('redirects signed-out visitors and remembers where they were going', () => {
    expect(decideProtected(local({ status: 'signed_out', user: null, me: null }), onboarded)).toEqual({
      kind: 'redirect',
      to: '/welcome',
      keepFrom: true,
    });
  });

  it('requires onboarding first', () => {
    expect(decideProtected(local({ me: me(null) }), onboarded)).toEqual({ kind: 'redirect', to: '/onboarding', keepFrom: true });
    expect(decideProtected(local({ me: me(null) }), { requireOnboarded: false })).toEqual({ kind: 'allow' });
  });

  it('explains cloud-only pages in device-only mode instead of showing them', () => {
    expect(decideProtected(local(), { requireOnboarded: true, cloudOnly: true })).toEqual({ kind: 'explain', reason: 'needs_account' });
    expect(decideProtected(cloud(), { requireOnboarded: true, cloudOnly: true })).toEqual({ kind: 'allow' });
  });
});

describe('updated terms or privacy policy', () => {
  it('needs consent again only for an onboarded profile that accepted older versions', () => {
    expect(needsConsent(me(PROFILE))).toBe(false);
    expect(needsConsent(me(OLD_CONSENT))).toBe(true);
    expect(needsConsent(me({ ...PROFILE, consents: { ...PROFILE.consents, termsVersion: '2020-01-01' } }))).toBe(true);
    expect(needsConsent(me({ ...OLD_CONSENT, onboardingCompletedAt: undefined }))).toBe(false); // onboarding records it
    expect(needsConsent(me(null))).toBe(false);
    expect(needsConsent(null)).toBe(false);
  });

  it('sends app pages to /consent and remembers the destination, in both modes', () => {
    expect(decideProtected(local({ me: me(OLD_CONSENT) }), onboarded)).toEqual({ kind: 'redirect', to: '/consent', keepFrom: true });
    expect(decideProtected(cloud({ me: me(OLD_CONSENT) }), onboarded)).toEqual({ kind: 'redirect', to: '/consent', keepFrom: true });
    expect(decideClinician(cloud({ me: me(OLD_CONSENT, { role: 'clinician', clinicianVerified: true }) }))).toEqual({
      kind: 'redirect',
      to: '/consent',
      keepFrom: true,
    });
  });

  it('keeps Settings open so data can be downloaded or deleted without accepting', () => {
    expect(decideProtected(local({ me: me(OLD_CONSENT) }), { requireOnboarded: false })).toEqual({ kind: 'allow' });
  });

  it('opens the consent page only while it is needed, then resumes the original destination', () => {
    expect(decideConsent(local({ me: me(OLD_CONSENT) }))).toEqual({ kind: 'allow' });
    expect(decideConsent(local())).toEqual({ kind: 'redirect', to: '/dashboard', resumeFrom: true });
    expect(decideConsent(local({ me: me(null) }))).toEqual({ kind: 'redirect', to: '/onboarding' });
    expect(decideConsent(local({ status: 'signed_out', user: null, me: null }))).toEqual({ kind: 'redirect', to: '/welcome', keepFrom: true });
  });
});

describe('onboarding route', () => {
  it('is open until onboarding is complete, then leads to the dashboard', () => {
    expect(decideOnboarding(local({ me: me(null) }))).toEqual({ kind: 'allow' });
    expect(decideOnboarding(local())).toEqual({ kind: 'redirect', to: '/dashboard', resumeFrom: true });
  });
});

describe('account and welcome routes', () => {
  it('has no sign-in or sign-up in device-only mode', () => {
    for (const route of ['sign-in', 'sign-up', 'reset-password'] as const) {
      expect(decideAuthRoute(local({ status: 'signed_out', user: null, me: null }), route)).toEqual({ kind: 'redirect', to: '/welcome' });
    }
  });

  it('has no device welcome screen in cloud mode', () => {
    expect(decideAuthRoute(cloud({ status: 'signed_out', user: null, me: null }), 'welcome')).toEqual({ kind: 'redirect', to: '/sign-in' });
  });

  it('moves signed-in people on, except for a password reset', () => {
    expect(decideAuthRoute(local(), 'welcome')).toEqual({ kind: 'redirect', to: '/' });
    expect(decideAuthRoute(cloud(), 'reset-password')).toEqual({ kind: 'allow' });
  });

  it('continues to the remembered page after signing in or up', () => {
    expect(decideAuthRoute(cloud(), 'sign-in')).toEqual({ kind: 'redirect', to: '/', resumeFrom: true });
    expect(decideAuthRoute(cloud(), 'sign-up')).toEqual({ kind: 'redirect', to: '/', resumeFrom: true });
  });
});

describe('clinician pages', () => {
  it('are unavailable in device-only mode', () => {
    expect(decideClinician(local())).toEqual({ kind: 'explain', reason: 'needs_account' });
    expect(isVerifiedClinician(local({ me: me(PROFILE, { role: 'clinician', clinicianVerified: true }) }))).toBe(false);
  });

  it('distinguish athletes, unverified and verified clinicians', () => {
    expect(decideClinician(cloud())).toEqual({ kind: 'explain', reason: 'clinician_only' });
    expect(decideClinician(cloud({ me: me(PROFILE, { role: 'clinician' }) }))).toEqual({ kind: 'explain', reason: 'clinician_unverified' });
    const verified = cloud({ me: me(PROFILE, { role: 'clinician', clinicianVerified: true }) });
    expect(decideClinician(verified)).toEqual({ kind: 'allow' });
    expect(isVerifiedClinician(verified)).toBe(true);
  });
});

describe('safe return path', () => {
  it('keeps in-app paths with their query but never the fragment (it can hold a share token)', () => {
    expect(safeReturnPath({ pathname: '/shared', search: '?x=1', hash: '#t=abc' })).toBe('/shared?x=1');
    expect(safeReturnPath({ pathname: '/shared', hash: '#q3J8xZ_k-2mW9vB4nR7tY1uP6sD0fG5hL8cX3aE2iO4' })).toBe('/shared');
  });

  it('rejects other origins, protocol-relative paths and auth pages', () => {
    expect(safeReturnPath({ pathname: '//evil.example/x' })).toBeNull();
    expect(safeReturnPath({ pathname: 'https://evil.example' })).toBeNull();
    expect(safeReturnPath({ pathname: '/\\evil' })).toBeNull();
    expect(safeReturnPath({ pathname: '/sign-in' })).toBeNull();
    expect(safeReturnPath(null)).toBeNull();
  });
});
