// Runs only the TypeScript oracle generator in this folder (see generate.test.ts), never the repository's projects.
import { fileURLToPath } from 'node:url';

export default {
  cacheDir: fileURLToPath(new URL('../../../../../node_modules/.vite-parity-oracle', import.meta.url)),
  test: { include: ['generate.test.ts'], environment: 'node' },
};
