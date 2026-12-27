/**
 * The server shell: the same app, built to be served by a CheapHunter Forecast server from its own origin (under
 * /next/ while the server's old web pages stay at /). `npm run build:server` -> dist-server/.
 *
 * One codebase, two shells: the forecast screens (This week, Season log, Share, Upload, Storage) are the phone app's
 * own views. A few modules are swapped for server-shell versions (SHIMS) so nothing phone-only comes along:
 * no SQLite (the server is the store, and nothing is kept in this browser), no in-app server page, and a page frame
 * with the shell's navigation. The map, land, parcel, contacts and tracks code is never imported; the build fails if
 * any of it (or a third-party host) gets into the bundle (scripts/build/checkServerBundle.mjs, run after the build).
 * No service worker: the server is the data, and a cached shell could run old code against a newer server.
 */
import vue from '@vitejs/plugin-vue';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import license from 'rollup-plugin-license';
import { defineConfig, type Plugin } from 'vite';

/** Ionic's custom-element modules (as in vite.config.ts: side-effect free, so unused ones are left out). */
const IONIC_COMPONENTS = /[\\/]node_modules[\\/]@ionic[\\/]core[\\/]components[\\/]/;

const SRC = fileURLToPath(new URL('./src', import.meta.url));
const OUT = fileURLToPath(new URL('./dist-server', import.meta.url));

/** Module (path under src, without extension) -> its server-shell replacement. */
export const SHIMS: Record<string, string> = {
  'lib/db': 'server/shims/db.ts',
  'lib/platform/serverPage': 'server/shims/serverPage.ts',
  'components/ui/AppPage': 'server/shims/AppPage.vue',
  'components/ui/UiCols': 'server/shims/UiCols.vue',
  'components/BestSitCard': 'server/shims/BestSitCard.vue',
};

function shims(): Plugin {
  const table = new Map(Object.entries(SHIMS).map(([from, to]) => [resolve(SRC, from), resolve(SRC, to)]));
  return {
    name: 'chf-server-shims',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer || importer.includes('/src/server/shims/')) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      // only the module itself: a .vue file's own parts (?vue&type=script...) belong to that file, whoever loads it
      if (!r || r.id.includes('?')) return null;
      const bare = r.id.replace(/\.(ts|vue)$/, '');
      const to = table.get(bare);
      return to ? to : null;
    },
  };
}

/**
 * server.html is the shell's index.html in the output. Also writes .modules: every source module in the build, for
 * the bundle check (a dotfile: the server never serves it).
 */
function indexName(): Plugin {
  return {
    name: 'chf-server-index',
    enforce: 'post',
    generateBundle(_o, bundle) {
      const page = bundle['server.html'];
      if (page) page.fileName = 'index.html';
      const ids = new Set<string>();
      for (const c of Object.values(bundle)) if (c.type === 'chunk') for (const id of c.moduleIds) ids.add(id.replace(/\\/g, '/').replace(/\?.*$/, ''));
      this.emitFile({ type: 'asset', fileName: '.modules', source: [...ids].sort().join('\n') + '\n' });
    },
  };
}

export default defineConfig({
  base: '/next/',
  define: { 'import.meta.env.VITE_SHELL': JSON.stringify('server') },
  plugins: [
    shims(),
    vue(),
    indexName(),
    license({ thirdParty: { includePrivate: false, output: { file: join(OUT, 'third-party-licenses.txt') } } }),
  ],
  resolve: { alias: { '@': SRC } },
  publicDir: false,
  build: {
    outDir: OUT,
    emptyOutDir: true,
    target: 'es2022',
    sourcemap: false,
    assetsInlineLimit: 0,
    rolldownOptions: {
      input: fileURLToPath(new URL('./server.html', import.meta.url)),
      treeshake: { moduleSideEffects: (id) => !IONIC_COMPONENTS.test(id) },
    },
  },
});
