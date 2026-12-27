import type { Plugin } from 'vite';

/**
 * The web app's whole database is one record in the browser's storage (IndexedDB), written by jeep-sqlite. Its
 * saveDBToStore (2.8.0) removes the old record, then writes the new one, as two steps: a reload or a closed tab between
 * them, or a full disk, left nothing, so every spot, track and area was gone. Writing over the old record is one
 * step: after it the browser has either the old copy or the new one. This takes the first step out as the app is built.
 */
const TWO_STEPS = /(static async saveDBToStore\(dbName, data, store\) \{\s*try \{\s*)await store\.removeItem\(dbName\);\s*(\/\/[^\n]*\s*)?(await store\.setItem\(dbName, data\);)/g;

/** The library's code with saves in one step. Throws when the code isn't as expected (a new version: look again). */
export function oneStepSave(code: string): string {
  const found = code.match(TWO_STEPS)?.length ?? 0;
  if (found !== 1) throw new Error(`jeep-sqlite's saveDBToStore isn't as expected (${found} matches): check that a save can't lose the old copy, then update scripts/build/safeStore.ts`);
  return code.replace(TWO_STEPS, '$1$3');
}

export const JEEP_ENTRY = /[\\/]jeep-sqlite[\\/]dist[\\/]esm[\\/]jeep-sqlite\.entry\.js(\?|$)/;

export function safeStore(): Plugin {
  let done = false;
  return {
    name: 'safe-store',
    apply: 'build',
    buildStart() {
      done = false;
    },
    transform(code, id) {
      if (!JEEP_ENTRY.test(id)) return null;
      done = true;
      return { code: oneStepSave(code), map: null };
    },
    // never ship an app without it: the library moved its code
    buildEnd(err) {
      if (!err && !done) throw new Error('safe-store: jeep-sqlite.entry.js was not in the build');
    },
  };
}
