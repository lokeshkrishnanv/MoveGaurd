/**
 * Privacy-conscious attribution (docs/ARCHITECTURE.md §7): utm_* parameters on the first page load are validated,
 * kept in sessionStorage for this tab only, removed from the address bar, and written once into the profile at the
 * end of onboarding. No cookies; page-view statistics (services/analytics) never receive these parameters.
 */
import { ATTRIBUTION_STORAGE_KEY } from '../../config';
import { UTM_KEYS, type UtmKey } from './profile';

export type Attribution = Partial<Record<UtmKey, string>>;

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
 * Runs once at start-up, before the router reads the URL. Keeps the first attribution seen in this tab and strips
 * every utm_* parameter from the address bar (other parameters and the hash are kept).
 */
export function captureAttribution(win: Window = window): Attribution | null {
  const url = new URL(win.location.href);
  const hasUtm = [...url.searchParams.keys()].some((k) => k.toLowerCase().startsWith('utm_'));
  if (!hasUtm) return null;
  const found = parseAttribution(url.search);
  if (found && !readAttribution()) {
    try {
      storage()?.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(found));
    } catch {
      // Storage unavailable: attribution is simply not recorded.
    }
  }
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key);
  }
  win.history.replaceState(win.history.state, '', url.pathname + url.search + url.hash);
  return found;
}
