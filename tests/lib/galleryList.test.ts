// The Gallery's list, layout and small pictures (lib/gallery.ts), with junk answers and fifty thousand photos. All made up.
import { forecastServer } from '../../src/lib/forecastServer';
import {
  dayAt, dayFor, dayTitle, GalleryList, galleryRequest, GalleryThumbs, HEAD, layout, normalizeDays, normalizePage, photoProblem, photoTime, slices, StorageAway, type GalleryPage, type GalleryPhoto,
} from '../../src/lib/gallery';
import { HttpError } from '../../src/lib/platform/http';
import { PhotoUnavailable } from '../../src/lib/serverPhotos';
import { flushPromises } from '@vue/test-utils';

const tick = flushPromises;
const P = (id: number, day: string, o: object = {}): GalleryPhoto => ({ id, ts: day ? `${day}T06:41:00` : null, day, camera: 'a', w: null, h: null, size: null, ...o });

/** A server with these days: pages of `most`, newest first, no date last. */
function server(days: [string, number][], undated = 0, most = 200) {
  const all: GalleryPhoto[] = [];
  let id = 1;
  for (const [d, n] of days) for (let i = 0; i < n; i++) all.push(P(id++, d));
  for (let i = 0; i < undated; i++) all.push(P(id++, ''));
  const calls: string[] = [];
  const page = async (from: { until: string } | { cursor: string }): Promise<GalleryPage> => {
    calls.push(JSON.stringify(from));
    const at = 'cursor' in from ? Number(from.cursor) : all.findIndex((p) => !p.day || p.day <= from.until);
    if (at < 0) return { photos: [], next: null };
    return { photos: all.slice(at, at + most), next: at + most < all.length ? String(at + most) : null };
  };
  return { all, calls, page, list: (o?: GalleryList) => new GalleryList({ days, undated }, [], o, page as any) };
}

describe('who may ask for it', () => {
  const as = (role: string, scopes: string[] = ['photos', 'activity']) => ({ url: 'https://forecast.example.com', token: 'made-up', role, scopes }) as any;
  afterEach(() => void (forecastServer.pairing = null));
  test('the owner, or a share key with the Gallery; every other key is refused before anything is sent', async () => {
    forecastServer.loaded = true;
    for (const p of [as('admin'), as('share', ['gallery'])]) {
      forecastServer.pairing = p;
      const r = await galleryRequest('/days');
      expect(r.url).toBe('https://forecast.example.com/api/v1/gallery/days');
      expect(r.headers.Authorization).toContain('made-up');
    }
    for (const p of [as('share'), as('owner'), as('')]) {
      forecastServer.pairing = p;
      await expect(galleryRequest('/days')).rejects.toThrow('doesn’t have the Gallery');
    }
  });
});

describe('junk answers', () => {
  test.each([undefined, null, '', 7, [], {}, { days: 'x' }, { days: [null, 3, ['2026-13-01', 4], ['2026-01-40', 2], ['2026-01-01', -3], ['2026-01-01', 'x']], undated: 'many' }])('days %j: none', (raw) => {
    expect(normalizeDays(raw)).toEqual({ days: [], undated: 0 });
  });
  test('days are newest first, a day given twice is one', () => {
    expect(normalizeDays({ days: [['2025-01-01', 2], ['2026-01-01', 1], ['2025-01-01', 3.9]], undated: 4 })).toEqual({ days: [['2026-01-01', 1], ['2025-01-01', 5]], undated: 4 });
  });
  test.each([undefined, null, {}, { photos: 'x', next: 4 }, { photos: [null, {}, { id: 'a' }, { id: -1 }, { id: 1.5 }] }])('page %j: none', (raw) => {
    expect(normalizePage(raw)).toEqual({ photos: [], next: null });
  });
  test('a photo with an unreadable date, camera or size is still a photo', () => {
    const [a, b] = normalizePage({ photos: [{ id: 5, ts: '2026-02-99T10:00', camera: 3, size: 'x', w: 0 }, { id: 6, ts: '2000-01-01T00:00:00', camera: 'c', size: 99, w: 4, h: 3 }] }).photos;
    expect(a).toEqual({ id: 5, ts: null, day: '', camera: null, w: null, h: null, size: null });
    expect(b).toMatchObject({ day: '2000-01-01', size: 99, w: 4, h: 3 });
    expect(photoTime(a)).toBe('No date');
  });
  test('one photo that can’t be opened is about that photo; a refused key is not', () => {
    for (const s of [404, 410, 415, 500, 503]) expect(photoProblem(new HttpError(s))).toBeInstanceOf(PhotoUnavailable);
    expect(photoProblem(new HttpError(503))).toBeInstanceOf(StorageAway);
    for (const e of [new HttpError(401), new HttpError(403), new TypeError('Failed to fetch')]) expect(photoProblem(e)).toBe(e);
  });
});

