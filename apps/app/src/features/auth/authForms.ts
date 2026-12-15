/** Form validation for the account pages (no JSX). */

export const PASSWORD_MIN = 10;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const COMMON = ['password', 'qwerty', '123456', 'abc123', 'letmein', 'welcome', 'iloveyou', 'moveguard', 'football', 'admin'];

export function emailError(email: string): string | null {
  const value = email.trim();
  if (!value) return 'Enter your email address.';
  if (value.length > 254 || !EMAIL_PATTERN.test(value)) return 'Enter a valid email address, like name@example.com.';
  return null;
}

export type PasswordStrength = 'too_short' | 'weak' | 'fair' | 'strong';

/** A simple, honest strength estimate: length, variety and obvious patterns (not just length). */
export function passwordStrength(password: string): PasswordStrength {
  if (password.length < PASSWORD_MIN) return 'too_short';
  const lower = password.toLowerCase();
  const obvious =
    COMMON.some((word) => lower.includes(word)) ||
    /^(.)\1+$/.test(password) ||
    /(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|cdef)/.test(lower) ||
    new Set(password).size < 5;
  if (obvious) return 'weak';
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (password.length >= 16 || (password.length >= 12 && classes >= 3)) return 'strong';
  return classes >= 2 ? 'fair' : 'weak';
}

export const STRENGTH_HINT: Record<PasswordStrength, string> = {
  too_short: `Use at least ${PASSWORD_MIN} characters.`,
  weak: 'Weak: avoid common words, sequences and repeated characters.',
  fair: 'Fair: a longer password, or a few unrelated words, would be stronger.',
  strong: 'Strong password.',
};

/** Sign-up password problem (weak passwords are refused, fair ones are allowed). */
export function newPasswordError(password: string): string | null {
  const strength = passwordStrength(password);
  if (strength === 'too_short') return STRENGTH_HINT.too_short;
  if (strength === 'weak') return 'This password is easy to guess. Avoid common words, sequences and repeated characters.';
  return null;
}
