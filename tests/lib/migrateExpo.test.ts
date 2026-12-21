/** The old Expo database (which may hold owner data an older version stored) is deleted once copied. */
const fs = vi.hoisted(() => ({ files: new Set<string>(), platform: 'android', failDelete: false }));

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => fs.platform, isNativePlatform: () => fs.platform !== 'web' } }));
vi.mock('@capacitor/filesystem', () => {
  const abs = (path: string, directory?: string) => (directory ? `file:///data/user/0/app/files/${path}` : path);
  return {
    Directory: { Data: 'DATA' },
    Filesystem: {
      getUri: async ({ path }: { path: string }) => ({ uri: `file:///data/user/0/app/files/${path}` }),
      stat: async ({ path, directory }: { path: string; directory?: string }) => {
        if (!fs.files.has(abs(path, directory))) throw new Error('missing');
        return {};
      },
      deleteFile: async ({ path, directory }: { path: string; directory?: string }) => {
        if (fs.failDelete) throw new Error('busy');
        fs.files.delete(abs(path, directory));
      },
    },
  };
});

// tests/setup.ts already loaded the module with the real plugins: load a fresh copy with the mocks
let removeExpoLeftovers: typeof import('../../src/lib/platform/migrateExpo').removeExpoLeftovers;
beforeAll(async () => {
  vi.resetModules();
  ({ removeExpoLeftovers } = await import('../../src/lib/platform/migrateExpo'));
});

const F = 'file:///data/user/0/app/files/SQLite/';
const NEW_DB = 'file:///data/user/0/app/databases/cheaphunterSQLite.db';

beforeEach(() => {
  fs.files.clear();
  fs.platform = 'android';
  fs.failDelete = false;
});

test('deletes the backup copy and, once this app has its own database, the original', async () => {
  for (const n of ['cheaphunter-expo-backup.db', 'cheaphunter-expo-backup.db-wal', 'cheaphunter.db', 'cheaphunter.db-shm']) fs.files.add(F + n);
  fs.files.add(NEW_DB);
  expect(await removeExpoLeftovers()).toBe(true);
  expect([...fs.files]).toEqual([NEW_DB]);
});

test('never deletes the only copy of the data', async () => {
  fs.files.add(`${F}cheaphunter.db`);
  expect(await removeExpoLeftovers()).toBe(true);
  expect(fs.files.has(`${F}cheaphunter.db`)).toBe(true);
});

test('reports a failed delete so the purge runs again', async () => {
  fs.files.add(`${F}cheaphunter-expo-backup.db`);
  fs.failDelete = true;
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  expect(await removeExpoLeftovers()).toBe(false);
  warn.mockRestore();
});

test('nothing to do outside Android', async () => {
  fs.platform = 'web';
  expect(await removeExpoLeftovers()).toBe(true);
});
