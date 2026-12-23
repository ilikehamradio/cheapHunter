import vue from '@vitejs/plugin-vue';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import license from 'rollup-plugin-license';
import { defineConfig } from 'vitest/config';
import { serviceWorker, THIRD_PARTY_FILE } from './scripts/build/serviceWorker';

export default defineConfig({
  // WEB_BASE=/cheapHunter/ for the GitHub Pages web app; the phone apps load from the root
  base: process.env.WEB_BASE || '/',
  plugins: [
    vue(),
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
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 2500 },
  test: {
    globals: true,
    environment: 'happy-dom',
    include: ['tests/**/*.test.ts'],
    exclude: ['tests/live/**', 'node_modules/**'],
    setupFiles: ['tests/setup.ts'],
    coverage: { include: ['src/**/*.{ts,vue}'] },
  },
});
