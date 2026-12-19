/**
 * Privacy-conscious attribution (docs/ARCHITECTURE.md §7). The landing site forwards utm_* parameters to the app only
 * when the visitor allowed attribution there, and then adds mg_attr=1 (cross-site contract). On the first page load
 * the app records utm_* only when that marker is present: validated, kept in sessionStorage for this tab only, and
 * with a cloud account written once into the profile at the end of onboarding (device-only profiles never keep them).
 * utm_* and the marker are removed from the address bar either way. No cookies; page-view statistics
 * (services/analytics) never receive these parameters.
 */
import { ATTRIBUTION_STORAGE_KEY } from '../../config';
import { UTM_KEYS, type UtmKey } from './profile';

export type Attribution = Partial<Record<UtmKey, string>>;

/** Added by the landing site's appLink() only when it forwards utm_* with the visitor's consent. */
export const ATTRIBUTION_MARKER = 'mg_attr';

const isUtmParam = (key: string): boolean => key.toLowerCase().startsWith('utm_');
const isMarkerParam = (key: string): boolean => key.toLowerCase() === ATTRIBUTION_MARKER;

const MAX_LENGTH = 100;
// Printable text only: no control characters, angle brackets, quotes or backslashes.
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f<>"'`\\]/;

export function cleanAttributionValue(raw: string | null): string | null {
  if (raw === null) return null;
  const value = raw.trim();
  if (!value || value.length > MAX_LENGTH || UNSAFE.test(value)) return null;
  return value;
}

/** Valid utm_* values from a query string, or null when there are none. */
export function parseAttribution(search: string): Attribution | null {
  const params = new URLSearchParams(search);
  const out: Attribution = {};
  for (const key of UTM_KEYS) {
    const value = cleanAttributionValue(params.get(key));
    if (value) out[key] = value;
  }
  return Object.keys(out).length ? out : null;
}

function storage(): Storage | null {
  try {
    return window.sessionStorage;
  } catch {
    return null;
  }
}

export function readAttribution(): Attribution | null {
  try {
    const raw = storage()?.getItem(ATTRIBUTION_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const out: Attribution = {};
    for (const key of UTM_KEYS) {
      const value = cleanAttributionValue(typeof (parsed as Record<string, unknown>)[key] === 'string' ? ((parsed as Record<string, string>)[key]) : null);
      if (value) out[key] = value;
    }
    return Object.keys(out).length ? out : null;
  } catch {
    return null;
  }
}

export function clearAttribution(): void {
  try {
    storage()?.removeItem(ATTRIBUTION_STORAGE_KEY);
  } catch {
    // ignore
  }
}

/**
 * Runs once at start-up, before the router reads the URL. With mg_attr=1 (the visitor allowed attribution on the
 * landing site) it keeps the first attribution seen in this tab; without it, utm_* values are ignored. Every utm_*
 * parameter and the marker are stripped from the address bar either way (other parameters and the hash are kept).
 */
export function captureAttribution(win: Window = window): Attribution | null {
  const url = new URL(win.location.href);
  const keys = [...url.searchParams.keys()];
  if (!keys.some((k) => isUtmParam(k) || isMarkerParam(k))) return null;
  const consented = url.searchParams.getAll(ATTRIBUTION_MARKER).includes('1');
  const found = consented ? parseAttribution(url.search) : null;
  if (found && !readAttribution()) {
    try {
      storage()?.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(found));
    } catch {
      // Storage unavailable: attribution is simply not recorded.
    }
  }
  for (const key of keys) {
    if (isUtmParam(key) || isMarkerParam(key)) url.searchParams.delete(key);
  }
  win.history.replaceState(win.history.state, '', url.pathname + url.search + url.hash);
  return found;
}
