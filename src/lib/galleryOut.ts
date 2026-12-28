/**
 * Save and Share in the Gallery: only the photos picked, only on a tap. For the owner, and for a Privileged share key its
 * owner gave Save and share: that one gets clean copies both ways, never an original.
 *
 * - Save: the full-size originals, unchanged. On the phone they go into its own photos (Pictures/Cheap Hunter), two at a
 *   time; in a browser each is a download, and many are one zip.
 * - Share: clean copies, made by the server from the picture alone (no GPS position, camera serial or other hidden
 *   details), all in the device's one share sheet. The app itself sends nothing to anyone.
 *
 * One job at a time. It goes on while the owner looks around (`job` says how far it is), can be stopped, and says what
 * didn't get through: failed ones are never left out quietly, and Retry does only those.
 */
import { ref, shallowReactive } from 'vue';
import { explainError, forecastServer, isConnectionFailure } from './forecastServer';
import { galleryRequest, getPhoto, photoProblem, type GalleryPhoto } from './gallery';
import { HttpError, postForFile, postJson } from './platform/http';
import { keepScreenOn } from './platform/keepAwake';
import {
  browserDownload, browserShare, browserShares, copyToShare, freeSpace, onPhone, OutCanceled, PhoneTrouble, readyToSave, saveToPhone, shareCopies, SHARED_FOR_MS, stopCopies, sweepCopies,
} from './platform/photoOut';
import { PhotoUnavailable } from './serverPhotos';
import { SAVE_LINE } from './shareAccess';

/** The most at once, for Save and for Share (the server's zip has the same limit). */
export const MAX = 50;
/** In a browser: more than this at once and it's one zip. */
export const ZIP_OVER = 10;
/** Left free on the phone. */
const KEEP_FREE = 100e6;

export type OutKind = 'save' | 'share';
export type Job = {
  kind: OutKind | null;
  /** running; ready: a browser's share sheet needs a fresh tap; over: there's something to say (words). */
  state: 'idle' | 'running' | 'ready' | 'over';
  total: number;
  done: number;
  words: string;
  /** What Retry does: the ones that didn't get through. */
  left: GalleryPhoto[];
  /** Stopped by the owner: "Save the rest", not "Retry". */
  stopped: boolean;
  /** Saved one by one in a browser, which may have blocked some: these are offered as one zip. */
  zip: GalleryPhoto[];
  /** One photo, from the open photo: that screen says what happened. */
  single: boolean;
  /** Share when some couldn't be copied: how many could ("Share the other 11"). */
  partial: number;
};
const IDLE: Job = { kind: null, state: 'idle', total: 0, done: 0, words: '', left: [], stopped: false, zip: [], single: false, partial: 0 };
export const job = shallowReactive<Job>({ ...IDLE });
/** The copies for a share sheet that hasn't opened yet. */
let copies: (string | File)[] = [];
/** What a browser is fetching now that Cancel can cut short: a share key's zip, or the copies to share. */
let fetching: AbortController | null = null;
const isGuest = () => forecastServer.pairing?.role === 'share';
/** What Save keeps: the file the camera wrote, or for a share key a copy without its hidden details. */
const keeps = () => (isGuest() ? 'clean' : 'original');

export const working = () => job.state === 'running' || job.state === 'ready';
export function closeJob() {
  copies = [];
  Object.assign(job, IDLE);
}
export function stopJob() {
  if (job.state === 'ready') return closeJob();
  if (job.state !== 'running') return;
  job.stopped = true;
  fetching?.abort();
  if (onPhone()) void stopCopies();
}

/** The photo that's open, large; null: none. */
export const showing = ref<number | null>(null);
/** Another photo is open, or none: a share of the one before isn't wanted any more, being fetched or waiting for a tap. */
export function showPhoto(id: number | null) {
  if (id === showing.value) return;
  showing.value = id;
  if (job.single && job.kind === 'share') stopJob();
}

/** The same photo always gets the same name, and no two photos do: that's how one saved before is known. */
export const outName = (p: GalleryPhoto) => `trail-photo-${p.ts ? `${p.ts.slice(0, 10)}-${p.ts.slice(11, 16).replace(':', '')}` : 'no-date'}-${p.id}.jpg`;

const num = (k: number) => k.toLocaleString('en-US');
export const photosWord = (k: number) => `${num(k)} photo${k === 1 ? '' : 's'}`;
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);

/** What these need, from the sizes the server gave (the others counted as the average of those); 0 when it gave none. */
export function needs(ps: GalleryPhoto[]): number {
  const known = ps.filter((p) => p.size).map((p) => p.size!);
  return known.length ? Math.round((known.reduce((a, b) => a + b, 0) / known.length) * ps.length) : 0;
}

export type Tally = { ok: number; already: number; bad: GalleryPhoto[]; lost: GalleryPhoto[]; why: string };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Each photo through `one`, `atOnce` at a time. One the server can't open is set aside and the rest go on; no
 * connection (after a second try), trouble on the phone or a refused key stops it, with everything not done left to retry.
 */
