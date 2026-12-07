// Lets plain Node run the app's TypeScript lib (e.g. scripts/dev/check-sources.ts):
// Node strips the types itself; this hook adds the missing ".ts" to extensionless relative imports,
// and loads packages that only ship ESM through "module" (as Vite does) from that entry.
import { existsSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const MODULE_ENTRY = new Set(['mgrs']);

registerHooks({
  resolve(spec, ctx, next) {
    if (MODULE_ENTRY.has(spec)) {
      const pkg = require.resolve(`${spec}/package.json`);
      return next(new URL(require(pkg).module, `file://${pkg}`).href, ctx);
    }
    if ((spec.startsWith('.') || spec.startsWith('/')) && !/\.[cm]?[jt]s$/.test(spec) && ctx.parentURL?.startsWith('file:')) {
      for (const ext of ['.ts', '/index.ts']) {
        const url = new URL(spec + ext, ctx.parentURL);
        if (existsSync(fileURLToPath(url))) return next(url.href, ctx);
      }
    }
    return next(spec, ctx);
  },
});
