/// <reference types="vite/client" />

/** Injected at build time from MOVEGUARD_LANDING_URL / MOVEGUARD_APP_URL (vite.config.ts). */
declare const __MG_LANDING_URL__: string;
declare const __MG_APP_URL__: string;

interface ImportMetaEnv {
  readonly VITE_SUPPORT_EMAIL?: string;
  /** "true" in Vercel builds (scripts/deploy-vercel.mjs): mounts Vercel Web Analytics, whose script exists only there. */
  readonly VITE_VERCEL_ANALYTICS?: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
