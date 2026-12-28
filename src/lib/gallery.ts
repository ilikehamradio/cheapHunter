/**
 * The Gallery: every photo on your own CheapHunter Forecast server as a phone's gallery shows them, whole pictures by
 * day, newest first. The admin access key, or a Privileged share key its owner gave the Gallery (shareAccess.ts): any other
 * key is refused before anything is sent, and the server refuses it too. A share key gets clean copies only.
 *
 *   (both lists: camera=, and animal= on a server that has it: lib/galleryAnimals.ts)
 *   GET /api/v1/gallery/days                 how many photos each day has (and how many have no date)
 *   GET /api/v1/gallery?until=|cursor=       a page of them: id, time, camera, size
 *   GET /api/v1/gallery/{id}/thumb | full    the whole picture, small or for the screen
 *   GET /api/v1/gallery/{id}/original        the file as the camera wrote it (Save: galleryOut.ts)
 *   GET /api/v1/gallery/{id}/clean           a copy made from the picture alone, no hidden details (Share)
 *
 * The page is laid out from the days, so its length is right from the start and nothing jumps as pages come in; only
 * the part on screen is asked for (GalleryList). Photos on screen live in memory only and the small ones seen longest
 * ago go first (GalleryThumbs); the key goes in a header, never in an address.
 */
import { markRaw, shallowRef } from 'vue';
import { isConnectionFailure, keyRequest } from './forecastServer';
import { getImage, getJson, HttpError, type ImageAnswer } from './platform/http';
import { fmtClock, PhotoUnavailable, UNAVAILABLE_HEADER } from './serverPhotos';
import { canSeeGallery } from './shareAccess';

/** The address and headers for a Gallery request, for a key that sees it. */
export const galleryRequest = (path: string) => keyRequest(`/gallery${path}`, canSeeGallery, 'This key doesn’t have the Gallery.');

/** One photo. day: YYYY-MM-DD, or '' with no (readable) date. size: the original's bytes, when the server says. */
export type GalleryPhoto = { id: number; ts: string | null; day: string; camera: string | null; w: number | null; h: number | null; size: number | null };
export type GalleryDays = { days: [string, number][]; undated: number };
export type GalleryPage = { photos: GalleryPhoto[]; next: string | null };
export type GalleryKind = 'thumb' | 'full' | 'original' | 'clean';

/** Photos asked for at once (the server's most). */
export const PAGE = 200;
/** Where the photos with no date start: after every day there can be. */
const BEFORE_ALL = '0001-01-01';

/** A server from before the Gallery. */
export class GalleryNeedsUpdate extends Error {
  constructor() {
    super('Your server needs an update before it can show the Gallery.');
  }
}

/** A server that doesn't know the animal filter answers with every photo: that's never shown as the picked animal's. */
export class NoAnimalFilter extends Error {}

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);

export function normalizeDays(raw: any): GalleryDays {
  const seen = new Map<string, number>();
  for (const d of Array.isArray(raw?.days) ? raw.days : []) if (Array.isArray(d) && isDay(d[0]) && count(d[1])) seen.set(d[0], (seen.get(d[0]) ?? 0) + count(d[1]));
  return { days: [...seen].sort((a, b) => (a[0] < b[0] ? 1 : -1)), undated: count(raw?.undated) };
}

export function normalizePage(raw: any): GalleryPage {
  const photos: GalleryPhoto[] = [];
  for (const p of Array.isArray(raw?.photos) ? raw.photos : []) {
    if (!p || !Number.isInteger(p.id) || p.id <= 0) continue;
    const ts = typeof p.ts === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(p.ts) && isDay(p.ts.slice(0, 10)) ? p.ts : null;
    photos.push(
      markRaw({ id: p.id, ts, day: ts ? ts.slice(0, 10) : '', camera: typeof p.camera === 'string' && p.camera ? p.camera : null, w: count(p.w) || null, h: count(p.h) || null, size: count(p.size) || null }),
    );
  }
  return { photos, next: typeof raw?.next === 'string' && raw.next ? raw.next : null };
}

const filters = (cameras: string[], animal: string) => [...cameras.map((c) => `camera=${encodeURIComponent(c)}`), ...(animal ? [`animal=${encodeURIComponent(animal)}`] : [])];
function filtered(raw: any, animal: string) {
  if (animal && raw?.animal !== animal) throw new NoAnimalFilter();
  return raw;
}

async function ask(path: string, query: string[]): Promise<any> {
  const r = await galleryRequest(path);
  try {
    return await getJson(query.length ? `${r.url}?${query.join('&')}` : r.url, { headers: r.headers, timeoutMs: 30000 });
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new GalleryNeedsUpdate();
    throw e;
  }
}

