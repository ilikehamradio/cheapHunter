// Upload photos to the paired server (src/lib/serverUpload.ts): the plain-words helpers, and a whole batch against
// made-up senders: two at a time, retries on a dropped connection, a new batch when the server closed the old one,
// a full stop on read-only storage or a revoked key, and a "try again" list. No network; names and sizes made up.
import { HttpError } from '../../src/lib/platform/http';
import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import { Preferences } from '@capacitor/preferences';
import {
  AT_ONCE, cameraLabels, HAVE_CHUNK, photosThere, cameraProblem, existingCamera, normalizeChoices, normalizeFix, normalizeInfo, problemWords, normalizeWarning, PICK_TYPES, retryList, runUpload, showSaveTo,
  sortPicked, storageFor, storageLabels, summaryText, TRIES,
  type PickedPhoto, type UploadResult,
} from '../../src/lib/serverUpload';

const photo = (n: number, size = 1000): PickedPhoto => ({ name: `IMG_${String(n).padStart(4, '0')}.JPG`, size, mimeType: 'image/jpeg' });
const WARNING = { version: 1, title: 'Read this first', points: ['The server will write.', 'Keep a backup.'], accept: 'I accept.' };

describe('plain words and checks', () => {
  test('summary', () => {
    expect(summaryText({ added: 42, already: 3, not_photo: 1 })).toBe('42 added, 3 already there, 1 not a photo');
    expect(summaryText({ not_photo: 2, too_big: 1, failed: 4 })).toBe("2 not photos, 1 too big, 4 didn't upload");
    expect(summaryText({})).toBe('Nothing uploaded');
  });

  test('camera names follow the server rule', () => {
    expect(cameraProblem('North feeder')).toBeNull();
    expect(cameraProblem('  ')).toMatch(/Pick the camera/);
    for (const bad of ['../etc', 'a/b', '.hidden', 'x'.repeat(65), 'ends.']) expect(cameraProblem(bad)).toMatch(/letters, numbers/);
    expect(cameraProblem('2026-10-03')).toMatch(/date/);
  });

  test('a typed new camera that is already there, however it is typed, is found (no second camera with its name)', () => {
    const cams = [{ camera: 'north_feeder', name: 'North Feeder' }, { camera: 'Ridge Cam (2)', name: 'Ridge Cam (2)' }, { camera: 'CAM1', name: 'Creek' }];
    expect(existingCamera('North Feeder', cams)?.camera).toBe('north_feeder');
    expect(existingCamera('  north   feeder ', cams)?.camera).toBe('north_feeder');
    expect(existingCamera('NORTH_FEEDER', cams)?.camera).toBe('north_feeder');
    expect(existingCamera('cam1', cams)?.camera).toBe('CAM1');
    expect(existingCamera('creek', cams)?.camera).toBe('CAM1');
    expect(existingCamera('South feeder', cams)).toBeNull();
    expect(existingCamera('  ', cams)).toBeNull();
  });

  test('two cameras with the same name show their folders, so they never look like one', () => {
    const l = cameraLabels([{ camera: 'north_feeder', name: 'North Feeder' }, { camera: 'North Feeder', name: 'North Feeder' }, { camera: 'creek', name: 'Creek' }, { camera: 'x' }]);
    expect(l.get('north_feeder')).toBe('North Feeder (north_feeder)');
    expect(l.get('North Feeder')).toBe('North Feeder');
    expect(l.get('creek')).toBe('Creek');
    expect(l.get('x')).toBe('x');
  });

  test('picked files: JPEGs are sent, the rest are left out before anything is sent', () => {
    const s = sortPicked([photo(1, 100), { name: 'clip.MP4', size: 10 }, { name: 'big.jpg', size: 600 }, { name: 'x', size: 1, mimeType: 'image/jpeg' }, { name: 'notes.txt', size: 3 }], 500);
    expect(s.send.map((f) => f.name)).toEqual(['IMG_0001.JPG', 'x']);
    expect([s.notPhoto, s.tooBig]).toEqual([2, 1]);
  });

  test('server answers are kept to the fields used, of the right types', () => {
    const i = normalizeInfo({
      target: { ok: true, where: 'the photo library on this server\'s own disk', problem: null, becomes_source: true, key: 'library', secret: 'x' },
      accepted: false, warning: WARNING, reminder: 'Uploads write to this storage.',
      limits: { max_file_bytes: 64_000_000, max_files: 5000 }, cameras: [{ camera: 'creek', name: 'Creek' }, { nope: 1 }, null],
    });
    expect(i).toEqual({
      ok: true, where: "the photo library on this server's own disk", problem: null, fix: null, becomesSource: true, accepted: false, acceptedAt: null,
      warning: WARNING, reminder: 'Uploads write to this storage.', limits: { maxFileBytes: 64_000_000, maxFiles: 5000 },
      cameras: [{ camera: 'creek', name: 'Creek' }], storages: [], defaultStorage: null, cameraStorage: {}, waitsForModels: false,
    });
    // only a server that says it has no models: an older one, which doesn't say, never shows the note
    expect(normalizeInfo({ target: { ok: true }, detector_installed: false }).waitsForModels).toBe(true);
    expect(normalizeInfo({ target: { ok: true }, detector_installed: 'junk' }).waitsForModels).toBe(false);
    expect(normalizeInfo({ target: { ok: false } }).problem).toMatch(/can't be saved/);
    expect(normalizeInfo({ target: { ok: false, problem: 'Your photo storage is read-only.' } }).problem).toBe('Your photo storage is read-only.');
    expect(normalizeWarning({ version: 1, points: [], accept: 'x' })).toBeNull();
    expect(normalizeWarning(null)).toBeNull();
  });
});

describe('a photo folder the server can only read', () => {
  const FIX = { kind: 'use_library', message: 'Your photos live in a folder this server can only read.', button: 'Keep uploads on this server' };
  test('the way out is kept only when it is one we know, with its words', () => {
    expect(normalizeInfo({ target: { ok: false, problem: 'x', fix: FIX } }).fix).toEqual({ message: FIX.message, button: FIX.button });
    expect(normalizeInfo({ target: { ok: true, fix: FIX } }).fix).toBeNull();
    for (const junk of [undefined, null, 'x', 4, [], {}, { kind: 'format_disk', message: 'x' }, { kind: 'use_library' }, { kind: 'use_library', message: 7 }]) expect(normalizeFix(junk)).toBeNull();
    expect(normalizeFix({ kind: 'use_library', message: 'm', button: 9 })!.button).toBe('Keep uploads on this server');
  });
  test('the place to fix it, for each kind of page', () => {
    const own = "Copy the photos into that folder yourself. To upload, keep photos on this server instead: Settings → Photos → Keep photos on this server → Storage → Read photos from here.";
    expect(problemWords(own, true)).toMatch(/instead: Settings › Photos & storage › Keep uploads on this server\.$/);
    expect(problemWords(own, false)).toMatch(/instead: Server settings → Photos → Keep photos on this server → Storage → Read photos from here\.$/);
    const gone = 'Fix it under Settings → Photos → Photo source first.';
    expect(problemWords(gone, true)).toBe('Fix it under Settings › Photos & storage first.');
    expect(problemWords(gone, false)).toBe('Fix it under Server settings → Photos → Photo source first.');
    expect([problemWords('', true), problemWords('The disk is full.', true)]).toEqual(['', 'The disk is full.']);
  });
});

describe('Save to and the picker', () => {
  const RAW = {
    storages: [
      { id: 1, short: 'This server', where: 'On this server', name: 'Photo library', default: true, ok: true, problem: null, secret: 'x' },
      { id: 2, short: 'NAS', where: 'On your NAS (SMB)', default: false, ok: true, problem: null },
      { id: 3, short: 'NAS 2', where: 'On your NAS (SMB)', default: false, ok: false, problem: 'read-only' },
      { id: 'x', where: 'bad' },
      null,
    ],
    camera_storage: { creek: 2, ridge: 3, odd: 'x', gone: 9 },
    default: 1,
  };

  test("the server's choices are kept to the fields used; a camera only follows a storage that can take uploads", () => {
    const c = normalizeChoices(RAW);
    expect(c.storages).toEqual([
      { id: 1, where: 'On this server', short: 'This server', isDefault: true, ok: true, problem: null },
      { id: 2, where: 'On your NAS (SMB)', short: 'NAS', isDefault: false, ok: true, problem: null },
      { id: 3, where: 'On your NAS (SMB)', short: 'NAS 2', isDefault: false, ok: false, problem: 'read-only' },
    ]);
    expect(c.defaultStorage).toBe(1);
    expect(c.cameraStorage).toEqual({ creek: 2 });
    expect(normalizeChoices(undefined)).toEqual({ storages: [], defaultStorage: null, cameraStorage: {} });
    expect(normalizeInfo({ target: { ok: true }, choices: RAW }).storages).toHaveLength(3);
  });

  test('named like the web page; two with the same words also show their short name', () => {
    const names = storageLabels(normalizeChoices(RAW).storages);
    expect([...names.values()]).toEqual(['On this server (default storage)', 'On your NAS (SMB) · NAS', "On your NAS (SMB) · NAS 2: can't take uploads"]);
  });

  test('offered only when more than one storage can take uploads', () => {
    const c = normalizeChoices(RAW);
    expect(showSaveTo(c)).toBe(true);
    expect(showSaveTo({ storages: c.storages.filter((x) => x.id !== 2) })).toBe(false);
    expect(showSaveTo({ storages: [] })).toBe(false);
  });

  test("starts on the camera's own storage, else the default, else the first that can take uploads", () => {
    const c = normalizeChoices(RAW);
    expect(storageFor(c, 'creek')).toBe(2);
    expect(storageFor(c, 'ridge')).toBe(1);
    expect(storageFor(c, '')).toBe(1);
    const noDefault = { ...c, storages: c.storages.map((x) => (x.id === 1 ? { ...x, ok: false } : x)) };
    expect(storageFor(noDefault, 'ridge')).toBe(2);
  });

  test("the picker asks for a type that isn't a picture too, so Android opens its Files picker (real file names)", () => {
    expect(PICK_TYPES).toContain('image/jpeg');
    expect(PICK_TYPES.some((t) => !/^(image|video)\//.test(t))).toBe(true);
    // what the Files picker lets through that isn't a JPEG is left out before sending
    const s = sortPicked([{ name: 'IMG_0001.JPG', size: 1, mimeType: 'application/octet-stream' }, { name: 'a.bin', size: 1, mimeType: 'application/octet-stream' }], 10);
    expect(s.send.map((f) => f.name)).toEqual(['IMG_0001.JPG']);
    expect(s.notPhoto).toBe(1);
  });
});

type Plan = (name: string, attempt: number) => UploadResult | Error;
function fake(plan: Plan) {
  const sent: string[] = [];
  const tries = new Map<string, number>();
  let inFlight = 0,
    most = 0;
  const begun: number[] = [];
  const deps = {
    begin: vi.fn(async (_c: string, files: PickedPhoto[], _storage?: number | null) => (begun.push(files.length), `upl_${begun.length + 1}`)),
    send: vi.fn(async (id: string, f: PickedPhoto, onProgress: (p: number) => void) => {
      inFlight++;
      most = Math.max(most, inFlight);
      const n = (tries.get(f.name) ?? 0) + 1;
      tries.set(f.name, n);
      await Promise.resolve();
      onProgress(0.5);
      inFlight--;
      const r = plan(f.name, n);
      if (r instanceof Error) throw r;
      sent.push(`${id}:${f.name}`);
      return { result: r };
    }),
    finish: vi.fn(async () => {}),
    wait: vi.fn(async (_ms: number) => {}),
    have: vi.fn(async (_id: string, _files: PickedPhoto[]): Promise<Set<number> | null> => null),
  };
  return { deps, sent, tries, begun, most: () => most };
}

describe('a whole batch', () => {
  test('two at a time; added, already there and not a photo are counted; the batch is finished', async () => {
    const f = fake((name) => (name.endsWith('3.JPG') ? 'already' : name.endsWith('5.JPG') ? 'not_photo' : 'added'));
    const files = Array.from({ length: 7 }, (_, i) => photo(i + 1));
    const states: number[] = [];
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps, skipped: { not_photo: 1 }, onChange: (x) => states.push(x.done) });
    expect(s.counts).toEqual({ added: 5, already: 1, not_photo: 2, too_big: 0, failed: 0 });
    expect(summaryText(s.counts)).toBe('5 added, 1 already there, 2 not photos');
    expect(f.most()).toBeLessThanOrEqual(AT_ONCE);
    expect(f.deps.finish).toHaveBeenCalledWith('upl_1');
    expect(states.at(-1)).toBe(7);
    expect(retryList(s)).toEqual([]);
  });

  test("an answer the app doesn't know (even toString or __proto__) counts as didn't upload, never as a new kind", async () => {
    const f = fake((name) => (name.endsWith('1.JPG') ? 'toString' : name.endsWith('2.JPG') ? '__proto__' : name.endsWith('3.JPG') ? 'hasOwnProperty' : 'added') as any);
    const files = [1, 2, 3, 4].map((n) => photo(n));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(s.counts).toEqual({ added: 1, already: 0, not_photo: 0, too_big: 0, failed: 3 });
    expect(Object.keys(s.counts).sort()).toEqual(['added', 'already', 'failed', 'not_photo', 'too_big']);
    expect(s.done).toBe(4);
    expect(retryList(s).map((x) => x.name)).toEqual(['IMG_0001.JPG', 'IMG_0002.JPG', 'IMG_0003.JPG']);
  });

  test('two photos with the same name (from two folders) are never sent at once', async () => {
    const f = fake(() => 'added');
    const send = f.deps.send;
    const now = new Map<string, number>();
    let overlap = false;
    f.deps.send = vi.fn(async (id: string, p: PickedPhoto, on: (x: number) => void) => {
      now.set(p.name, (now.get(p.name) ?? 0) + 1);
      if (now.get(p.name)! > 1) overlap = true;
      await new Promise((r) => setTimeout(r, 5));
      try {
        return await send(id, p, on);
      } finally {
        now.set(p.name, now.get(p.name)! - 1);
      }
    });
    const files = [photo(1), photo(1), photo(2), photo(1), photo(3)];
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(overlap).toBe(false);
    expect(s.counts.added).toBe(5);
    expect(s.done).toBe(5);
  });

  test('a dropped connection is tried again, waiting longer each time; a photo that never gets through goes on the try-again list', async () => {
    const f = fake((name, n) => (name === 'IMG_0002.JPG' && n < 3 ? new Error('The connection dropped') : name === 'IMG_0004.JPG' ? new Error('The connection dropped') : 'added'));
    const files = [1, 2, 3, 4].map((n) => photo(n));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(f.tries.get('IMG_0002.JPG')).toBe(3);
    expect(f.tries.get('IMG_0004.JPG')).toBe(TRIES);
    expect(f.deps.wait.mock.calls.map((c: unknown[]) => c[0])).toEqual(expect.arrayContaining([1000, 2000, 4000]));
    expect(s.counts.added).toBe(3);
    expect(s.counts.failed).toBe(1);
    expect(retryList(s).map((x) => x.name)).toEqual(['IMG_0004.JPG']);
    expect(s.failed[0].why).toBe('The connection dropped');
  });

  test('the server closed the batch meanwhile: a new one is begun and the rest go there', async () => {
    let closed = false;
    const f = fake((name) => {
      if (name === 'IMG_0003.JPG' && !closed) {
        closed = true;
        return new HttpError(409, 'This upload has finished. Start a new one to send more photos.', { finished: true });
      }
      return 'added';
    });
    const files = [1, 2, 3, 4, 5].map((n) => photo(n));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(f.deps.begin).toHaveBeenCalledTimes(1);
    expect(s.id).toBe('upl_2');
    expect(f.sent).toContain('upl_2:IMG_0003.JPG');
    expect(s.counts.added).toBe(5);
    expect(f.deps.finish).toHaveBeenCalledWith('upl_2');
  });

  test('the server closed the batch and the signal drops while starting a new one: tried again, not the end of the run', async () => {
    // the old batch stays closed: IMG_0003 is refused there until a new batch is begun
    const f = fake((name, n) =>
      name === 'IMG_0003.JPG' && n <= 2 ? new HttpError(409, 'This upload has finished. Start a new one to send more photos.', { finished: true }) : 'added',
    );
    const begin = f.deps.begin;
    let drops = 1;
    f.deps.begin = vi.fn(async (c: string, files: PickedPhoto[], st?: number | null) => {
      if (drops-- > 0) throw new Error('The connection dropped');
      return begin(c, files, st);
    });
    const files = [1, 2, 3, 4, 5].map((n) => photo(n));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(s.fatal).toBeNull();
    expect(f.deps.begin).toHaveBeenCalledTimes(2);
    expect(s.counts.added).toBe(5);
    expect(s.id).toBe('upl_2');
  });

  test('a new batch the server refuses (the key no longer works) still ends the run with its words', async () => {
    const f = fake((name) => (name === 'IMG_0002.JPG' ? new HttpError(409, 'finished', { finished: true }) : 'added'));
    f.deps.begin = vi.fn(async () => {
      throw new HttpError(401, 'That key no longer works.');
    });
    const s = await runUpload('upl_1', 'creek', [1, 2, 3].map((n) => photo(n)), { deps: f.deps });
    expect(s.fatal).toBe('That key no longer works.');
  });

  test('a new batch after the server closed one goes to the same Save to storage', async () => {
    let closed = false;
    const f = fake((name) => {
      if (name === 'IMG_0002.JPG' && !closed) {
        closed = true;
        return new HttpError(409, 'This upload has finished.', { finished: true });
      }
      return 'added';
    });
    await runUpload('upl_1', 'creek', [1, 2, 3].map((n) => photo(n)), { deps: f.deps, storage: 2 });
    expect(f.deps.begin).toHaveBeenCalledTimes(1);
    expect(f.deps.begin.mock.calls[0][2]).toBe(2);
  });

  test('both photos in flight find the batch closed: one new batch, not two, and every photo goes there', async () => {
    const f = fake(() => 'added');
    let gate!: () => void;
    const opened = new Promise<void>((r) => (gate = r));
    let first = true;
    f.deps.send.mockImplementation(async (id: string, p: PickedPhoto) => {
      if (id === 'upl_1') {
        // both photos are out when the server says the batch is closed
        if (first) {
          first = false;
          await opened;
        } else gate();
        throw new HttpError(409, 'This upload has finished. Start a new one to send more photos.', { finished: true });
      }
      f.sent.push(`${id}:${p.name}`);
      return { result: 'added' as UploadResult };
    });
    const files = [1, 2, 3, 4].map((n) => photo(n));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(f.deps.begin).toHaveBeenCalledTimes(1);
    expect(f.begun).toEqual([4]);
    expect(s.id).toBe('upl_2');
    expect(f.sent.sort()).toEqual(files.map((x) => `upl_2:${x.name}`));
    expect(s.counts.added).toBe(4);
  });

  test('read-only storage: everything stops with the server\'s own words, and nothing is tried again', async () => {
    const ro = "Your photo storage is read-only, so uploads can't be saved there.";
    const f = fake((name) => (name === 'IMG_0001.JPG' ? 'added' : new HttpError(409, ro, { read_only: true })));
    const files = Array.from({ length: 6 }, (_, i) => photo(i + 1));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(s.fatal).toBe(ro);
    expect(f.deps.wait).not.toHaveBeenCalled();
    expect(f.deps.finish).not.toHaveBeenCalled();
    expect(s.counts.added).toBe(1);
    expect(s.done + s.left.length).toBe(6);
    expect(retryList(s).length).toBe(5);
  });

  test('a key that stops working (403) stops it too; too big (413) is counted, not tried again', async () => {
    const f = fake((name) => (name === 'IMG_0001.JPG' ? new HttpError(413, 'That photo is bigger than 64 MB.', { result: 'too_big' }) : new HttpError(403, 'this is a read-only share key: it can\'t do that')));
    const s = await runUpload('upl_1', 'creek', [photo(1), photo(2), photo(3)], { deps: { ...f.deps } });
    expect(s.counts.too_big).toBe(1);
    expect(s.fatal).toMatch(/share key/);
    expect(f.tries.get('IMG_0001.JPG')).toBe(1);
  });

  test('Stop: the photos being sent finish, the rest are left for later', async () => {
    const ctrl = new AbortController();
    const f = fake((name) => {
      if (name === 'IMG_0002.JPG') ctrl.abort();
      return 'added';
    });
    const files = Array.from({ length: 10 }, (_, i) => photo(i + 1));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps, signal: ctrl.signal });
    expect(s.stopped).toBe(true);
    expect(s.counts.added).toBeLessThanOrEqual(3);
    expect(s.counts.added + s.left.length).toBe(10);
    expect(f.deps.finish).not.toHaveBeenCalled();
  });
});

