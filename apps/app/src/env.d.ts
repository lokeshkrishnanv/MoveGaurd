/// <reference types="vite/client" />

/** Injected at build time from MOVEGUARD_LANDING_URL / MOVEGUARD_APP_URL (vite.config.ts). */
declare const __MG_LANDING_URL__: string;
declare const __MG_APP_URL__: string;

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_ENABLE_LOCAL_DEVICE_MODE?: string;
  readonly VITE_SUPPORT_EMAIL?: string;
  /** "true" to call the AI functions from a localhost page (only when they run locally, e.g. `vercel dev`). */
  readonly VITE_AI_LOCAL_FUNCTIONS?: string;
  /** "true" in Vercel builds (scripts/deploy-vercel.mjs): mounts Vercel Web Analytics, whose script exists only there. */
  readonly VITE_VERCEL_ANALYTICS?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
