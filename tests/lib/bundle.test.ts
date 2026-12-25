// @vitest-environment node
// The start-up bundle keeps only the Ionic components the app uses. @ionic/core/components says it is side-effect
// free in its own package.json, which the bundler doesn't read, so without this every component (~1 MB: date
// pickers, text areas, menus...) was loaded and parsed at every start.
import config, { IONIC_COMPONENTS } from '../../vite.config';

const sideEffects = (config.build?.rolldownOptions?.treeshake as { moduleSideEffects: (id: string) => boolean })
  .moduleSideEffects;

test('Ionic component modules are side-effect free (unused ones are left out)', () => {
  for (const id of [
    '/x/node_modules/@ionic/core/components/ion-datetime.js',
    '/x/node_modules/@ionic/core/components/p-BVzMZT05.js',
    'C:\\x\\node_modules\\@ionic\\core\\components\\ion-input.js',
  ]) {
    expect(IONIC_COMPONENTS.test(id)).toBe(true);
    expect(sideEffects(id)).toBe(false);
  }
});

test('everything else keeps its side effects (CSS, polyfills, the app itself)', () => {
  for (const id of [
    '/x/node_modules/@ionic/vue/css/core.css',
    '/x/node_modules/@ionic/core/dist/esm/index.js',
    '/x/node_modules/maplibre-gl/dist/maplibre-gl.css',
    '/x/node_modules/jeep-sqlite/dist/esm/jeep-sqlite.entry.js',
    '/x/src/main.ts',
    '/x/src/components/ui/MdiIcon.vue',
  ]) expect(sideEffects(id)).toBe(true);
});

test('the backup code (zip, encryption) is not loaded at start-up, only when a backup is made', async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../../src/lib/autoBackup.ts', import.meta.url), 'utf8');
  // main.ts imports autoBackup at start: it may only take types from backup statically.
  for (const m of src.matchAll(/^import\s+(type\s+)?[^;]*from\s+'\.\/backup';/gm)) expect(m[1]).toBe('type ');
  expect(src).toMatch(/import\('\.\/backup'\)/);
});
