import { defineConfig } from 'vite';

// client lives in client/, builds to dist/ (served by the Worker as static assets)
export default defineConfig({
  root: 'client',
  publicDir: 'public',
  build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: { proxy: { '/ws': { target: 'ws://127.0.0.1:8787', ws: true }, '/api': 'http://127.0.0.1:8787' } },
  test: {
    root: '.', include: ['tests/**/*.test.ts'],
    // logic that runs without a browser: room state machine, protocol, floor plan, movement, NPC brain, eval simulation
    coverage: { provider: 'v8', include: ['server/room.ts', 'shared/**/*.ts', 'client/src/npc/**', 'client/src/sim/**'], reporter: ['text', 'json-summary', 'html'], reportsDirectory: 'coverage' },
  },
} as never);
