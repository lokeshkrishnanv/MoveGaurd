import { describe, expect, it } from 'vitest';
import { AUTH_ERROR_MESSAGES, mapAuthError, toAuthError } from './errors';
import { AuthError } from './types';

const fb = (code: string) => Object.assign(new Error(`Firebase: Error (${code}).`), { code });

describe('auth error mapping', () => {
  it.each([
    ['auth/invalid-credential', 'invalid_credentials'],
    ['auth/wrong-password', 'invalid_credentials'],
    ['auth/user-not-found', 'invalid_credentials'],
    ['auth/email-already-in-use', 'email_in_use'],
    ['auth/weak-password', 'weak_password'],
    ['auth/invalid-email', 'invalid_email'],
    ['auth/too-many-requests', 'too_many_requests'],
    ['auth/network-request-failed', 'network'],
    ['auth/requires-recent-login', 'requires_recent_login'],
    ['auth/something-new', 'unknown'],
  ])('%s → %s', (code, expected) => {
    expect(mapAuthError(fb(code))).toBe(expected);
  });

  it('never echoes raw SDK messages', () => {
    const err = toAuthError(fb('auth/internal-error'));
    expect(err).toBeInstanceOf(AuthError);
    expect(err.message).toBe(AUTH_ERROR_MESSAGES.unknown);
    expect(err.message).not.toMatch(/firebase/i);
  });

  it('does not reveal whether an account exists', () => {
    expect(toAuthError(fb('auth/user-not-found')).message).toBe(toAuthError(fb('auth/wrong-password')).message);
  });

  it('keeps specific guidance for disabled accounts', () => {
    expect(toAuthError(fb('auth/user-disabled')).message).toMatch(/disabled/);
  });
});
