/** Landing-site configuration. URLs come from MOVEGUARD_LANDING_URL / MOVEGUARD_APP_URL at build time. */
import { hasAttributionConsent } from '@moveguard/ui';

export const LANDING_URL: string = __MG_LANDING_URL__;
export const APP_URL: string = __MG_APP_URL__;

/** Genuine support contact; contact UI renders only when this is configured. Never invent one. */
export const SUPPORT_EMAIL: string | null = (import.meta.env.VITE_SUPPORT_EMAIL ?? '').trim() || null;

/** sessionStorage key holding consented UTM attribution (written by lib/attribution only after consent). */
export const ATTRIBUTION_STORAGE_KEY = 'mg-attribution';

/**
 * Query parameter the app requires before it records utm_* (cross-site contract): the landing site adds
 * mg_attr=1 only when it forwards attribution, which it does only with the visitor's consent.
 */
export const ATTRIBUTION_MARKER = 'mg_attr';

const UTM_PARAM = /^utm_(source|medium|campaign|term|content)$/;

/**
 * Build a link into the main application, carrying the current theme and (only if the visitor allowed
 * attribution) the captured UTM parameters plus mg_attr=1. `extra` cannot add utm_* or the marker.
 */
export function appLink(path: string = '/', extra: Record<string, string> = {}): string {
  const url = new URL(path, APP_URL.endsWith('/') ? APP_URL : APP_URL + '/');
  if (typeof document !== 'undefined') {
    const theme = document.documentElement.getAttribute('data-theme');
    if (theme === 'light' || theme === 'dark') url.searchParams.set('theme', theme);
  }
  let forwarded = 0;
  try {
    const raw = hasAttributionConsent() && typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY) : null;
    if (raw) {
      const params = JSON.parse(raw) as Record<string, unknown>;
      for (const [k, v] of Object.entries(params)) {
        if (UTM_PARAM.test(k) && typeof v === 'string' && v.length <= 100) {
          url.searchParams.set(k, v);
          forwarded++;
        }
      }
    }
  } catch {
    /* ignore malformed attribution */
  }
  if (forwarded > 0) url.searchParams.set(ATTRIBUTION_MARKER, '1');
  for (const [k, v] of Object.entries(extra)) {
    if (!UTM_PARAM.test(k) && k !== ATTRIBUTION_MARKER) url.searchParams.set(k, v);
  }
  return url.toString();
}

/**
 * "Last updated" date of each legal page (ISO yyyy-mm-dd). The visible date and the <time dateTime> both come from
 * here. Change a document's date whenever its content changes, and keep the app's PRIVACY_VERSION / TERMS_VERSION
 * (apps/app/src/config.ts) equal to these.
 */
export const LEGAL_UPDATED = {
  privacy: '2026-12-19',
  terms: '2026-12-14',
} as const satisfies Record<'privacy' | 'terms', string>;

/** An ISO date as shown on the legal pages, e.g. "19 December 2026" (formatted in UTC so it never shifts by a day). */
export function formatLegalDate(iso: string): string {
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));
}

/** Short product description reused by the footer, metadata and social cards (defined with the page metadata). */
export { SITE_DESCRIPTION } from './pageMeta';

/** Absolute URL of a landing-site path (canonical links and social metadata). */
export function siteUrl(path: string = '/'): string {
  return new URL(path, LANDING_URL.endsWith('/') ? LANDING_URL : LANDING_URL + '/').toString();
}