export async function getDays(cameras: string[] = [], animal = ''): Promise<GalleryDays> {
  try {
    return normalizeDays(filtered(await ask('/days', filters(cameras, animal)), animal));
  } catch (e) {
    // an animal no photo has any more (the last one was corrected)
    if (animal && e instanceof HttpError && e.status === 422) return { days: [], undated: 0 };
    throw e;
  }
}

export const getPage = async (from: { until: string } | { cursor: string }, cameras: string[] = [], animal = ''): Promise<GalleryPage> =>
  normalizePage(filtered(await ask('', [`limit=${PAGE}`, 'until' in from ? `until=${from.until}` : `cursor=${encodeURIComponent(from.cursor)}`, ...filters(cameras, animal)]), animal));

/** The photo's storage doesn't answer now (it's off, or its disk is unplugged); it may again later. */
export class StorageAway extends PhotoUnavailable {
  constructor() {
    super('Your server can’t reach this photo’s storage right now.');
  }
}

/** An answer about one photo that isn't about the key: that photo can't be opened, in plain words. */
export function photoProblem(e: unknown): unknown {
  if (!(e instanceof HttpError) || e.status === 401 || e.status === 403) return e;
  if (e.status === 404 || e.status === 410) return new PhotoUnavailable('This photo isn’t in your photo storage any more.');
  if (e.status === 415) return new PhotoUnavailable('This photo’s file is damaged and can’t be opened.');
  if (e.status === 503) return new StorageAway();
  return new PhotoUnavailable('Your server can’t open this photo right now.');
}

/** One photo's picture or file, into memory only. A photo the server can't open is PhotoUnavailable. */
export async function getPhoto(id: number, kind: GalleryKind, signal?: AbortSignal): Promise<ImageAnswer> {
  const r = await galleryRequest(`/${id}/${kind}`);
  const img = await getImage(r.url, { headers: r.headers, signal, timeoutMs: kind === 'thumb' ? 30000 : 120000 }).catch((e) => {
    throw photoProblem(e);
  });
  if (img.headers[UNAVAILABLE_HEADER] === 'unavailable' || !img.blob.size) throw new PhotoUnavailable('Your server can’t open this photo right now.');
  return img;
}

/** "Monday, November 2", with the year when it isn't this one. */
export function dayTitle(day: string, now = new Date()): string {
  if (!day) return 'No date';
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(2000, 0, 1);
  t.setFullYear(y, m - 1, d); // new Date(99, …) would be 1999
  return t.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', ...(y === now.getFullYear() ? {} : { year: 'numeric' }) });
}

/** "Monday, November 2 · 6:41 AM", or "No date". */
export const photoTime = (p: GalleryPhoto): string => (p.ts ? `${dayTitle(p.day)} · ${fmtClock(p.ts)}` : 'No date');

// ---------------------------------------------------------------- the list

/** A day on the page. n: how many it has; photos: the ones here so far, from its newest; done: all of them. */
export type Day = { key: string; n: number; photos: GalleryPhoto[]; next: string | null; done: boolean };
/** A photo's place: its day and its number there. */
export type Place = { key: string; i: number };

/**
 * Every day and its count at once, and each day's photos as they're needed. `rev` counts the changes (shallow: fifty
 * thousand photos aren't watched one by one).
 */
export class GalleryList {
  rev = shallowRef(0);
  days: Day[] = [];
  total = 0;
  private byKey = new Map<string, Day>();
  private busy = new Map<Day, Promise<void>>();

  constructor(
    d: GalleryDays,
    readonly cameras: string[] = [],
    old?: GalleryList | null,
    private page: typeof getPage = getPage,
    /** The picked animal's key; '': all photos. */
    readonly animal = '',
  ) {
    const add = (key: string, n: number) => {
      // the same count as before: its photos are still right (a new photo makes it another count)
      const had = old?.byKey.get(key);
      const day: Day = had && had.n === n ? { ...had } : { key, n, photos: [], next: null, done: false };
      this.days.push(day);
      this.byKey.set(key, day);
    };
    for (const [k, n] of d.days) add(k, n);
    if (d.undated) add('', d.undated);
    this.tally();
  }

  private tally() {
    this.total = this.days.reduce((a, d) => a + d.n, 0);
  }

  day(key: string) {
    return this.byKey.get(key);
  }
  photo(at: Place): GalleryPhoto | undefined {
    return this.byKey.get(at.key)?.photos[at.i];
  }
  private index(key: string) {
    return this.days.findIndex((x) => x.key === key);
  }

  /** The next photo on the page (d: 1, older) or the one before it (-1); null at either end. */
  step(at: Place, d: 1 | -1): Place | null {
    let k = this.index(at.key);
    if (k < 0) return null;
    const i = at.i + d;
    if (i >= 0 && i < this.days[k].n) return { key: at.key, i };
    for (k += d; k >= 0 && k < this.days.length; k += d) if (this.days[k].n) return { key: this.days[k].key, i: d > 0 ? 0 : this.days[k].n - 1 };
    return null;
  }

