// Copies the SQLite WebAssembly build used by jeep-sqlite (the browser / web app database) into public/.
// It must be the sql.js build jeep-sqlite was made with (pinned in package.json "overrides"), so
// resolve sql.js the way jeep-sqlite does: npm may install it inside jeep-sqlite's own folder.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
let src;
try {
  const fromJeep = createRequire(require.resolve('jeep-sqlite/package.json'));
  src = join(dirname(fromJeep.resolve('sql.js/package.json')), 'dist', 'sql-wasm.wasm');
} catch {
  console.warn('copy-web-assets: sql.js not found; the web app database will not load');
  process.exit(0);
}
mkdirSync('public/assets', { recursive: true });
copyFileSync(src, 'public/assets/sql-wasm.wasm');
