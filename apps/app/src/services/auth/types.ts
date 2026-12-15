/** Auth contract (owned by the app-foundation agent). Firebase Authentication in cloud mode; a labelled device profile in local mode. */
import type { MeResponse, UserProfile } from '@moveguard/core';

export interface AppUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  /** true for the device-only profile (local mode) */
  isLocal: boolean;
  role: MeResponse['role'];
  clinicianVerified: boolean;
}

export type AuthStatus = 'loading' | 'signed_out' | 'signed_in';

export interface AuthContextValue {
  status: AuthStatus;
  user: AppUser | null;
  mode: 'cloud' | 'local' | 'unconfigured';
  /** profile loaded from the repository after sign-in (null until onboarding is completed) */
  me: MeResponse | null;
  refreshMe(): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  /** local mode: creates the on-device profile (no password) */
  startLocalProfile(): Promise<void>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  /** re-authenticate with password before sensitive actions (cloud) */
  reauthenticate(password: string): Promise<void>;
  /** current Firebase ID token (cloud) or null (local) */
  getIdToken(forceRefresh?: boolean): Promise<string | null>;

  // Optional additions (app-foundation). Consumers must not require them.
  /** Plain-language reason the profile could not be loaded (signed in, but `me` is unavailable). */
  meError?: string | null;
  /** Plain-language reason sign-in could not start (e.g. the auth SDK failed to load). */
  initError?: string | null;
  /** Terms/privacy acceptance recorded at sign-up (cloud) or when the device profile was started (local). */
  consent?: ConsentAcceptance | null;
  /** Updates `me.profile` in memory after a successful `saveProfile` (avoids a stale onboarding state). */
  applyProfile?(profile: UserProfile): void;
  /** Cloud: sends the email verification message again. */
  sendVerificationEmail?(): Promise<void>;
}

export interface ConsentAcceptance {
  termsVersion: string;
  privacyVersion: string;
  acceptedAt: string;
}

/** Stable, user-safe auth error codes mapped from Firebase errors */
export type AuthErrorCode =
  | 'invalid_credentials'
  | 'email_in_use'
  | 'weak_password'
  | 'invalid_email'
  | 'too_many_requests'
  | 'network'
  | 'requires_recent_login'
  | 'unknown';

export class AuthError extends Error {
  constructor(public code: AuthErrorCode, message: string) {
    super(message);
    this.name = 'AuthError';
  }
}
