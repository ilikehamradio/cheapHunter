// Types for build.mjs (plain JavaScript, so the build runs on Node.js alone): only what the tests use.
import type { Docs } from './lib.mjs';
export function buildSite(docs: Docs, dir: string): { pages: number };
