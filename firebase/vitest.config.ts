import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

/**
 * Firestore rules tests. Run from the repository root:
 *   npx vitest run --config firebase/vitest.config.ts
 *
 * tests/rules.test.ts needs the Cloud Firestore emulator (Java + firebase-tools) and is skipped when
 * FIRESTORE_EMULATOR_HOST / FIREBASE_EMULATOR_HUB are not set. tests/rules-static.test.ts runs anywhere.
 * See docs/DEPLOYMENT.md §12 for the emulator command.
 */
export default defineConfig({
  // Keep Vitest's cache in the root node_modules instead of creating firebase/node_modules.
  cacheDir: fileURLToPath(new URL('../node_modules/.vite-firebase', import.meta.url)),
  test: {
    name: 'firebase',
    root: fileURLToPath(new URL('.', import.meta.url)),
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The emulator is shared state: run files one after another.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
});