async function each(ps: GalleryPhoto[], atOnce: number, one: (p: GalleryPhoto, i: number) => Promise<'saved' | 'already'>): Promise<Tally> {
  const t: Tally = { ok: 0, already: 0, bad: [], lost: [], why: '' };
  const missed = new Set<number>();
  let next = 0,
    over = false;
  const go = () => !over && !job.stopped;
  /** One photo; false: it wasn't done, for a reason that isn't about it. */
  const take = async (i: number, again = false): Promise<boolean> => {
    try {
      if ((await one(ps[i], i)) === 'already') t.already++;
      else t.ok++;
      return true;
    } catch (e) {
      if (e instanceof PhotoUnavailable) {
        t.bad.push(ps[i]);
        return true;
      }
      const signal = isConnectionFailure(e) && !(e instanceof PhoneTrouble) && !(e instanceof OutCanceled);
      if (signal && !again && go()) {
        await wait(1500);
        if (go()) return take(i, true);
      }
      if (go()) {
        over = true;
        t.why = signal ? 'no connection to your server' : e instanceof PhoneTrouble ? e.message : explainError(e);
      }
      return false;
    }
  };
  const worker = async () => {
    while (go() && next < ps.length) {
      const i = next++;
      if (await take(i)) job.done++;
      else missed.add(i);
    }
  };
  await Promise.all(Array.from({ length: atOnce }, worker));
  t.lost = ps.filter((_, i) => missed.has(i) || i >= next);
  return t;
}

/** "11 photos saved, 1 couldn’t be read." */
export function saidOf(t: Tally, kind: OutKind, stopped = false, where = ' saved'): string {
  const out: string[] = [];
  const add = (k: number, what: string) => k && out.push(`${out.length ? num(k) : photosWord(k)}${what}`);
  if (kind === 'save') {
    add(t.ok, where);
    add(t.already, ' already on this phone');
  }
  add(t.bad.length, ' couldn’t be read');
  add(t.lost.length, ` not ${kind === 'save' ? 'saved' : 'ready'}${t.why ? `: ${t.why.replace(/[.\s]+$/, '')}` : ''}`);
  return `${stopped ? 'Stopped. ' : ''}${out.join(', ')}.`;
}

function begin(kind: OutKind, ps: GalleryPhoto[], single: boolean) {
  copies = [];
  Object.assign(job, IDLE, { kind, state: 'running', total: ps.length, single });
}
const end = (words: string, more: Partial<Job> = {}) => void Object.assign(job, { state: 'over', words }, more);

/** One job: the screen stays on while it runs, and whatever goes wrong is said. True: every photo got through. */
async function run(kind: OutKind, ps: GalleryPhoto[], single: boolean, work: () => Promise<boolean>): Promise<boolean> {
  if (working() || !ps.length || ps.length > MAX) return false;
  begin(kind, ps, single);
  const key = forecastServer.pairing?.token;
  void keepScreenOn('gallery', true);
  try {
    return await work();
  } catch (e) {
    if (e instanceof OutCanceled || /cancel/i.test(String((e as Error)?.message))) closeJob();
    else end(explainError(e), { left: ps });
    return false;
  } finally {
    void keepScreenOn('gallery', false);
    // disconnected, or another server: these photos aren't its, so there's nothing to retry
    if (forecastServer.pairing?.token !== key) closeJob();
  }
}

const from = async (p: GalleryPhoto, kind: 'original' | 'clean') => ({ ...(await galleryRequest(`/${p.id}/${kind}`)), name: outName(p) });
const orProblem = <T>(x: Promise<T>): Promise<T> =>
  x.catch((e) => {
    throw photoProblem(e);
  });

/** Save the originals (a share key: clean copies). How it went is in `job` (state 'over'). */
export const savePhotos = (ps: GalleryPhoto[], single = false) =>
  run('save', ps, single, async () => {
    if (!onPhone()) return ps.length > ZIP_OVER ? zip(ps) : downloads(ps, keeps(), true);
    const folder = await readyToSave();
    const need = needs(ps),
      free = await freeSpace();
    if (need && free !== null && free < need + KEEP_FREE) {
      end(`Not enough room on this phone: ${ps.length === 1 ? 'this photo needs' : 'these photos need'} about ${size(need)}, and ${size(free)} is free.`, { left: ps });
      return false;
    }
    const t = await each(ps, 2, async (p) => orProblem(saveToPhone(await from(p, keeps()), folder)));
    const left = [...t.bad, ...t.lost];
    const where = left.length ? ' saved' : folder ? ' saved in the folder you picked' : ' saved to your phone’s photos, in the album Cheap Hunter';
    end(saidOf(t, 'save', job.stopped, where), { left });
    return !left.length;
  });

