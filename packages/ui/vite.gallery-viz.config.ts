/**
 * Dev-only gallery for the ui-viz components (charts, pose rendering, icons). Never shipped.
 *   dev:     npx vite --config vite.gallery-viz.config.ts            (from packages/ui, port 4183)
 *   build:   npx vite build --config vite.gallery-viz.config.ts      (→ .agent-builds/ui-viz/gallery)
 *   preview: npx vite preview --config vite.gallery-viz.config.ts
 * Set MG_VITE_CACHE_DIR (relative to the current directory) to use a private dependency cache.
 */
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const repoRoot = here('../..');

export default defineConfig({
  root: here('./gallery-viz'),
  base: './',
  plugins: [react()],
  cacheDir: process.env.MG_VITE_CACHE_DIR
    ? path.resolve(process.env.MG_VITE_CACHE_DIR)
    : path.join(repoRoot, 'node_modules/.vite-ui-viz'),
  server: { port: 4183, strictPort: true, fs: { allow: [repoRoot] } },
  preview: { port: 4183, strictPort: true },
  build: {
    outDir: path.join(repoRoot, '.agent-builds/ui-viz/gallery'),
    emptyOutDir: true,
    target: 'es2022',
  },
});
