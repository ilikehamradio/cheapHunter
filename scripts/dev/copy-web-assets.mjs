// Copies the SQLite WebAssembly build used by jeep-sqlite (browser dev only) into public/.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';

const src = 'node_modules/sql.js/dist/sql-wasm.wasm';
if (existsSync(src)) {
  mkdirSync('public/assets', { recursive: true });
  copyFileSync(src, 'public/assets/sql-wasm.wasm');
}
