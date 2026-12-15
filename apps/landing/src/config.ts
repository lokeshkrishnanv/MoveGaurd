/** Landing-site configuration. URLs come from MOVEGUARD_LANDING_URL / MOVEGUARD_APP_URL at build time. */
export const LANDING_URL: string = __MG_LANDING_URL__;
export const APP_URL: string = __MG_APP_URL__;

/** Genuine support contact; contact UI renders only when this is configured. Never invent one. */
export const SUPPORT_EMAIL: string | null = (import.meta.env.VITE_SUPPORT_EMAIL ?? '').trim() || null;

/** sessionStorage key holding consented UTM attribution (written by lib/attribution only after consent). */
export const ATTRIBUTION_STORAGE_KEY = 'mg-attribution';

/**
 * Build a link into the main application, carrying the current theme and (only if the visitor allowed
 * attribution) the captured UTM parameters.
 */
export function appLink(path: string = '/', extra: Record<string, string> = {}): string {
  const url = new URL(path, APP_URL.endsWith('/') ? APP_URL : APP_URL + '/');
  if (typeof document !== 'undefined') {
    const theme = document.documentElement.getAttribute('data-theme');
    if (theme === 'light' || theme === 'dark') url.searchParams.set('theme', theme);
  }
  try {
    const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY) : null;
    if (raw) {
      const params = JSON.parse(raw) as Record<string, unknown>;
      for (const [k, v] of Object.entries(params)) {
        if (/^utm_(source|medium|campaign|term|content)$/.test(k) && typeof v === 'string' && v.length <= 100) {
          url.searchParams.set(k, v);
        }
      }
    }
  } catch {
    /* ignore malformed attribution */
  }
  for (const [k, v] of Object.entries(extra)) url.searchParams.set(k, v);
  return url.toString();
}

/** Date shown on the legal pages ("Last updated"). Change it whenever their content changes. */
export const LEGAL_LAST_UPDATED = '14 December 2026';

/** Short product description reused by the footer, metadata and social cards. */
export const SITE_DESCRIPTION =
  'MoveGuard uses your phone or computer camera to screen jumping, squatting and running movement, explains what it sees in plain language and suggests corrective exercises. A movement-screening tool, not a diagnosis.';

/** Absolute URL of a landing-site path (canonical links and social metadata). */
export function siteUrl(path: string = '/'): string {
  return new URL(path, LANDING_URL.endsWith('/') ? LANDING_URL : LANDING_URL + '/').toString();
}
