#!/usr/bin/env node
/**
 * Lets VS Code's Expo Tools debugger attach to Metro (runs automatically after npm install).
 *
 * React Native's inspector proxy only accepts debugger WebSocket connections whose Origin
 * is a localhost URL. Expo Tools (1.6.3, the latest) connects through VS Code's js-debug,
 * which sends NO Origin header, so every attach is rejected with
 * "Connection from DevTools failed to be established for origin 'undefined'".
 *
 * This patch additionally accepts connections that have no Origin at all. Browsers always
 * send an Origin on WebSocket handshakes, so the check still blocks what it exists to block:
 * a web page in your browser hijacking the debugger. Idempotent; warns (never fails) if the
 * code has changed upstream.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MARKER = 'cheaphunter-patch: allow debuggers without an Origin header';
const FIND = /verifyClient: \(info\) => \{\n(\s*)if \(this\.#serverBaseUrl\.origin === info\.origin\) \{/;

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
let file;
try {
  const require = createRequire(join(root, 'package.json'));
  file = join(dirname(require.resolve('@react-native/dev-middleware')), 'inspector-proxy', 'InspectorProxy.js');
} catch {
  console.warn('[patch-inspector-origin] @react-native/dev-middleware not installed; skipping');
  process.exit(0);
}
if (!existsSync(file)) {
  console.warn(`[patch-inspector-origin] ${file} not found; skipping`);
  process.exit(0);
}

const src = readFileSync(file, 'utf8');
if (src.includes(MARKER)) {
  console.log('[patch-inspector-origin] already applied');
  process.exit(0);
}
if (!FIND.test(src)) {
  console.warn('[patch-inspector-origin] origin check not found (React Native changed it?) — VS Code attach may be rejected');
  process.exit(0);
}
const patched = src.replace(
  FIND,
  (_m, indent) =>
    `verifyClient: (info) => {\n${indent}// ${MARKER} (scripts/dev/patch-inspector-origin.mjs)\n` +
    `${indent}if (info.origin == null || info.origin === '') {\n${indent}  return true;\n${indent}}\n` +
    `${indent}if (this.#serverBaseUrl.origin === info.origin) {`,
);
writeFileSync(file, patched);
console.log('[patch-inspector-origin] applied: Metro accepts debuggers without an Origin header (VS Code Expo Tools)');
