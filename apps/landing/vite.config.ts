import { createServer, defineConfig, loadEnv, type Plugin, type ResolvedConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { META_END, META_START, PAGE_META, pageMetaTags, type PageMetaEntry } from './src/pageMeta';
import { injectShell, type ShellRoute } from './src/prerender/inject';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

/** Static HTML written by a build: one file per route, each with its own head tags and static page. */
const ROUTE_FILES: readonly [file: string, page: PageMetaEntry, route: ShellRoute][] = [
  ['index.html', PAGE_META.home, 'home'],
  ['privacy.html', PAGE_META.privacy, 'privacy'],
  ['terms.html', PAGE_META.terms, 'terms'],
  ['404.html', PAGE_META.notFound, 'notFound'],
];

/** Module that renders the static pages (server-safe: no three.js, no browser APIs). */
const SHELL_ENTRY = '/src/prerender/render.tsx';

/**
 * Renders the static page of every route with react-dom/server. The modules go through Vite's own SSR pipeline with
 * this same config and mode, so build-time constants (__MG_APP_URL__) and env values match the client bundle.
 */
async function renderShells(config: ResolvedConfig): Promise<Map<ShellRoute, string>> {
  const server = await createServer({
    configFile: config.configFile ?? false,
    root: config.root,
    mode: config.mode,
    logLevel: 'error',
    cacheDir: path.join(config.cacheDir, 'prerender'),
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const { renderShell } = (await server.ssrLoadModule(SHELL_ENTRY)) as { renderShell: (route: ShellRoute) => string };
    return new Map(ROUTE_FILES.map(([, , route]) => [route, renderShell(route)]));
  } finally {
    await server.close();
  }
}

/**
 * Social and search metadata, and real content, for visitors and crawlers before any JavaScript runs: replaces the
 * `<!-- mg:page-meta -->` marker in index.html with the home page's tags (absolute URLs built from
 * MOVEGUARD_LANDING_URL); after a build, rewrites index.html and writes privacy.html, terms.html and 404.html, each
 * with its own title, description, canonical URL and robots tags, and with the route's static page in #root
 * (src/prerender), which React replaces when it starts.
 */
function siteMeta(siteUrl: string): Plugin {
  let config: ResolvedConfig | null = null;
  return {
    name: 'moveguard-site-meta',
    configResolved(resolved) {
      config = resolved;
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        return html.includes(META_START) ? html.replace(META_START, pageMetaTags(PAGE_META.home, siteUrl)) : html;
      },
    },
    async closeBundle() {
      if (!config || config.command !== 'build' || this.environment.name !== 'client') return;
      const outDir = path.resolve(config.root, config.build.outDir);
      const indexPath = path.join(outDir, 'index.html');
      if (!fs.existsSync(indexPath)) return;
      const html = fs.readFileSync(indexPath, 'utf8');
      const start = html.indexOf(META_START);
      const end = html.indexOf(META_END, start);
      if (start < 0 || end < 0) throw new Error('moveguard-site-meta: the page-meta block is missing from the built index.html');
      const shells = await renderShells(config);
      for (const [file, page, route] of ROUTE_FILES) {
        const routeHtml = html.slice(0, start) + pageMetaTags(page, siteUrl) + html.slice(end + META_END.length);
        fs.writeFileSync(path.join(outDir, file), injectShell(routeHtml, route, shells.get(route)!));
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
