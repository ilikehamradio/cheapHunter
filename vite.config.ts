import vue from '@vitejs/plugin-vue';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import license from 'rollup-plugin-license';
import { defineConfig } from 'vitest/config';
import { safeStore } from './scripts/build/safeStore';
import { serviceWorker, THIRD_PARTY_FILE } from './scripts/build/serviceWorker';

/** Ionic's custom-element modules (they only define components when the code that uses one asks). */
export const IONIC_COMPONENTS = /[\\/]node_modules[\\/]@ionic[\\/]core[\\/]components[\\/]/;

export default defineConfig({
  // WEB_BASE=/cheapHunter/ for the GitHub Pages web app; the phone apps load from the root
  base: process.env.WEB_BASE || '/',
  plugins: [
    vue(),
    safeStore(),
    serviceWorker(),
    license({
      thirdParty: {
        includePrivate: false,
        output: { file: join(fileURLToPath(new URL('./dist', import.meta.url)), THIRD_PARTY_FILE) },
      },
    }),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: true, port: 5173, watch: { ignored: ['**/android/**'] } },
  build: {
    target: 'es2022',
    sourcemap: true,
    chunkSizeWarningLimit: 2500,
    rolldownOptions: {
      // @ionic/core/components marks itself side-effect free in its own package.json, but the bundler reads only
      // @ionic/core's (which says nothing), so every Ionic component (~1 MB) landed in the start-up chunk.
      treeshake: { moduleSideEffects: (id) => !IONIC_COMPONENTS.test(id) },
    },
  },
  test: {
    globals: true,
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/live/**', 'node_modules/**'],
    setupFiles: ['tests/setup.ts'],
    coverage: { include: ['src/**/*.{ts,vue}'] },
  },
});