test('days in words: this year without the year, old and future clocks with it', () => {
  const now = new Date(2026, 11, 28);
  expect(dayTitle('2026-11-02', now)).toBe('Monday, November 2');
  expect(dayTitle('2000-01-01', now)).toBe('Saturday, January 1, 2000');
  expect(dayTitle('2031-05-06', now)).toContain('2031');
  expect(dayTitle('0099-05-06', now)).toContain('99');
  expect(dayTitle('', now)).toBe('No date');
});

describe('the list', () => {
  test('its length is right before any photo is here, and a page also fills the days after it', async () => {
    const s = server([['2026-03-03', 2], ['2026-03-02', 1], ['2026-03-01', 3]], 2);
    const l = s.list();
    expect(l.total).toBe(8);
    expect(await l.load('2026-03-03', 0)).toBe(true);
    expect(l.days.map((d) => d.photos.length)).toEqual([2, 1, 3, 2]);
    expect(s.calls).toHaveLength(1);
    expect(l.photo({ key: '', i: 1 })?.id).toBe(8);
    expect(await l.load('', 9)).toBe(false);
    expect(await l.load('1999-01-01', 0)).toBe(false);
  });

  test('a day of 900 comes page by page, only as far as it’s needed', async () => {
    const s = server([['2026-03-02', 900], ['2026-03-01', 5]]);
    const l = s.list();
    await l.load('2026-03-02', 250);
    expect(s.calls).toHaveLength(2);
    await l.load('2026-03-02', 899);
    expect(l.day('2026-03-02')!.photos.map((p) => p.id)).toEqual(Array.from({ length: 900 }, (_, i) => i + 1));
    expect(l.day('2026-03-01')!.photos).toHaveLength(5);
  });

  test('two wanting the same day ask once; a failure can be tried again', async () => {
    const s = server([['2026-03-02', 3]]);
    let fail = true;
    const l = new GalleryList({ days: [['2026-03-02', 3]], undated: 0 }, [], null, (async (f: any) => {
      if (fail) throw new TypeError('Failed to fetch');
      return s.page(f);
    }) as any);
    await expect(l.load('2026-03-02', 0)).rejects.toThrow();
    fail = false;
    await Promise.all([l.load('2026-03-02', 0), l.load('2026-03-02', 2)]);
    expect(s.calls).toHaveLength(1);
  });

  test('photos gone since the count: the day shrinks, and it never asks for ever', async () => {
    const l = new GalleryList({ days: [['2026-03-02', 30], ['2026-03-01', 2]], undated: 0 }, [], null, (async () => ({ photos: [P(1, '2026-03-02')], next: null })) as any);
    expect(await l.load('2026-03-02', 20)).toBe(false);
    expect(l.day('2026-03-02')!.n).toBe(1);
    const none = new GalleryList({ days: [['2026-03-02', 30]], undated: 0 }, [], null, (async () => ({ photos: [], next: 'x' })) as any);
    expect(await none.load('2026-03-02', 0)).toBe(false);
    expect(none.total).toBe(0);
  });

  test('brought up to date: a day with the same count keeps its photos, a changed one is asked for again', async () => {
    const s = server([['2026-03-02', 2], ['2026-03-01', 2]]);
    const old = s.list();
    await old.load('2026-03-02', 0);
    const l = new GalleryList({ days: [['2026-03-02', 3], ['2026-03-01', 2]], undated: 0 }, [], old, s.page as any);
    expect(l.days.map((d) => d.photos.length)).toEqual([0, 2]);
  });

  test('next, previous and a range go across days; more than the most is null, not a part', () => {
    const l = server([['2026-03-03', 2], ['2026-03-01', 60]], 1).list();
    expect(l.step({ key: '2026-03-03', i: 1 }, 1)).toEqual({ key: '2026-03-01', i: 0 });
    expect(l.step({ key: '2026-03-01', i: 0 }, -1)).toEqual({ key: '2026-03-03', i: 1 });
    expect(l.step({ key: '2026-03-01', i: 59 }, 1)).toEqual({ key: '', i: 0 });
    expect(l.step({ key: '2026-03-03', i: 0 }, -1)).toBeNull();
    expect(l.step({ key: '', i: 0 }, 1)).toBeNull();
    expect(l.step({ key: 'gone', i: 0 }, 1)).toBeNull();
    const back = l.range({ key: '2026-03-01', i: 1 }, { key: '2026-03-03', i: 0 }, 50)!;
    expect(back).toHaveLength(4);
    expect(back[0]).toEqual({ key: '2026-03-03', i: 0 });
    expect(l.range({ key: '2026-03-01', i: 0 }, { key: '2026-03-01', i: 49 }, 50)).toHaveLength(50);
    expect(l.range({ key: '2026-03-01', i: 0 }, { key: '2026-03-01', i: 50 }, 50)).toBeNull();
  });
});

