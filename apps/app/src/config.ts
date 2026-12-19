/**
 * Typed runtime configuration and mode detection (docs/ARCHITECTURE.md §3).
 * Only public values live here; secrets never reach the browser.
 */
import { version as packageVersion } from '../package.json';

export type AppMode = 'cloud' | 'local' | 'unconfigured';

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

const env = import.meta.env;
const clean = (v: string | undefined): string => (v ?? '').trim();

export const LANDING_URL: string = __MG_LANDING_URL__;
export const APP_URL: string = __MG_APP_URL__;
export const SUPPORT_EMAIL: string | null = clean(env.VITE_SUPPORT_EMAIL) || null;

export const firebaseConfig: FirebaseWebConfig | null = (() => {
  const c = {
    apiKey: clean(env.VITE_FIREBASE_API_KEY),
    authDomain: clean(env.VITE_FIREBASE_AUTH_DOMAIN),
    projectId: clean(env.VITE_FIREBASE_PROJECT_ID),
    appId: clean(env.VITE_FIREBASE_APP_ID),
  };
  return c.apiKey && c.authDomain && c.projectId && c.appId ? c : null;
})();

export const API_BASE_URL: string | null = (() => {
  const v = clean(env.VITE_API_BASE_URL);
  return v ? v.replace(/\/+$/, '') : null;
})();

export const LOCAL_MODE_ALLOWED: boolean = clean(env.VITE_ENABLE_LOCAL_DEVICE_MODE).toLowerCase() !== 'false';

export const APP_MODE: AppMode = firebaseConfig && API_BASE_URL ? 'cloud' : LOCAL_MODE_ALLOWED ? 'local' : 'unconfigured';

/** Which pieces are missing, for the setup screen and docs. */
export function missingCloudConfig(): string[] {
  const missing: string[] = [];
  if (!clean(env.VITE_FIREBASE_API_KEY)) missing.push('VITE_FIREBASE_API_KEY');
  if (!clean(env.VITE_FIREBASE_AUTH_DOMAIN)) missing.push('VITE_FIREBASE_AUTH_DOMAIN');
  if (!clean(env.VITE_FIREBASE_PROJECT_ID)) missing.push('VITE_FIREBASE_PROJECT_ID');
  if (!clean(env.VITE_FIREBASE_APP_ID)) missing.push('VITE_FIREBASE_APP_ID');
  if (!API_BASE_URL) missing.push('VITE_API_BASE_URL');
  return missing;
}

/** Self-hosted MediaPipe assets (copied by scripts/copy-mediapipe.mjs and scripts/fetch-models.mjs). */
export const MEDIAPIPE_WASM_PATH = '/mediapipe/wasm';
export const POSE_MODELS = {
  full: '/models/pose_landmarker_full.task',
  lite: '/models/pose_landmarker_lite.task',
} as const;

/** Legal documents live on the landing site. */
export const PRIVACY_URL = new URL('/privacy', LANDING_URL).toString();
export const TERMS_URL = new URL('/terms', LANDING_URL).toString();

/**
 * A link to a page of the landing site that carries the app's current theme (?theme=light|dark; the landing site's
 * theme-init.js applies and removes it), because the two sites are separate origins and cannot share the stored
 * choice. Nothing else is added: no campaign parameters, no identifiers.
 */
export function landingLink(path: string, theme?: 'light' | 'dark' | null): string {
  const url = new URL(path, LANDING_URL);
  if (theme === 'light' || theme === 'dark') url.searchParams.set('theme', theme);
  return url.toString();
}
export const TERMS_VERSION = '2026-12-14';
/**
 * Date of the Privacy Policy the app asks people to accept. A change here is material: people who accepted an older
 * version are asked again (/consent) before they continue, and the AI coach notice is shown again.
 * 2026-12-19: describes the optional AI coach (Google Gemini, ElevenLabs) and anonymous page-visit counting.
 */
export const PRIVACY_VERSION = '2026-12-19';

/** App version shown in Settings and written into data exports. */
export const APP_VERSION: string = packageVersion;

/** sessionStorage key holding validated utm_* parameters from the first page load (docs/ARCHITECTURE.md §7). */
export const ATTRIBUTION_STORAGE_KEY = 'mg-attribution';
