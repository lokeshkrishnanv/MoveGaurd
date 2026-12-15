/**
 * Dev-only component gallery for visual checks and screenshots (never shipped).
 *   cd packages/ui && MG_VITE_CACHE_DIR=node_modules/.vite-ui-components npx vite --config vite.gallery.config.ts --port 4181 --strictPort
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../..');

export default defineConfig({
  root: path.join(here, 'gallery'),
  plugins: [react()],
  // A private cache per agent/tool (relative values resolve from the repo root).
  cacheDir: path.resolve(repoRoot, process.env.MG_VITE_CACHE_DIR ?? 'node_modules/.vite-ui-components'),
  server: { port: 4181, strictPort: true },
  preview: { port: 4181, strictPort: true },
  build: {
    outDir: path.join(repoRoot, '.agent-builds/ui-components/gallery'),
    emptyOutDir: true,
    target: 'es2022',
  },
});