describe('the layout', () => {
  const days = Array.from({ length: 1000 }, () => ({ n: 50 }));
  test('fifty thousand photos: at most a few dozen tiles for a screen, at any place', () => {
    const g = layout(days, 390);
    expect(g.cols).toBe(3);
    for (const y of [0, 1234, g.height / 2, g.height - 800]) {
      const s = slices(days, g, y, y + 800);
      const n = s.reduce((a, x) => a + x.to - x.from, 0);
      expect(n).toBeGreaterThan(5);
      expect(n).toBeLessThan(60);
      expect(s[0].top).toBeLessThanOrEqual(y);
    }
    expect(dayAt(g, g.tops[700] + 3)).toBe(700);
    expect(dayAt(g, g.tops[700] - 1)).toBe(699);
  });
  test('no day, one photo, a day that emptied, a narrow or huge page', () => {
    expect(layout([], 360).height).toBe(0);
    expect(slices([], layout([], 360), 0, 900)).toEqual([]);
    const g = layout([{ n: 0 }, { n: 1 }], 0);
    expect(slices([{ n: 0 }, { n: 1 }], g, 0, 900)).toEqual([{ d: 1, top: 0, height: HEAD + g.row, from: 0, to: 1 }]);
    const wide = layout([{ n: 100 }], 2400);
    expect(wide.cols * wide.tile + (wide.cols - 1) * wide.gap).toBeLessThanOrEqual(2400);
    expect(wide.cols).toBeGreaterThan(9);
  });
  test('a picked date: that day, else the nearest older one, else the oldest', () => {
    const d = [{ key: '2026-03-09', n: 1 }, { key: '2026-03-05', n: 0 }, { key: '2026-03-02', n: 4 }, { key: '', n: 3 }];
    expect(dayFor(d, '2026-03-09')).toBe('2026-03-09');
    expect(dayFor(d, '2026-03-06')).toBe('2026-03-02');
    expect(dayFor(d, '2020-01-01')).toBe('2026-03-02');
    expect(dayFor([{ key: '', n: 3 }], '2020-01-01')).toBeNull();
  });
});

