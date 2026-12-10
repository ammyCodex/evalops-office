import { defineConfig } from 'vitest/config';

// integration tests need a running server: npx wrangler dev --var GRACE_MS:8000
export default defineConfig({ test: { include: ['tests/integration/**/*.int.ts'], testTimeout: 30_000, fileParallelism: false } });
