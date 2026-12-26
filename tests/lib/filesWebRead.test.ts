/**
 * Web app: a file written as text (a GPX export) must read back. Review round 2 saw "Export failed: File not found"
 * on More -> Export spots, tracks & areas (GPX) in the web build: the browser's file store hands text back as text,
 * and it was read as base64. Made-up data.
 */
vi.unmock('../../src/lib/platform/files');
const store = vi.hoisted(() => new Map<string, string | Blob>());
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return { ...real, Capacitor: { ...real.Capacitor, isNativePlatform: () => false, getPlatform: () => 'web' } };
});
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
  Filesystem: {
    mkdir: async () => {},
    getUri: async ({ path }: { path: string }) => ({ uri: `/DATA/${path}` }),
    // as the browser implementation does: what was written is what comes back (text as text, base64 as base64)
    writeFile: async ({ path, data }: { path: string; data: string }) => void store.set(path, data),
    readFile: async ({ path }: { path: string }) => {
      if (!store.has(path)) throw new Error('File does not exist.');
      return { data: store.get(path)! };
    },
  },
}));
vi.mock('@capacitor/file-transfer', () => ({ FileTransfer: {} }));

import { isBase64, readBytes, writeBytes, writeText } from '../../src/lib/platform/files';

const text = (b: ArrayBuffer | null) => (b ? new TextDecoder().decode(b) : null);
beforeEach(() => store.clear());

test('a GPX file written as text reads back whole, accents and all', async () => {
  const gpx = '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1"><wpt lat="36.07" lon="-84.87"><name>Créek crossing · north</name></wpt></gpx>';
  await writeText('exports/cheap-hunter-2026-12-26.gpx', gpx);
  expect(text(await readBytes('exports/cheap-hunter-2026-12-26.gpx'))).toBe(gpx);
});

test('bytes written as bytes (a backup zip, a photo) still read back exactly', async () => {
  const bytes = new Uint8Array([80, 75, 3, 4, 0, 255, 254, 10, 13, 0, 1, 2]);
  await writeBytes('backup/x.zip', bytes);
  expect([...new Uint8Array((await readBytes('backup/x.zip'))!)]).toEqual([...bytes]);
});

test.each([['{"a":1}'], ['plain words'], ['<gpx/>'], ['ab'], ['abc=='], ['a b c d'], ['ünïcödé']])('text that is not base64 (%s) is read as text, never an error', async (s) => {
  await writeText('exports/t.txt', s);
  expect(text(await readBytes('exports/t.txt'))).toBe(s);
});

test('a Blob from the store, an empty file and a missing file', async () => {
  store.set('a.bin', new Blob([new Uint8Array([1, 2, 3])]));
  expect([...new Uint8Array((await readBytes('a.bin'))!)]).toEqual([1, 2, 3]);
  await writeText('empty.txt', '');
  expect((await readBytes('empty.txt'))!.byteLength).toBe(0);
  expect(await readBytes('nope.gpx')).toBeNull();
});

test('isBase64: only what writeBytes stores', () => {
  for (const s of ['', 'UEsDBA==', 'AAAA', 'ab+/', 'YWJj']) expect(isBase64(s), s).toBe(true);
  for (const s of ['<gpx/>', 'abc', 'ab==c', 'a b=', '{"a":1}', 'ab\n==']) expect(isBase64(s), s).toBe(false);
});