/** A browser's downloads, one by one. */
async function downloads(ps: GalleryPhoto[], kind: 'original' | 'clean', orZip = false): Promise<boolean> {
  const t = await each(ps, 1, async (p, i) => {
    const { blob } = await getPhoto(p.id, kind);
    if (job.stopped) throw new OutCanceled('canceled');
    if (i) await wait(350); // back to back, some browsers keep only the last one
    browserDownload(blob, outName(p));
    return 'saved';
  });
  const left = [...t.bad, ...t.lost];
  end(saidOf(t, 'save', job.stopped, ' sent to your downloads'), { left, zip: orZip && ps.length > 1 && !left.length ? ps : [] });
  return !left.length;
}

/** One zip, which the browser fetches itself, straight to the disk. A share key's page fetches it: that key goes in a header. */
async function zip(ps: GalleryPhoto[]): Promise<boolean> {
  if (isGuest()) return zipHere(ps);
  const r = await galleryRequest('/zip/link');
  const got = await postJson(r.url, { ids: ps.map((p) => p.id) }, { headers: r.headers, timeoutMs: 60000 }).catch((e) => {
    throw e instanceof HttpError && e.status === 404 ? new Error(`Your server needs an update to save this many at once. Pick ${ZIP_OVER} or fewer.`) : e;
  });
  const at = typeof got?.url === 'string' ? new URL(got.url, r.url) : null;
  if (!at || at.origin !== new URL(r.url).origin) throw new Error('The server’s answer wasn’t readable. Try again.');
  if (job.stopped) return closeJob(), false;
  browserDownload(at.href, 'trail-photos.zip');
  job.done = ps.length;
  end(`Your browser is downloading one zip file with ${photosWord(ps.length)}.`);
  return true;
}
async function zipHere(ps: GalleryPhoto[]): Promise<boolean> {
  const r = await galleryRequest('/zip');
  fetching = new AbortController();
  try {
    const file = await postForFile(r.url, { ids: ps.map((p) => p.id) }, { headers: r.headers, signal: fetching.signal });
    if (job.stopped) return closeJob(), false;
    browserDownload(file, 'trail-photos.zip');
  } catch (e) {
    if (job.stopped) return closeJob(), false;
    throw e;
  } finally {
    fetching = null;
  }
  job.done = ps.length;
  end(`One zip file with ${photosWord(ps.length)} sent to your downloads.`);
  return true;
}
export const zipPhotos = (ps: GalleryPhoto[]) => run('save', ps, false, () => zip(ps));

/** Whether there's a share sheet here that takes this many (always on the phone). */
export const canShare = (count: number) => onPhone() || browserShares(count);
/** Where there's none: the same clean copies into the browser's downloads. */
export const saveClean = (ps: GalleryPhoto[], single = false) => run('save', ps, single, () => downloads(ps, 'clean'));

/**
 * Share clean copies, all in one share sheet. If some couldn't be copied, the sheet doesn't open without them unsaid:
 * the owner is told, and picks Retry or sharing the others.
 */
export const sharePhotos = (ps: GalleryPhoto[], single = false) =>
  run('share', ps, single, async () => {
    const got: (string | File)[] = [];
    await sweepCopies();
    const batch = String(Date.now());
    const stop = (fetching = new AbortController());
    const t = await each(ps, 2, async (p, i) => {
      got[i] = onPhone() ? await orProblem(copyToShare(await from(p, 'clean'), batch)) : new File([(await getPhoto(p.id, 'clean', stop.signal)).blob], outName(p), { type: 'image/jpeg' });
      return 'saved';
    });
    fetching = null;
    if (job.stopped) return closeJob(), false;
    copies = got.filter((x) => x !== undefined);
    const left = [...t.bad, ...t.lost];
    if (left.length) {
      end(saidOf(t, 'share'), { left, partial: copies.length });
      return false;
    }
    void keepScreenOn('gallery', false); // nothing to wait for while the share sheet is up
    return openSheet();
  });

async function openSheet(): Promise<boolean> {
  const mine = copies;
  if (typeof copies[0] === 'string') {
    await shareCopies(copies as string[]);
    setTimeout(() => void sweepCopies(), SHARED_FOR_MS + 1000);
  } else if ((await browserShare(copies as File[])) === 'again') {
    if (copies !== mine) return false; // let go of meanwhile
    if (job.stopped) return closeJob(), false;
    Object.assign(job, { state: 'ready', words: `${copies.length === 1 ? 'The photo is' : `${photosWord(copies.length)} are`} ready to share.`, left: [], partial: 0 });
    return false;
  }
  if (copies === mine) closeJob();
  return true;
}
/** The fresh tap a browser asked for, or "Share the other 11". */
export const shareReady = () => openSheet().catch((e) => end(explainError(e), { partial: 0 }));

/** By every Save and Share button. */
export const shareNote = () => (isGuest() ? SAVE_LINE : SHARE_NOTE);
const SHARE_NOTE = 'Some states limit sharing trail-camera photos for hunting. Check your state’s regulations.';
