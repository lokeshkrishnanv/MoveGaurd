import { defineConfig } from 'vitest/config';

export default defineConfig({
  define: {
    __MG_LANDING_URL__: JSON.stringify('http://localhost:5173'),
    __MG_APP_URL__: JSON.stringify('http://localhost:5174'),
  },
  test: {
    name: 'app',
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    setupFiles: [],
  },
});
