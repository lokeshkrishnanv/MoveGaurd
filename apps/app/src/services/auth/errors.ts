/**
 * Firebase Auth error → stable AuthErrorCode + friendly copy (docs/reference/firebase.md §1.4).
 * Compares string codes only, so the Firebase SDK stays out of the main bundle.
 */
import { AuthError, type AuthErrorCode } from './types';

export const AUTH_ERROR_MESSAGES: Readonly<Record<AuthErrorCode, string>> = {
  invalid_credentials: 'The email or password is not right. Check them and try again.',
  email_in_use: 'An account with this email already exists. Sign in instead, or reset your password.',
  weak_password: 'Choose a stronger password: at least 10 characters that are hard to guess.',
  invalid_email: 'Enter a valid email address, like name@example.com.',
  too_many_requests: 'Too many attempts. Wait a few minutes, then try again.',
  network: 'We could not reach the sign-in service. Check your connection and try again.',
  requires_recent_login: 'For your security, enter your password again to continue.',
  unknown: 'Something went wrong. Please try again.',
};

/** Messages for codes that map to `unknown` but deserve specific guidance. */
const SPECIFIC_UNKNOWN: Readonly<Record<string, string>> = {
  'auth/user-disabled': 'This account has been disabled. Contact MoveGuard support if you think this is a mistake.',
  'auth/operation-not-allowed': 'Email sign-in is not enabled for this MoveGuard installation yet.',
  'auth/admin-restricted-operation': 'New accounts cannot be created on this MoveGuard installation right now.',
};

export function firebaseErrorCode(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : '';
}

export function mapAuthError(err: unknown): AuthErrorCode {
  if (err instanceof AuthError) return err.code;
  switch (firebaseErrorCode(err)) {
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/missing-password':
      return 'invalid_credentials';
    case 'auth/email-already-in-use':
      return 'email_in_use';
    case 'auth/weak-password':
    case 'auth/password-does-not-meet-requirements':
      return 'weak_password';
    case 'auth/invalid-email':
    case 'auth/missing-email':
      return 'invalid_email';
    case 'auth/too-many-requests':
      return 'too_many_requests';
    case 'auth/network-request-failed':
    case 'auth/timeout':
      return 'network';
    case 'auth/requires-recent-login':
    case 'auth/user-token-expired':
      return 'requires_recent_login';
    default:
      return 'unknown';
  }
}

/** Converts anything thrown by an auth operation into a user-safe AuthError (never echoes raw SDK messages). */
export function toAuthError(err: unknown): AuthError {
  if (err instanceof AuthError) return err;
  const code = mapAuthError(err);
  const message = (code === 'unknown' && SPECIFIC_UNKNOWN[firebaseErrorCode(err)]) || AUTH_ERROR_MESSAGES[code];
  return new AuthError(code, message);
}
