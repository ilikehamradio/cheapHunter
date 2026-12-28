// Save and Share in the Gallery (lib/galleryOut.ts): many at once, some failing, stopped, no room. Everything is made up.
import { flushPromises } from '@vue/test-utils';

const phone = vi.hoisted(() => ({ on: true, free: 1e12 as number | null, folder: undefined as string | undefined, save: null as any, copy: null as any, shared: [] as string[][], stops: 0, busy: 0, most: 0 }));
const web = vi.hoisted(() => ({ shares: true, share: 'shared' as string, files: [] as File[][], downloads: [] as [unknown, string][] }));
vi.mock('../../src/lib/platform/photoOut', async (orig) => {
  const real = await orig<any>();
  const run = async (f: any, from: any) => {
    phone.most = Math.max(phone.most, ++phone.busy);
    try {
      await new Promise((r) => setTimeout(r, 0));
      return await f(from);
    } finally {
      phone.busy--;
    }
  };
  return {
    ...real,
    onPhone: () => phone.on,
    readyToSave: async () => {
      if (phone.folder === 'cancel') throw new real.OutCanceled('canceled');
      return phone.folder;
    },
    freeSpace: async () => phone.free,
    saveToPhone: (from: any) => run(phone.save, from),
    copyToShare: (from: any) => run(phone.copy, from),
    stopCopies: async () => void phone.stops++,
    shareCopies: async (u: string[]) => void phone.shared.push(u),
    sweepCopies: async () => {},
    browserDownload: (b: unknown, n: string) => void web.downloads.push([b, n]),
    browserShares: () => web.shares,
    browserShare: async (f: File[]) => (web.files.push(f), web.share),
  };
});
vi.mock('../../src/lib/platform/keepAwake', () => ({ keepScreenOn: async (who: string, want: boolean) => void awake.push(`${who} ${want ? 'on' : 'off'}`) }));
const awake = vi.hoisted(() => [] as string[]);
const api = vi.hoisted(() => ({ get: null as any, zip: null as any, file: null as any }));
vi.mock('../../src/lib/gallery', async (orig) => ({
  ...(await orig<any>()),
  galleryRequest: async (p: string) => ({ url: `https://forecast.example.com/api/v1/gallery${p}`, headers: { Authorization: 'Bearer made-up' } }),
  getPhoto: async (id: number, kind: string) => ({ blob: await api.get(id, kind), headers: {} }),
}));
vi.mock('../../src/lib/platform/http', async (orig) => ({ ...(await orig<any>()), postJson: async (...a: any[]) => api.zip(...a), postForFile: async (...a: any[]) => api.file(...a) }));

import { forecastServer } from '../../src/lib/forecastServer';
import type { GalleryPhoto } from '../../src/lib/gallery';
import { canShare, closeJob, job, MAX, needs, outName, savePhotos, shareNote, sharePhotos, shareReady, stopJob } from '../../src/lib/galleryOut';
import { HttpError } from '../../src/lib/platform/http';
import { PhoneTrouble } from '../../src/lib/platform/photoOut';
import { PhotoUnavailable } from '../../src/lib/serverPhotos';

