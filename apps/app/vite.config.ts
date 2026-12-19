import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { serviceWorkerPlugin } from './src/sw/vitePlugin';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

const escapeAttr = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Link-preview tags that need absolute URLs (crawlers do not run JavaScript): replaces the `<!-- mg:app-meta -->`
 * marker in index.html with og:url, og:image and twitter:image built from MOVEGUARD_APP_URL. The image is the same
 * 1200x630 card as the landing site's (public/og-image.png).
 */
function appMeta(appUrl: string): Plugin {
  const base = escapeAttr(new URL(appUrl).href.replace(/\/+$/, ''));
  const tags = [
    `<meta property="og:url" content="${base}/" />`,
    `<meta property="og:image" content="${base}/og-image.png" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta property="og:image:alt" content="MoveGuard: Move better. Understand your movement. A simulated skeleton with knee alignment lines." />',
    `<meta name="twitter:image" content="${base}/og-image.png" />`,
  ].join('\n    ');
  return {
    name: 'moveguard-app-meta',
    transformIndexHtml: {
      order: 'pre',
      handler: (html) => html.replace('<!-- mg:app-meta -->', tags),
    },
  };
}

export default defineConfig(({ mode }) => {
  // Only MOVEGUARD_LANDING_URL / MOVEGUARD_APP_URL are injected (as constants); VITE_* follow Vite's normal rules.
  const env = loadEnv(mode, repoRoot, ['MOVEGUARD_', 'VITE_']);
  const appUrl = env.MOVEGUARD_APP_URL || 'http://localhost:5174';
  return {
    envDir: repoRoot,
    // serviceWorkerPlugin runs on `vite build` only: it writes /sw.js with the build's precache manifest (src/sw).
    plugins: [react(), appMeta(appUrl), serviceWorkerPlugin()],
    cacheDir: process.env.MG_VITE_CACHE_DIR ?? 'node_modules/.vite',
    define: {
      __MG_LANDING_URL__: JSON.stringify(env.MOVEGUARD_LANDING_URL || 'http://localhost:5173'),
      __MG_APP_URL__: JSON.stringify(appUrl),
    },
    server: { port: 5174, strictPort: true },
    preview: { port: 4174 },
    optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
    build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
  };
});
