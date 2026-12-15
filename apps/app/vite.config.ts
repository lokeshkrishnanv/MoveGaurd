import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig(({ mode }) => {
  // Only MOVEGUARD_LANDING_URL / MOVEGUARD_APP_URL are injected (as constants); VITE_* follow Vite's normal rules.
  const env = loadEnv(mode, repoRoot, ['MOVEGUARD_', 'VITE_']);
  return {
    envDir: repoRoot,
    plugins: [react()],
    cacheDir: process.env.MG_VITE_CACHE_DIR ?? 'node_modules/.vite',
    define: {
      __MG_LANDING_URL__: JSON.stringify(env.MOVEGUARD_LANDING_URL || 'http://localhost:5173'),
      __MG_APP_URL__: JSON.stringify(env.MOVEGUARD_APP_URL || 'http://localhost:5174'),
    },
    server: { port: 5174, strictPort: true },
    preview: { port: 4174 },
    optimizeDeps: { exclude: ['@mediapipe/tasks-vision'] },
    build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
  };
});
