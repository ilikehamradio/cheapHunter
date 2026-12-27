// The web app's saves: the old copy stays in the browser until the new one is written (scripts/build/safeStore.ts).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JEEP_ENTRY, oneStepSave } from '../../scripts/build/safeStore';

const FILE = join(__dirname, '../../node_modules/jeep-sqlite/dist/esm/jeep-sqlite.entry.js');
const code = readFileSync(FILE, 'utf8');
/** saveDBToStore out of the library's code, runnable. */
function saver(src: string): (name: string, data: unknown, store: object) => Promise<void> {
  const from = src.indexOf('static async saveDBToStore');
  const to = src.indexOf('static async removeDBFromStore');
  return new Function(`return class { ${src.slice(from, to)} }`)().saveDBToStore;
}
/** A store that notes what a reload would find after each step. */
function fakeStore(failWrite = false) {
  const kept = new Map<string, unknown>([['db', 'old']]);
  const seen: unknown[] = [];
  return {
    kept,
    seen,
    removeItem: async (k: string) => void (kept.delete(k), seen.push(kept.get(k))),
    setItem: async (k: string, v: unknown) => {
      if (failWrite) throw new Error('quota');
      kept.set(k, v);
      seen.push(kept.get(k));
    },
  };
}

test('a reload at any step of a save finds the old copy or the new one, never nothing', async () => {
  const before = fakeStore();
  await saver(code)('db', 'new', before);
  expect(before.seen).toEqual([undefined, 'new']); // the library as it comes: nothing in between
  const after = fakeStore();
  await saver(oneStepSave(code))('db', 'new', after);
  expect(after.seen).toEqual(['new']);
});

test('a save that fails (storage full) keeps the old copy', async () => {
  const s = fakeStore(true);
  await expect(saver(oneStepSave(code))('db', 'new', s)).rejects.toMatch('quota');
  expect(s.kept.get('db')).toBe('old');
});

test('only that step goes: deleting a database still deletes it', () => {
  const out = oneStepSave(code);
  expect(code.match(/store\.removeItem\(dbName\)/g)!.length - out.match(/store\.removeItem\(dbName\)/g)!.length).toBe(1);
  expect(out).toMatch(/static async removeDBFromStore[^}]*store\.removeItem\(dbName\)/);
});

test('a new version of the library with other code stops the build', () => {
  expect(() => oneStepSave('nothing here')).toThrow(/isn't as expected/);
  expect(JEEP_ENTRY.test(FILE)).toBe(true);
});
