/** The photo picker's answers, cleaned: junk from the phone never reaches the Upload screen (made-up data). */
const cap = vi.hoisted(() => ({ platform: 'android', picks: [] as any[], pick: null as null | ((o: any) => Promise<any>), progress: null as null | ((p: unknown) => void), removed: 0, web: null as null | ((o: any) => Promise<any>) }));
vi.mock('@capacitor/app', () => ({ App: { addListener: () => Promise.resolve({ remove: async () => {} }) } }));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    Capacitor: { ...real.Capacitor, isNativePlatform: () => cap.platform !== 'web', getPlatform: () => cap.platform },
    registerPlugin: (name: string) =>
      name === 'PhotoPick'
        ? {
            pick: (o: any) => (cap.picks.push(o), cap.pick!(o)),
            addListener: async (_e: string, cb: (p: unknown) => void) => ((cap.progress = cb), { remove: async () => void cap.removed++ }),
          }
        : real.registerPlugin(name),
  };
});
vi.mock('@capawesome/capacitor-file-picker', () => ({ FilePicker: { pickFiles: (o: any) => cap.web!(o) } }));

import { cleanPicked, cleanProgress, pickFiles, pickPhotos } from '../../src/lib/platform/pickers';
import { resetSystemScreenForTests } from '../../src/lib/platform/systemScreen';

beforeEach(() => {
  resetSystemScreenForTests();
  Object.assign(cap, { platform: 'android', picks: [], pick: null, progress: null, removed: 0, web: null });
});

test('cleanPicked keeps files with a name and something to send; everything else is dropped, never a crash', () => {
  const blob = new Blob(['x']);
  expect(cleanPicked([{ name: 'IMG_0001.JPG', size: 1200, mimeType: 'image/jpeg', path: 'content://media/1' }, { name: 'a.jpg', size: 5, blob }])).toEqual([
    { name: 'IMG_0001.JPG', size: 1200, mimeType: 'image/jpeg', path: 'content://media/1', blob: undefined },
    { name: 'a.jpg', size: 5, mimeType: undefined, path: undefined, blob },
  ]);
  for (const junk of [null, undefined, 5, 'files', {}, { files: [] }, NaN, true]) expect(cleanPicked(junk)).toEqual([]);
  const mixed = [null, 5, 'x', [], {}, { name: '', path: 'content://1' }, { name: 'no-source.jpg' }, { name: 7, path: 'content://2' }, { name: 'ok.jpg', path: '' },
    { name: 'neg.jpg', path: 'content://3', size: -4 }, { name: 'text.jpg', path: 'content://4', size: '900' }, { name: 'nan.jpg', path: 'content://5', size: NaN },
    { name: 'inf.jpg', path: 'content://6', size: Infinity }, { name: 'mime.jpg', path: 'content://7', size: 1, mimeType: 5 }, { name: 'blob.jpg', blob: 'not a blob' }];
  const out = cleanPicked(mixed);
  expect(out.map((f) => f.name)).toEqual(['neg.jpg', 'text.jpg', 'nan.jpg', 'inf.jpg', 'mime.jpg']);
  expect(out.map((f) => f.size)).toEqual([0, 0, 0, 0, 1]); // an unknown size is 0, never NaN or text
  expect(out.at(-1)!.mimeType).toBeUndefined();
  expect(JSON.stringify(out)).not.toMatch(/NaN|null|Infinity/);
});

test('cleanProgress: whole numbers that make sense, or nothing', () => {
  expect(cleanProgress({ done: 0, total: 1 })).toEqual({ done: 0, total: 1 });
  expect(cleanProgress({ done: 120, total: 900 })).toEqual({ done: 120, total: 900 });
  expect(cleanProgress({ done: 900, total: 900, extra: 'x' })).toEqual({ done: 900, total: 900 });
  for (const junk of [null, undefined, 5, 'x', {}, { done: 1 }, { total: 5 }, { done: '1', total: 5 }, { done: 1.5, total: 5 }, { done: 6, total: 5 }, { done: -1, total: 5 },
    { done: 0, total: 0 }, { done: NaN, total: 5 }, { done: 1, total: Infinity }, { done: 1, total: -5 }])
    expect(cleanProgress(junk), JSON.stringify(junk)).toBeNull();
});

test('Android: the app\'s own picker is asked, progress reaches the page cleaned, and the listener is taken off afterwards', async () => {
  const seen: unknown[] = [];
  cap.pick = async () => {
    for (const p of [{ done: 1, total: 3 }, { done: 'x', total: 3 }, null, { done: 9, total: 3 }, { done: 3, total: 3 }]) cap.progress!(p);
    return { files: [{ name: 'IMG_0001.JPG', size: 10, mimeType: 'image/jpeg', path: 'content://a/1' }, null, { name: '', path: 'content://a/2' }] };
  };
  const out = await pickPhotos('upload-choose', ['image/jpeg', 'application/octet-stream'], (p) => seen.push(p));
  expect(cap.picks).toEqual([{ types: ['image/jpeg', 'application/octet-stream'] }]);
  expect(out.map((f) => f.name)).toEqual(['IMG_0001.JPG']);
  expect(seen).toEqual([{ done: 1, total: 3 }, { done: 3, total: 3 }]);
  expect(cap.removed).toBe(1);
});

test.each([[new Error('pickFiles canceled.')], [new Error("Couldn't read the photos you picked.")], [new Error('This phone has no app to pick files with.')]])(
  'Android: %s reaches the caller, and the listener is taken off',
  async (err) => {
    cap.pick = async () => {
      throw err;
    };
    await expect(pickPhotos('upload-choose', ['image/jpeg'])).rejects.toBe(err);
    expect(cap.removed).toBe(1);
    // free again at once
    cap.pick = async () => ({ files: 'junk' });
    expect(await pickPhotos('upload-choose', ['image/jpeg'])).toEqual([]);
  },
);

test('elsewhere (web, iPhone): the file picker plugin, with many files allowed and nothing read into memory', async () => {
  cap.platform = 'web';
  const asked: any[] = [];
  const blob = new Blob(['x']);
  cap.web = async (o) => (asked.push(o), { files: [{ name: 'a.jpg', size: 1, mimeType: 'image/jpeg', blob }, { name: 'b.jpg' }] });
  expect((await pickPhotos('upload-choose', ['image/jpeg'])).map((f) => f.name)).toEqual(['a.jpg']);
  expect(asked).toEqual([{ types: ['image/jpeg'], limit: 0, readData: false }]);
  expect(await pickFiles('restore', { limit: 1, readData: false })).toEqual({ files: [{ name: 'a.jpg', size: 1, mimeType: 'image/jpeg', blob }, { name: 'b.jpg' }] });
});