describe('photos the server has already are not sent again', () => {
  test('the server says which it has: only the rest are sent, the others count as already there', async () => {
    const f = fake(() => 'added');
    f.deps.have.mockResolvedValueOnce(new Set([0, 2]));
    const files = [1, 2, 3, 4].map((n) => photo(n));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(f.deps.have).toHaveBeenCalledWith('upl_1', files);
    expect(f.sent).toEqual(['upl_1:IMG_0002.JPG', 'upl_1:IMG_0004.JPG']);
    expect(s).toMatchObject({ total: 4, done: 4, counts: { added: 2, already: 2 } });
    expect(f.deps.finish).toHaveBeenCalledWith('upl_1');
  });
  test('all there: nothing is sent, the batch is still finished', async () => {
    const f = fake(() => 'added');
    f.deps.have.mockResolvedValueOnce(new Set([0, 1]));
    const s = await runUpload('upl_1', 'creek', [photo(1), photo(2)], { deps: f.deps });
    expect(f.deps.send).not.toHaveBeenCalled();
    expect(s.counts.already).toBe(2);
    expect(f.deps.finish).toHaveBeenCalled();
  });
  test("an older server (or no signal) can't say: every photo is sent, as before", async () => {
    for (const answer of [async () => null, async () => Promise.reject(new Error('offline'))]) {
      const f = fake(() => 'added');
      f.deps.have.mockImplementationOnce(answer as any);
      const s = await runUpload('upl_1', 'creek', [photo(1), photo(2), photo(3)], { deps: f.deps });
      expect(f.sent).toHaveLength(3);
      expect(s.counts.added).toBe(3);
    }
  });
  test('a batch the server closes meanwhile: the new batch is begun for the photos not sent yet only', async () => {
    let closed = false;
    const f = fake(() => 'added');
    f.deps.have.mockResolvedValueOnce(new Set([0, 1]));
    f.deps.send.mockImplementationOnce(async () => {
      closed = true;
      throw new HttpError(409, 'finished', { finished: true });
    });
    const files = [1, 2, 3, 4, 5].map((n) => photo(n));
    const s = await runUpload('upl_1', 'creek', files, { deps: f.deps });
    expect(closed).toBe(true);
    // photos 3, 4 and 5 were left; one was in flight when it closed, so the new batch is for those three at most
    expect(f.begun[0]).toBeLessThanOrEqual(3);
    expect(s.counts).toMatchObject({ already: 2, added: 3 });
  });
});

