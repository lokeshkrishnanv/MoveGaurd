/**
 * Privacy-conscious campaign attribution (docs/ARCHITECTURE.md §7).
 * utm_* parameters of the landing URL are stored in sessionStorage only after the visitor allows
 * "attribution" in cookie preferences, and removed as soon as that consent is withdrawn.
 * appLink() (config.ts) forwards what is stored to the app, together with mg_attr=1, while consent holds; the app
 * records utm_* only when that marker is present. Page-view statistics (analytics.ts) never receive them.
 */
import { hasAttributionConsent, subscribeConsent } from '@moveguard/ui';
import { ATTRIBUTION_STORAGE_KEY } from '../config';

export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
export type UtmKey = (typeof UTM_KEYS)[number];
export type Attribution = Partial<Record<UtmKey, string>>;

const MAX_LENGTH = 100;

function sessionStore(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null; // storage blocked by browser settings
  }
}

/** Extracts the allowed utm_* parameters (trimmed, 1–100 characters) from a query string. */
export function parseUtm(search: string): Attribution | null {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const found: Attribution = {};
  for (const key of UTM_KEYS) {
    const value = params.get(key)?.trim();
    if (value && value.length <= MAX_LENGTH) found[key] = value;
  }
  return Object.keys(found).length > 0 ? found : null;
}

export function readAttribution(storage: Storage | null = sessionStore()): Attribution | null {
  try {
    const raw = storage?.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!raw) return null;
    const value: unknown = JSON.parse(raw);
    return value && typeof value === 'object' ? (value as Attribution) : null;
  } catch {
    return null;
  }
}

/**
 * Stores the landing URL's utm_* parameters, but only with consent. Returns true when something was stored.
 * A later visit without parameters keeps what this tab already stored.
 */
export function captureAttribution(search: string, consented: boolean, storage: Storage | null = sessionStore()): boolean {
  if (!consented || !storage) return false;
  const found = parseUtm(search);
  if (!found) return false;
  try {
    storage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(found));
    return true;
  } catch {
    return false;
  }
}

export function clearAttribution(storage: Storage | null = sessionStore()): void {
  try {
    storage?.removeItem(ATTRIBUTION_STORAGE_KEY);
  } catch {
    /* nothing stored */
  }
}

/**
 * Starts consent-gated attribution for this page view: captures now if consent already exists, captures later
 * when consent is given (from the URL the visitor landed on), clears when consent is withdrawn or reset.
 * Returns the unsubscribe function.
 */
export function startAttribution(landingSearch: string, storage: Storage | null = sessionStore()): () => void {
  const apply = (allowed: boolean) => {
    if (allowed) captureAttribution(landingSearch, true, storage);
    else clearAttribution(storage);
  };
  apply(hasAttributionConsent());
  return subscribeConsent((consent) => apply(consent?.attribution === true));
}
