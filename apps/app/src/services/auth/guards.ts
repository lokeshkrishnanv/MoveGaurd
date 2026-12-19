/**
 * Route guard decisions as pure functions (no React). The router renders the decision:
 * allow → the page, loading → a calm loading state, redirect → <Navigate>, error → profile error with retry,
 * explain → an honest explanation instead of the page.
 */
import type { MeResponse } from '@moveguard/core';
import { PRIVACY_VERSION, TERMS_VERSION, type AppMode } from '../../config';
import type { AppUser, AuthStatus } from './types';

export interface GuardState {
  mode: AppMode;
  status: AuthStatus;
  user: AppUser | null;
  me: MeResponse | null;
  meError?: string | null;
}

export type ExplainReason = 'unconfigured' | 'needs_account' | 'clinician_only' | 'clinician_unverified';

export type GuardDecision =
  | { kind: 'allow' }
  | { kind: 'loading' }
  | {
      kind: 'redirect';
      to: string;
      /** remember where the person was going */
      keepFrom?: boolean;
      /** go to the remembered destination (location.state.from) instead of `to` when there is a safe one */
      resumeFrom?: boolean;
    }
  | { kind: 'error' }
  | { kind: 'explain'; reason: ExplainReason };

export type AuthRouteKind = 'welcome' | 'sign-in' | 'sign-up' | 'reset-password';

const ALLOW: GuardDecision = { kind: 'allow' };
const LOADING: GuardDecision = { kind: 'loading' };

export const isOnboarded = (me: MeResponse | null | undefined): boolean => Boolean(me?.profile?.onboardingCompletedAt);

/**
 * True when an onboarded profile accepted an older Terms or Privacy Policy version (or none). The person is then
 * asked to read the changes and accept them on /consent before using the app; Settings stays open so they can
 * download or delete their data instead.
 */
export function needsConsent(me: MeResponse | null | undefined): boolean {
  const profile = me?.profile;
  if (!profile?.onboardingCompletedAt) return false;
  const c = profile.consents;
  return !c || c.termsVersion !== TERMS_VERSION || c.privacyVersion !== PRIVACY_VERSION;
}

export const signedOutHome = (mode: AppMode): string => (mode === 'cloud' ? '/sign-in' : '/welcome');

/** Where "/" leads for this state (null while loading or when the profile failed to load). */
export function homePath(s: GuardState): string | null {
  if (s.mode === 'unconfigured') return null;
  if (s.status === 'loading') return null;
  if (s.status === 'signed_out') return signedOutHome(s.mode);
  if (!s.me) return null;
  return isOnboarded(s.me) ? '/dashboard' : '/onboarding';
}

export function decideRoot(s: GuardState): GuardDecision {
  if (s.mode === 'unconfigured') return { kind: 'explain', reason: 'unconfigured' };
  if (s.status === 'loading') return LOADING;
  if (s.status === 'signed_in' && !s.me) return s.meError ? { kind: 'error' } : LOADING;
  const to = homePath(s);
  return to ? { kind: 'redirect', to } : LOADING;
}

/** Welcome (local mode only) and the account pages (cloud mode only). Signed-in people go home. */
export function decideAuthRoute(s: GuardState, route: AuthRouteKind): GuardDecision {
  if (s.mode === 'unconfigured') return { kind: 'explain', reason: 'unconfigured' };
  if (route === 'welcome' && s.mode !== 'local') return { kind: 'redirect', to: '/sign-in' };
  if (route !== 'welcome' && s.mode !== 'cloud') return { kind: 'redirect', to: '/welcome' };
  if (s.status === 'loading') return LOADING;
  if (s.status === 'signed_in') {
    // A signed-in person may still request a reset link for their own account.
    if (route === 'reset-password') return ALLOW;
    // After signing in or up, continue to the page that sent them here (the form is replaced by a loading state while
    // the profile loads, so it cannot be relied on to navigate). The device welcome screen starts afresh at "/".
    return route === 'welcome' ? { kind: 'redirect', to: '/' } : { kind: 'redirect', to: '/', resumeFrom: true };
  }
  return ALLOW;
}