describe('asking the server which photos it has (/have)', () => {
  const URL_ = 'https://forecast.example.com';
  let calls: { path: string; body: any }[];
  let answer: (body: any) => { status: number; body: any };
  beforeEach(async () => {
    await Preferences.clear();
    forecastServer.loaded = false;
    forecastServer.pairing = null;
    resetLaunchStateForTests();
    calls = [];
    answer = (b) => ({ status: 200, body: { have: b.files.map((_: unknown, i: number) => i).filter((i: number) => i % 2 === 0) } });
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      const u = new URL(url);
      const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
      if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
      const role = init.headers?.Authorization === 'Bearer test-token' ? 'admin' : 'share';
      if (u.pathname === '/api/v1/whoami') return res(200, { role, scopes: ['forecast'], properties: null, cameras: null });
      const body = JSON.parse(init.body ?? 'null');
      calls.push({ path: u.pathname, body });
      const a = answer(body);
      return res(a.status, a.body);
    });
  });

  test('only each photo\'s name and size are sent, as the server\'s web page does, 1000 at a time', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const files = Array.from({ length: 2500 }, (_, i) => ({ ...photo(i), path: `/storage/DCIM/${i}.JPG`, blob: new Blob([]) }));
    const there = await photosThere('upl_7', files);
    const have = calls.filter((c) => c.path === '/api/v1/admin/uploads/upl_7/have');
    expect(HAVE_CHUNK).toBe(1000);
    expect(have.map((c) => c.body.files.length)).toEqual([1000, 1000, 500]);
    expect(have[0].body).toEqual({ files: files.slice(0, 1000).map((f) => [f.name, f.size]) });
    expect(JSON.stringify(have)).not.toContain('/storage/');
    // indexes count across the parts
    expect(there!.has(1000)).toBe(true);
    expect(there!.has(1001)).toBe(false);
    expect(there!.size).toBe(1250);
  });

  test('an older server without /have (404), or an answer it doesn\'t understand: null, so every photo is sent', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    answer = () => ({ status: 404, body: { detail: 'Not Found' } });
    expect(await photosThere('upl_7', [photo(1)])).toBeNull();
    answer = () => ({ status: 200, body: { nope: true } });
    expect(await photosThere('upl_7', [photo(1)])).toBeNull();
    // indexes out of range are ignored
    answer = () => ({ status: 200, body: { have: [0, 5, -1, 'x'] } });
    expect([...(await photosThere('upl_7', [photo(1)]))!]).toEqual([0]);
  });

  test('a share key never asks: nothing is sent to the server', async () => {
    await pair(manualPairing(URL_, 'chs_share'));
    calls = [];
    expect(await photosThere('upl_7', [photo(1)])).toBeNull();
    expect(calls.some((c) => c.path.includes('/admin/'))).toBe(false);
  });
});