const P = (id: number, o: object = {}): GalleryPhoto => ({ id, ts: '2026-11-02T06:41:09', day: '2026-11-02', camera: 'a', w: null, h: null, size: 4e6, ...o });
const many = (n: number) => Array.from({ length: n }, (_, i) => P(i + 1));
const idOf = (from: any) => Number(/gallery\/(\d+)\//.exec(from.url)![1]);

beforeEach(() => {
  Object.assign(phone, { on: true, free: 1e12, folder: undefined, save: async () => 'saved', copy: async (f: any) => `file:///share/${f.name}`, shared: [], stops: 0, busy: 0, most: 0 });
  Object.assign(web, { shares: true, share: 'shared', files: [], downloads: [] });
  api.get = async () => new Blob(['picture']);
  closeJob();
  awake.length = 0;
});

test('a photo’s name says its time and is its own; one with no date too', () => {
  expect(outName(P(7))).toBe('trail-photo-2026-11-02-0641-7.jpg');
  expect(outName(P(8, { ts: null }))).toBe('trail-photo-no-date-8.jpg');
  expect(new Set(many(50).map(outName)).size).toBe(50);
});

describe('Save on the phone', () => {
  test('50 originals, at most two at a time, and what’s said', async () => {
    const got: string[] = [];
    phone.save = async (f: any) => (got.push(f.url), 'saved');
    expect(await savePhotos(many(MAX))).toBe(true);
    expect(got).toHaveLength(50);
    expect(got.every((u) => u.endsWith('/original'))).toBe(true);
    expect(got.some((u) => /made-up/.test(u))).toBe(false); // the key is never in an address
    expect(phone.most).toBe(2);
    expect(job).toMatchObject({ state: 'over', done: 50, words: '50 photos saved to your phone’s photos, in the album Cheap Hunter.', left: [] });
  });

  test('51, or none, or while another runs: nothing starts', async () => {
    expect(await savePhotos(many(51))).toBe(false);
    expect(await savePhotos([])).toBe(false);
    expect(job.state).toBe('idle');
    const first = savePhotos(many(3));
    expect(await savePhotos(many(2))).toBe(false);
    await first;
    expect(job.total).toBe(3);
  });

  test('one that can’t be read doesn’t stop the rest, and Retry has only that one', async () => {
    phone.save = async (f: any) => {
      if (idOf(f) === 5) throw new HttpError(415);
      return 'saved';
    };
    await savePhotos(many(12));
    expect(job.words).toBe('11 photos saved, 1 couldn’t be read.');
    expect(job.left.map((p) => p.id)).toEqual([5]);
  });

  test('saved before: said, not saved twice', async () => {
    phone.save = async (f: any) => (idOf(f) > 10 ? 'already' : 'saved');
    await savePhotos(many(12));
    expect(job.words).toBe('10 photos saved to your phone’s photos, in the album Cheap Hunter, 2 already on this phone.');
  });

  test('the connection goes: each is tried twice, then every one not saved is left for Retry', async () => {
    vi.useFakeTimers();
    try {
      let tries = 0;
      phone.save = async (f: any) => {
        if (idOf(f) <= 3) return 'saved';
        tries++;
        throw new TypeError('Failed to fetch');
      };
      const p = savePhotos(many(10));
      await vi.runAllTimersAsync();
      expect(await p).toBe(false);
      expect(job.words).toBe('3 photos saved, 7 not saved: no connection to your server.');
      expect(job.left.map((x) => x.id)).toEqual([4, 5, 6, 7, 8, 9, 10]);
      expect(tries).toBeLessThanOrEqual(4);
    } finally {
      vi.useRealTimers();
    }
  });

  test('Cancel: what’s saved stays, the rest is offered', async () => {
    let n = 0;
    phone.save = async () => {
      if (++n === 4) stopJob();
      return 'saved';
    };
    await savePhotos(many(20));
    expect(phone.stops).toBe(1);
    expect(job.words).toMatch(/^Stopped\. \d photos saved, \d+ not saved\.$/);
    expect(job.done + job.left.length).toBe(20);
  });

  test('no room: said before anything is saved, with the numbers; unknown sizes don’t stop it', async () => {
    phone.free = 120e6;
    const save = vi.fn(async () => 'saved');
    phone.save = save;
    expect(await savePhotos(many(50))).toBe(false);
    expect(save).not.toHaveBeenCalled();
    expect(job.words).toBe('Not enough room on this phone: these photos need about 200 MB, and 120 MB is free.');
    expect(needs([P(1), P(2, { size: null })])).toBe(8e6);
    closeJob();
    expect(await savePhotos(many(3).map((p) => ({ ...p, size: null })))).toBe(true);
    closeJob();
    phone.save = async () => {
      throw new PhoneTrouble('this phone’s storage is full');
    };
    await savePhotos(many(3));
    expect(job.words).toBe('3 photos not saved: this phone’s storage is full.');
  });

  test('an older phone’s folder picker closed: nothing happened, nothing said', async () => {
    phone.folder = 'cancel';
    expect(await savePhotos(many(2))).toBe(false);
    expect(job.state).toBe('idle');
  });

  test('the key was turned off meanwhile', async () => {
    phone.save = async () => {
      throw new HttpError(401);
    };
    await savePhotos(many(4));
    expect(job.left).toHaveLength(4);
    expect(job.words).toMatch(/^4 photos not saved: /);
  });
});

describe('Share', () => {
  test('all of them in one share sheet, in their order, as clean copies', async () => {
    const urls: string[] = [];
    phone.copy = async (f: any) => {
      urls.push(f.url);
      await new Promise((r) => setTimeout(r, idOf(f) % 2 ? 3 : 0));
      return `file:///share/${f.name}`;
    };
    expect(await sharePhotos(many(12))).toBe(true);
    expect(urls.every((u) => u.endsWith('/clean'))).toBe(true);
    expect(phone.shared).toEqual([many(12).map((p) => `file:///share/${outName(p)}`)]);
    expect(job.state).toBe('idle');
  });

  test('some can’t be copied: the sheet doesn’t open without saying so; the others are a choice', async () => {
    phone.copy = async (f: any) => {
      if (idOf(f) === 2) throw new HttpError(404);
      return `file:///share/${f.name}`;
    };
    expect(await sharePhotos(many(4))).toBe(false);
    expect(phone.shared).toHaveLength(0);
    expect(job).toMatchObject({ partial: 3, words: '1 photo couldn’t be read.' });
    expect(job.left.map((p) => p.id)).toEqual([2]);
    await shareReady();
    expect(phone.shared[0]).toHaveLength(3);
  });

  test('a browser that wants a fresh tap gets one', async () => {
    phone.on = false;
    web.share = 'again';
    expect(canShare(3)).toBe(true);
    expect(await sharePhotos(many(3))).toBe(false);
    expect(job).toMatchObject({ state: 'ready', words: '3 photos are ready to share.' });
    web.share = 'shared';
    await shareReady();
    expect(web.files[1].map((f) => f.name)).toEqual(many(3).map(outName));
    expect(job.state).toBe('idle');
    web.shares = false;
    expect(canShare(1)).toBe(false);
  });
});

describe('Save in a browser', () => {
  beforeEach(() => void (phone.on = false));
  test('a few: a download each, and one zip is offered', async () => {
    api.get = async (id: number, kind: string) => {
      expect(kind).toBe('original');
      if (id === 2) throw new PhotoUnavailable('damaged');
      return new Blob(['x']);
    };
    await savePhotos(many(2));
    expect(web.downloads.map((d) => d[1])).toEqual([outName(P(1))]);
    expect(job.words).toBe('1 photo sent to your downloads, 1 couldn’t be read.');
    closeJob();
    api.get = async () => new Blob(['x']);
    await savePhotos(many(2));
    expect(job.zip).toHaveLength(2);
  });
  test('many: one zip from the server’s own address, no key in it', async () => {
    api.zip = async (url: string, body: any) => {
      expect(url).toMatch(/\/zip\/link$/);
      expect(body.ids).toHaveLength(30);
      return { url: '/api/v1/gallery/zip/abc' };
    };
    expect(await savePhotos(many(30))).toBe(true);
    expect(web.downloads).toEqual([['https://forecast.example.com/api/v1/gallery/zip/abc', 'trail-photos.zip']]);
  });
  test.each([{ url: 'https://elsewhere.example/x' }, {}, null, { url: 5 }])('a junk zip answer %j downloads nothing', async (a) => {
    api.zip = async () => a;
    expect(await savePhotos(many(30))).toBe(false);
    expect(web.downloads).toHaveLength(0);
    expect(job.left).toHaveLength(30);
    await flushPromises();
  });
});

describe('a Privileged share key', () => {
  beforeEach(() => void (forecastServer.pairing = { url: 'https://forecast.example.com', token: 'made-up', role: 'share', tier: 'privileged', scopes: ['gallery', 'save'] } as any));
  afterEach(() => void (forecastServer.pairing = null));

  test('on the phone, Save asks for clean copies, never an original', async () => {
    const got: string[] = [];
    phone.save = async (f: any) => (got.push(f.url), 'saved');
    expect(await savePhotos(many(3))).toBe(true);
    expect(got.map((u) => u.split('/').pop())).toEqual(['clean', 'clean', 'clean']);
  });
  test('in a browser: one by one as clean copies, many as one zip fetched with the key in a header', async () => {
    phone.on = false;
    const kinds: string[] = [];
    api.get = async (_id: number, k: string) => (kinds.push(k), new Blob(['x']));
    await savePhotos(many(2));
    expect(kinds).toEqual(['clean', 'clean']);
    expect(job.zip).toHaveLength(2);
    closeJob();
    web.downloads = [];
    const asked: any[] = [];
    api.zip = async () => expect.unreachable('the one-use address is the owner’s only');
    api.file = async (...a: any[]) => (asked.push(a), new Blob(['zip']));
    expect(await savePhotos(many(20))).toBe(true);
    expect(asked[0][0]).toBe('https://forecast.example.com/api/v1/gallery/zip');
    expect(asked[0][1].ids).toHaveLength(20);
    expect(asked[0][2].headers.Authorization).toBeTruthy();
    expect(web.downloads.map((d) => d[1])).toEqual(['trail-photos.zip']);
  });
  test('a zip that’s stopped says nothing; one refused is said, with Retry', async () => {
    phone.on = false;
    api.file = (_u: string, _b: any, o: any) => new Promise((_, no) => o.signal.addEventListener('abort', () => no(new Error('aborted'))));
    const going = savePhotos(many(20));
    await flushPromises();
    stopJob();
    expect(await going).toBe(false);
    expect(job.state).toBe('idle');
    api.file = async () => { throw new HttpError(403, 'This share key can’t save photos.'); };
    expect(await savePhotos(many(20))).toBe(false);
    expect(job.state).toBe('over');
    expect(job.left).toHaveLength(20);
    expect(web.downloads).toEqual([]);
  });
  test('disconnected while saving: nothing is left to retry on another server', async () => {
    phone.save = async () => { forecastServer.pairing = null; throw new HttpError(401); };
    await savePhotos(many(4));
    expect(job.state).toBe('idle');
    expect(job.left).toEqual([]);
  });
  test('the line by Save and Share is the server’s for this key', () => {
    expect(shareNote()).toContain('personal use');
    forecastServer.pairing = null;
    expect(shareNote()).toContain('Some states limit sharing');
  });
});

describe('the screen stays on only while it works', () => {
  test('saved, failed, stopped, shared: let go each time', async () => {
    await savePhotos(many(2));
    expect([awake[0], awake.at(-1)]).toEqual(['gallery on', 'gallery off']);
    closeJob();
    awake.length = 0;
    phone.save = async () => {
      throw new PhoneTrouble('no room');
    };
    await savePhotos(many(2));
    expect(awake.at(-1)).toBe('gallery off');
    closeJob();
    awake.length = 0;
    phone.save = async () => (stopJob(), 'saved');
    await savePhotos(many(3));
    expect(awake.at(-1)).toBe('gallery off');
    closeJob();
    awake.length = 0;
    await sharePhotos(many(2));
    expect([awake[0], awake.at(-1)]).toEqual(['gallery on', 'gallery off']);
  });
});
