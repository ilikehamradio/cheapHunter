// Live checks against the real public data services (network required). `npm run test:live`
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { globals: true, environment: 'node', include: ['tests/live/**/*.test.ts'], testTimeout: 120000, fileParallelism: false },
});