  /** The places from a to b in the page's order, both counted; null when there are more than `most`. */
  range(a: Place, b: Place, most: number): Place[] | null {
    const [ka, kb] = [this.index(a.key), this.index(b.key)];
    if (kb < ka || (ka === kb && b.i < a.i)) [a, b] = [b, a];
    const out: Place[] = [];
    for (let p: Place | null = a; p; p = this.step(p, 1)) {
      if (out.length === most) return null;
      out.push(p);
      if (p.key === b.key && p.i === b.i) break;
    }
    return out;
  }

  /** Has the day's photos up to number `i`, asking for as many pages as that takes. False: there's no such photo. */
  async load(key: string, i: number, wanted: () => boolean = () => true): Promise<boolean> {
    const day = this.byKey.get(key);
    if (!day) return false;
    while (!day.photos[i] && !day.done) {
      if (!wanted()) return false;
      await this.more(day);
    }
    return !!day.photos[i];
  }

  private more(day: Day): Promise<void> {
    const had = this.busy.get(day);
    if (had) return had;
    const p = (async () => {
      const cursor = day.photos.length ? day.next : null;
      this.take(day, await this.page(cursor ? { cursor } : { until: day.key || BEFORE_ALL }, this.cameras, this.animal), !!cursor);
    })().finally(() => this.busy.delete(day));
    this.busy.set(day, p);
    return p;
  }

  /** A page goes to the days it's about: the one asked for, and any older ones it reached. */
  private take(day: Day, got: GalleryPage, onward: boolean) {
    const runs: GalleryPhoto[][] = [];
    for (const p of got.photos) {
      const last = runs[runs.length - 1];
      if (last && last[0].day === p.day) last.push(p);
      else runs.push([p]);
    }
    const before = onward ? day.photos.length : 0;
    let came = false;
    runs.forEach((run, r) => {
      const d = this.byKey.get(run[0].day);
      if (!d || d.done) return;
      if (d === day) {
        const seen = new Set(onward ? d.photos.map((p) => p.id) : []);
        d.photos = [...(onward ? d.photos : []), ...run.filter((p) => !seen.has(p.id) && seen.add(p.id))];
        came = d.photos.length > before;
      } else {
        // an older day gets its first photos only from a run that starts at its start
        if (r === 0 || run.length <= d.photos.length) return;
        d.photos = run;
      }
      if (r === runs.length - 1 && got.next) d.next = got.next;
      else this.finish(d);
    });
    // nothing more of this day came: it has fewer than it said, and asking again wouldn't help
    if (!day.done && !came) this.finish(day);
    for (const d of this.days) if (!d.done && d.photos.length >= d.n) this.finish(d);
    this.tally();
    this.rev.value++;
  }

  private finish(d: Day) {
    d.done = true;
    d.next = null;
    d.n = d.photos.length;
  }
}

/** The same cameras and animal: the photos in one are the photos in the other, but for what came or went. */
export const sameFilter = (a: GalleryList, b: GalleryList) => a.animal === b.animal && a.cameras.join() === b.cameras.join();

// ---------------------------------------------------------------- the layout

export const HEAD = 48;
/** A picture's box is 4:3, the shape most trail cameras take; a wider one is whole in it, with a little room above and below. */
const SHAPE = 3 / 4;

export type Grid = { width: number; cols: number; gap: number; tile: number; row: number; tops: number[]; height: number };

/** Where each day starts, at this width. Whole pixels, so tiles sit sharp. */
export function layout(days: { n: number }[], width: number): Grid {
  const w = Math.max(200, Math.floor(width)),
    wide = w >= 700,
    gap = wide ? 6 : 3;
  const cols = Math.max(3, Math.floor((w + gap) / ((wide ? 190 : 116) + gap)));
  const tile = Math.floor((w - gap * (cols - 1)) / cols);
  const row = Math.round(tile * SHAPE) + gap;
  const tops: number[] = [];
  let y = 0;
  for (const d of days) {
    tops.push(y);
    if (d.n) y += HEAD + Math.ceil(d.n / cols) * row + 8;
  }
  return { width: w, cols, gap, tile, row, tops, height: y };
}