export interface ProtectedOptions {
  /** Requires a completed onboarding (most app pages). */
  requireOnboarded: boolean;
  /** Needs the MoveGuard server (e.g. claiming a shared passport). */
  cloudOnly?: boolean;
}

export function decideProtected(s: GuardState, opts: ProtectedOptions): GuardDecision {
  if (s.mode === 'unconfigured') return { kind: 'explain', reason: 'unconfigured' };
  if (s.status === 'loading') return LOADING;
  if (s.status === 'signed_out') return { kind: 'redirect', to: signedOutHome(s.mode), keepFrom: true };
  if (!s.me) return s.meError ? { kind: 'error' } : LOADING;
  if (opts.requireOnboarded && !isOnboarded(s.me)) return { kind: 'redirect', to: '/onboarding', keepFrom: true };
  if (opts.requireOnboarded && needsConsent(s.me)) return { kind: 'redirect', to: '/consent', keepFrom: true };
  if (opts.cloudOnly && s.mode !== 'cloud') return { kind: 'explain', reason: 'needs_account' };
  return ALLOW;
}

/** The onboarding route itself: signed in and not yet onboarded. */
export function decideOnboarding(s: GuardState): GuardDecision {
  const base = decideProtected(s, { requireOnboarded: false });
  if (base.kind !== 'allow') return base;
  return isOnboarded(s.me) ? { kind: 'redirect', to: '/dashboard', resumeFrom: true } : ALLOW;
}

/** The updated-terms page: only while an onboarded profile has not accepted the current versions. */
export function decideConsent(s: GuardState): GuardDecision {
  const base = decideProtected(s, { requireOnboarded: false });
  if (base.kind !== 'allow') return base;
  if (!isOnboarded(s.me)) return { kind: 'redirect', to: '/onboarding' };
  return needsConsent(s.me) ? ALLOW : { kind: 'redirect', to: '/dashboard', resumeFrom: true };
}

/** Clinician pages: verified clinicians only; everyone else gets an explanation (never a fake list). */
export function decideClinician(s: GuardState): GuardDecision {
  const base = decideProtected(s, { requireOnboarded: true });
  if (base.kind !== 'allow') return base;
  if (s.mode !== 'cloud') return { kind: 'explain', reason: 'needs_account' };
  const role = s.me?.role ?? s.user?.role;
  const verified = s.me?.clinicianVerified ?? s.user?.clinicianVerified ?? false;
  if (role !== 'clinician') return { kind: 'explain', reason: 'clinician_only' };
  if (!verified) return { kind: 'explain', reason: 'clinician_unverified' };
  return ALLOW;
}

export const isVerifiedClinician = (s: Pick<GuardState, 'mode' | 'me' | 'user'>): boolean =>
  s.mode === 'cloud' && (s.me?.role ?? s.user?.role) === 'clinician' && (s.me?.clinicianVerified ?? s.user?.clinicianVerified) === true;

/**
 * A safe in-app path to return to after signing in. Accepts only same-app absolute paths (no protocol, no
 * "//host", no backslashes) and keeps the query. The fragment is never returned: it can carry a shared-passport
 * token, which is held in memory only (features/clinician/claimToken.ts) and must not reappear in the address bar.
 */
export function safeReturnPath(from: unknown): string | null {
  if (!from || typeof from !== 'object') return null;
  const loc = from as { pathname?: unknown; search?: unknown };
  if (typeof loc.pathname !== 'string') return null;
  const path = loc.pathname;
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\') || /^\/(sign-in|sign-up|welcome)\b/.test(path)) return null;
  const search = typeof loc.search === 'string' && loc.search.startsWith('?') ? loc.search : '';
  return path + search;
}
