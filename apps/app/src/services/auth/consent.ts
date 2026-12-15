/**
 * Record of the person's explicit acceptance of the Terms and Privacy Policy, kept until onboarding writes it into
 * the profile (`UserProfile.consents`). Cloud accounts: localStorage keyed by uid. Device profiles: the device record.
 */
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import type { ConsentAcceptance } from './types';

const STORAGE_KEY = 'mg-consent-acceptance';
const MAX_ENTRIES = 5;

export function acceptanceNow(now: Date = new Date()): ConsentAcceptance {
  return { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: now.toISOString() };
}

/** True when the acceptance covers the current Terms and Privacy versions. */
export function isCurrentAcceptance(c: ConsentAcceptance | null | undefined): c is ConsentAcceptance {
  return !!c && c.termsVersion === TERMS_VERSION && c.privacyVersion === PRIVACY_VERSION && !Number.isNaN(Date.parse(c.acceptedAt));
}

type Entries = Record<string, ConsentAcceptance>;

function read(): Entries {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? (parsed as Entries) : {};
  } catch {
    return {};
  }
}

export function recordAccountConsent(uid: string, acceptance: ConsentAcceptance): void {
  try {
    const entries = read();
    entries[uid] = acceptance;
    const trimmed = Object.entries(entries)
      .sort((a, b) => (a[1].acceptedAt < b[1].acceptedAt ? 1 : -1))
      .slice(0, MAX_ENTRIES);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(trimmed)));
  } catch {
    // Storage unavailable: onboarding will ask again.
  }
}

export function readAccountConsent(uid: string): ConsentAcceptance | null {
  const entry = read()[uid];
  return isCurrentAcceptance(entry) ? entry : null;
}
