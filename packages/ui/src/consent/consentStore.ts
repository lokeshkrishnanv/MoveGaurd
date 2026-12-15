/**
 * Consent record shared by the landing site and the app (no React, no JSX).
 *
 * Stored in localStorage `mg-consent` as `{ version: 1, attribution: boolean, decidedAt: ISO string }`. Every change
 * dispatches a `consentchange` event on `window` (detail: `{ consent, attribution }`), including changes made in
 * another tab while this page listens. A record with another version, or one that does not parse, counts as "not
 * decided", so the visitor is asked again when the categories change.
 *
 * MoveGuard sets no advertising or analytics cookies. "Attribution" only allows recording campaign parameters
 * (utm_source and friends) for the current visit; the code that records them must check `attribution` first.
 */

export const CONSENT_STORAGE_KEY = 'mg-consent';
export const CONSENT_VERSION = 1;
/** Window event fired after the consent choice changes. */
export const CONSENT_CHANGE_EVENT = 'consentchange';
/** Window event asking the mounted <CookieConsent> to open its preferences dialog. */
export const CONSENT_OPEN_EVENT = 'mg-consent-open';

export interface ConsentRecord {
  version: typeof CONSENT_VERSION;
  /** Whether campaign parameters may be recorded for the current visit. */
  attribution: boolean;
  /** When the choice was made (ISO 8601). */
  decidedAt: string;
}

export interface ConsentChoice {
  attribution: boolean;
}

export interface ConsentChangeDetail {
  /** The stored choice, or null when it was cleared. */
  consent: ConsentRecord | null;
  /** True only when the visitor allowed attribution. */
  attribution: boolean;
}

declare global {
  interface WindowEventMap {
    consentchange: CustomEvent<ConsentChangeDetail>;
    'mg-consent-open': Event;
  }
}

function storage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null; // access denied (privacy settings, sandboxed frame)
  }
}

/** Parses a stored value; anything unexpected (old version, tampering, bad JSON) counts as no decision. */
export function parseConsent(raw: string | null): ConsentRecord | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return null;
    const record = value as Record<string, unknown>;
    if (record.version !== CONSENT_VERSION || typeof record.attribution !== 'boolean') return null;
    if (typeof record.decidedAt !== 'string' || Number.isNaN(Date.parse(record.decidedAt))) return null;
    return { version: CONSENT_VERSION, attribution: record.attribution, decidedAt: record.decidedAt };
  } catch {
    return null;
  }
}

// When storage is unavailable or full, the choice lives in memory for this page view (the banner does not nag).
let memoryOnly = false;
let memoryRecord: ConsentRecord | null = null;
// Cache keyed by the raw string so repeated reads return the same object (stable snapshot for React).
let cachedRaw: string | null | undefined;
let cachedRecord: ConsentRecord | null = null;

/** The current choice, or null when the visitor has not decided yet. */
export function getConsent(): ConsentRecord | null {
  if (memoryOnly) return memoryRecord;
  const store = storage();
  if (!store) return memoryRecord;
  let raw: string | null;
  try {
    raw = store.getItem(CONSENT_STORAGE_KEY);
  } catch {
    return memoryRecord;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedRecord = parseConsent(raw);
  }
  return cachedRecord;
}

/** True when the visitor allowed attribution (false when undecided). */
export function hasAttributionConsent(): boolean {
  return getConsent()?.attribution === true;
}

function dispatchChange(consent: ConsentRecord | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent<ConsentChangeDetail>(CONSENT_CHANGE_EVENT, {
      detail: { consent, attribution: consent?.attribution === true },
    }),
  );
}

/** Saves the visitor's choice, timestamps it and notifies listeners. */
export function setConsent(choice: ConsentChoice): ConsentRecord {
  const record: ConsentRecord = {
    version: CONSENT_VERSION,
    attribution: choice.attribution === true,
    decidedAt: new Date().toISOString(),
  };
  memoryRecord = record;
  const store = storage();
  if (store) {
    try {
      store.setItem(CONSENT_STORAGE_KEY, JSON.stringify(record));
      memoryOnly = false;
    } catch {
      memoryOnly = true;
    }
  }
  dispatchChange(record);
  return record;
}

/** Forgets the choice (the banner shows again). */
export function clearConsent(): void {
  memoryRecord = null;
  memoryOnly = false;
  try {
    storage()?.removeItem(CONSENT_STORAGE_KEY);
  } catch {
    // Storage blocked: nothing was stored there.
  }
  dispatchChange(null);
}

type Listener = (consent: ConsentRecord | null) => void;
const listeners = new Set<Listener>();

function onConsentChange(event: CustomEvent<ConsentChangeDetail>): void {
  const consent = event.detail && 'consent' in event.detail ? event.detail.consent : getConsent();
  listeners.forEach((listener) => listener(consent));
}

/** Another tab saved or cleared the choice: re-broadcast it here as a `consentchange` event. */
function onStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== CONSENT_STORAGE_KEY) return;
  memoryOnly = false;
  dispatchChange(getConsent());
}

/** Calls `listener` after every change (this tab or another). Returns the unsubscribe function. */
export function subscribeConsent(listener: Listener): () => void {
  if (typeof window === 'undefined') return () => {};
  listeners.add(listener);
  if (listeners.size === 1) {
    window.addEventListener(CONSENT_CHANGE_EVENT, onConsentChange);
    window.addEventListener('storage', onStorage);
  }
  return () => {
    if (!listeners.delete(listener) || listeners.size > 0) return;
    window.removeEventListener(CONSENT_CHANGE_EVENT, onConsentChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** Opens the cookie preferences dialog of the mounted <CookieConsent> (e.g. from a footer link). */
export function openConsentPreferences(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(CONSENT_OPEN_EVENT));
}
