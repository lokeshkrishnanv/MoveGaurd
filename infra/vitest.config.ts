import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Infrastructure tests (security headers, generated nginx templates, scripts/serve-static.mjs).
 * Run from the repository root: npx vitest run --config infra/vitest.config.ts
 */
export default defineConfig({
  // Keep Vitest's cache in the root node_modules instead of creating infra/node_modules.
  cacheDir: fileURLToPath(new URL('../node_modules/.vite-infra', import.meta.url)),
  test: {
    name: 'infra',
    root: fileURLToPath(new URL('.', import.meta.url)),
    environment: 'node',
    include: ['**/*.test.ts'],
  },
});
