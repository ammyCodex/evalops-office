import { defineConfig } from 'vite';

// client lives in client/, builds to dist/ (served by the Worker as static assets)
export default defineConfig({
  root: 'client',
  publicDir: 'public',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: { proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true }, '/api': 'http://127.0.0.1:8787' } },
  test: { root: '.', include: ['tests/**/*.test.ts'] },
} as never);
