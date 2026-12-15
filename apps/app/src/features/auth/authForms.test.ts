import { describe, expect, it } from 'vitest';
import { emailError, newPasswordError, passwordStrength } from './authForms';

describe('account form validation', () => {
  it('validates email format', () => {
    expect(emailError('')).toMatch(/Enter your email/);
    expect(emailError('name@example')).toMatch(/valid email/);
    expect(emailError(' name@example.com ')).toBeNull();
  });

  it('rates passwords by more than length', () => {
    expect(passwordStrength('short')).toBe('too_short');
    expect(passwordStrength('password1234')).toBe('weak');
    expect(passwordStrength('aaaaaaaaaaaa')).toBe('weak');
    expect(passwordStrength('blue-harbour')).toBe('fair');
    expect(passwordStrength('Blue-Harbour-7')).toBe('strong');
    expect(newPasswordError('qwerty123456')).toMatch(/easy to guess/);
    expect(newPasswordError('blue-harbour')).toBeNull();
  });
});
