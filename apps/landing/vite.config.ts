import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { META_END, META_START, PAGE_META, pageMetaTags, type PageMetaEntry } from './src/pageMeta';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** Static HTML written next to index.html after a build: one per route, each with its own head tags. */
const ROUTE_FILES: readonly [file: string, page: PageMetaEntry][] = [
  ['privacy.html', PAGE_META.privacy],
  ['terms.html', PAGE_META.terms],
  ['404.html', PAGE_META.notFound],
];

/**
 * Social and search metadata for crawlers that do not run JavaScript: replaces the `<!-- mg:page-meta -->` marker
 * in index.html with the home page's tags (absolute URLs built from MOVEGUARD_LANDING_URL), then, after a build,
 * writes privacy.html, terms.html and 404.html with their own title, description, canonical URL and robots tags.
 */
function siteMeta(siteUrl: string): Plugin {
  let outDir = '';
  let isBuild = false;
  return {
    name: 'moveguard-site-meta',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
      isBuild = config.command === 'build';
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.includes(META_START) ? html.replace(META_START, pageMetaTags(PAGE_META.home, siteUrl)) : html;
      },
    },
    closeBundle() {
      if (!isBuild) return;
      const indexPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) return;
      const html = fs.readFileSync(indexPath, 'utf8');
      const start = html.indexOf(META_START);
      const end = html.indexOf(META_END, start);
      if (start < 0 || end < 0) throw new Error('moveguard-site-meta: the page-meta block is missing from the built index.html');
      for (const [file, page] of ROUTE_FILES) {
        const routeHtml = html.slice(0, start) + pageMetaTags(page, siteUrl) + html.slice(end + META_END.length);
        fs.writeFileSync(path.join(outDir, file), routeHtml);
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  // Only MOVEGUARD_LANDING_URL / MOVEGUARD_APP_URL are injected (as constants); VITE_* follow Vite's normal rules.
  const env = loadEnv(mode, repoRoot, ['MOVEGUARD_', 'VITE_']);
  const landingUrl = env.MOVEGUARD_LANDING_URL || 'http://localhost:5173';
  return {
    envDir: repoRoot,
    plugins: [react(), siteMeta(landingUrl)],
    cacheDir: process.env.MG_VITE_CACHE_DIR ?? 'node_modules/.vite',
    define: {
      __MG_LANDING_URL__: JSON.stringify(landingUrl),
      __MG_APP_URL__: JSON.stringify(env.MOVEGUARD_APP_URL || 'http://localhost:5174'),
    },
    server: { port: 5173, strictPort: true },
    preview: { port: 4173 },
    build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
  };
});