describe('small pictures', () => {
  const gone: string[] = [];
  beforeEach(() => {
    let n = 0;
    gone.length = 0;
    URL.createObjectURL = () => `blob:${++n}`;
    URL.revokeObjectURL = (u: string) => void gone.push(u);
  });
  const wait = () => {
    const asked = new Map<number, { ok: () => void; no: (e: unknown) => void; signal: AbortSignal }>();
    const f = (id: number, signal: AbortSignal) => new Promise<Blob>((ok, no) => asked.set(id, { ok: () => ok(new Blob(['x'])), no, signal }));
    return { asked, f };
  };

  test('a few at a time, nearest first; ones scrolled past are given up', async () => {
    const { asked, f } = wait();
    const t = new GalleryThumbs(100, () => {}, 2, f);
    t.show([1, 2, 3]);
    expect([...asked.keys()]).toEqual([1, 2]);
    t.show([9, 2]);
    expect(asked.get(1)!.signal.aborted).toBe(true);
    expect(asked.get(2)!.signal.aborted).toBe(false);
    expect([...asked.keys()]).toEqual([1, 2, 9]);
    asked.get(9)!.ok();
    await tick();
    expect(t.urls.has(9)).toBe(true);
    t.pause();
    expect(asked.get(2)!.signal.aborted).toBe(true);
  });

  test('past what it keeps, the ones seen longest ago go, never the ones on screen', async () => {
    const t = new GalleryThumbs(3, () => {}, 4, async () => new Blob(['x']));
    for (const ids of [[1, 2], [3, 4], [5, 6]]) (t.show(ids), await tick());
    expect([...t.urls.keys()]).toEqual([4, 5, 6]);
    expect(gone).toHaveLength(3);
    t.show([1, 2, 3, 4, 5]);
    await tick();
    expect([1, 2, 3, 4, 5].every((i) => t.urls.has(i))).toBe(true);
    t.clear();
    expect(t.urls.size).toBe(0);
    expect(new Set(gone).size).toBe(gone.length);
  });

  test('no connection: tried once more, then it stops and says so once; Retry goes on', async () => {
    let up = false,
      calls = 0;
    const said: unknown[] = [];
    const t = new GalleryThumbs(50, (e) => said.push(e), 2, async () => {
      calls++;
      if (!up) throw new TypeError('Failed to fetch');
      return new Blob(['x']);
    });
    t.show([1, 2, 3, 4, 5, 6]);
    await tick();
    expect(said).toHaveLength(1);
    const before = calls;
    t.show([7, 8]);
    await tick();
    expect(calls).toBe(before);
    up = true;
    t.resume();
    await tick();
    expect(t.urls.size).toBe(2);
  });

  test('a gone or damaged photo is only itself; storage that’s away is also said, and both are asked again on Retry', async () => {
    const said: unknown[] = [];
    let away = true;
    const changed: number[] = [];
    const t = new GalleryThumbs(50, (e) => said.push(e), 2, async (id) => {
      if (id === 1) throw new PhotoUnavailable('gone');
      if (id === 2 && away) throw new StorageAway();
      return new Blob(['x']);
    });
    t.onChange = (id) => changed.push(id);
    t.show([1, 2, 3]);
    await tick();
    expect([...t.bad]).toEqual([1, 2]);
    expect(t.urls.has(3)).toBe(true);
    expect(said).toHaveLength(1);
    expect(changed).toEqual(expect.arrayContaining([1, 2, 3]));
    away = false;
    t.resume();
    await tick();
    expect([...t.bad]).toEqual([1]);
    t.broken(3);
    expect(t.bad.has(3) && !t.urls.has(3)).toBe(true);
  });
});