/** The last day that starts at or above y. */
export function dayAt(g: Grid, y: number): number {
  let lo = 0,
    hi = Math.max(0, g.tops.length - 1);
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (g.tops[mid] <= y) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** What's between y0 and y1: for each day there, its box and its photos' numbers. */
export type Slice = { d: number; top: number; height: number; from: number; to: number };
export function slices(days: { n: number }[], g: Grid, y0: number, y1: number): Slice[] {
  const out: Slice[] = [];
  if (!days.length) return out;
  for (let d = dayAt(g, Math.max(0, y0)); d < days.length && g.tops[d] < y1; d++) {
    const n = days[d].n;
    if (!n) continue;
    const top = g.tops[d],
      rows = Math.ceil(n / g.cols);
    const row = (y: number) => Math.min(rows, Math.max(0, (y - top - HEAD) / g.row));
    out.push({ d, top, height: HEAD + rows * g.row, from: Math.min(n, Math.floor(row(y0)) * g.cols), to: Math.min(n, Math.ceil(row(y1)) * g.cols) });
  }
  return out;
}

/** The day to go to for a picked date: that day, else the nearest older one, else the oldest. */
export const dayFor = (days: { key: string; n: number }[], date: string): string | null => {
  const dated = days.filter((d) => d.key && d.n);
  return (dated.find((d) => d.key <= date) ?? dated[dated.length - 1])?.key ?? null;
};

// ---------------------------------------------------------------- the small pictures

/**
 * The small pictures around the screen, a few asked for at a time: always the ones wanted now, nearest first, never a
 * line of ones already flung past. Past `keep`, the ones seen longest ago are let go. No connection: it stops asking
 * until resume(). Each is decoded before it's shown, so drawing it never holds up a scroll.
 */
export class GalleryThumbs {
  /** id -> its address in memory. */
  urls = new Map<number, string>();
  /** Photos the server couldn't open. */
  bad = new Set<number>();
  /** A picture came, went, or can't be opened (the grid draws just that tile). */
  onChange: (id: number) => void = () => {};
  private want: number[] = [];
  private asking = new Map<number, AbortController>();
  private tries = new Set<number>();
  /** Longest ago first. */
  private seen = new Set<number>();
  private stopped = false;

  constructor(
    private keep: number,
    public onTrouble: (e: unknown) => void = () => {},
    private atOnce = 8,
    private fetcher: (id: number, signal: AbortSignal) => Promise<Blob> = async (id, signal) => (await getPhoto(id, 'thumb', signal)).blob,
  ) {}

  /** ids: nearest to the screen first. */
  show(ids: number[]) {
    this.want = ids;
    const set = new Set(ids);
    for (const [id, c] of this.asking) if (!set.has(id)) (this.asking.delete(id), c.abort());
    for (const id of ids) if (this.urls.has(id)) (this.seen.delete(id), this.seen.add(id));
    this.next();
  }

  private next() {
    if (this.stopped) return;
    for (const id of this.want) {
      if (this.asking.size >= this.atOnce) return;
      if (!this.urls.has(id) && !this.bad.has(id) && !this.asking.has(id)) void this.fetch(id);
    }
  }

  private async fetch(id: number) {
    const c = new AbortController();
    this.asking.set(id, c);
    try {
      const b = await this.fetcher(id, c.signal);
      if (c.signal.aborted) return;
      this.tries.delete(id);
      this.urls.set(id, URL.createObjectURL(b));
      this.seen.add(id);
      this.trim();
      this.onChange(id);
    } catch (e) {
      if (c.signal.aborted) return;
      if (e instanceof PhotoUnavailable) {
        this.bad.add(id);
        this.onChange(id);
        // the others may be in another storage: they're still asked for
        if (e instanceof StorageAway) this.onTrouble(e);
      }
      else if (isConnectionFailure(e) && !this.tries.has(id)) this.tries.add(id); // once more by itself
      else if (!this.stopped) {
        this.stopped = true;
        this.onTrouble(e);
      }
    } finally {
      if (this.asking.get(id) === c) {
        this.asking.delete(id);
        this.next();
      }
    }
  }

  private trim() {
    if (this.urls.size <= this.keep) return;
    const shown = new Set(this.want);
    for (const id of [...this.seen]) {
      if (this.urls.size <= this.keep) return;
      if (!shown.has(id)) this.drop(id);
    }
  }
  private drop(id: number) {
    URL.revokeObjectURL(this.urls.get(id)!);
    this.urls.delete(id);
    this.seen.delete(id);
  }
  /** A picture that came but can't be drawn. */
  broken(id: number) {
    if (this.urls.has(id)) this.drop(id);
    this.bad.add(id);
    this.onChange(id);
  }

  /** Asks again, also for the ones that couldn't be opened. */
  resume() {
    this.stopped = false;
    this.tries.clear();
    const again = [...this.bad];
    this.bad.clear();
    again.forEach((id) => this.onChange(id));
    this.next();
  }
  /** Stops asking (the screen is left); what's here stays, so coming back shows it at once. */
  pause() {
    this.show([]);
  }
  clear() {
    this.pause();
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.urls.clear();
    this.bad.clear();
    this.seen.clear();
    this.tries.clear();
    this.stopped = false;
  }
}
