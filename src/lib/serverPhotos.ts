/**
 * The Season log screen: each day's animal visits from your own CheapHunter Forecast server, with their photos for
 * the keys allowed them. Mirrors the day panel of the server's web page (GET /web/api/season).
 *
 * Who sees photos is the server's decision, and the server enforces it:
 * - the admin access key sees every photo;
 * - a share key sees photos only when the owner turned on the opt-in "photos" scope for it (after accepting the
 *   server's warning). Even then the server sends a photo id only for photos that key may open (its cameras, no
 *   person or vehicle spotted), re-encoded with no hidden details, and refuses any other id;
 * - any other key gets no photo ids, and the screen shows the visits as text only (no photo boxes that would fail).
 *
 * Photos are fetched with the key in the Authorization header, never in an address, into memory only (object URLs,
 * revoked when they're no longer shown). Nothing is saved on the phone: no photo, no season log. For a share key the
 * request also asks for no caching (the server sends no-store too). Fetched only when the screen is open, never in
 * the background: nothing is pushed to anyone.
 */
import { Capacitor } from '@capacitor/core';
import { forecastServer, selectionQuery, webRequest, type Selection, type ServerPairing } from './forecastServer';
import { getImage, getJson } from './platform/http';

/** The server's notice for share keys with photos (chforecast access.PHOTOS_NOTICE), word for word. */
export const PHOTOS_NOTICE =
  "Photos are shared with you for personal viewing only. Some states restrict using or sharing trail-camera photos for hunting: you're responsible for following your state's laws. Don't pass the photos or this key on.";

/** The admin, and share keys the server gave the "photos" scope. The server enforces it anyway (403). */
export const canSeePhotos = (p: ServerPairing | null | undefined = forecastServer.pairing) =>
  !!p && (p.role === 'admin' || (Array.isArray(p.scopes) && p.scopes.includes('photos') && p.scopes.includes('activity')));

/** The Season log needs the visit history: the admin, and share keys with the activity scope. */
export const canSeeSeason = (p: ServerPairing | null | undefined = forecastServer.pairing) =>
  !!p && (p.role === 'admin' || (Array.isArray(p.scopes) && p.scopes.includes('activity')));

/** One visit of one animal group (the server's season log row). */
export type SeasonVisit = {
  start: string;
  end: string;
  /** Most of that animal seen at once. */
  most: number;
  cameras: string[];
  /** The visit's best photo, when this key may open it; otherwise null. */
  photo: number | null;
  /** The model's confidence in its label, 0–1. */
  confidence: number;
  /** Checked by eye (true), or a model guess. */
  checked: boolean;
};

export type Season = {
  /** Animal groups, most important first (deer kinds, then the rest). "deer_all" adds the deer kinds up. */
  groups: string[];
  names: Record<string, string>;
  log: Record<string, SeasonVisit[]>;
  cameras: Record<string, string>;
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const isTs = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v);

/** The server's id sources other than these are checks by eye (web.checked). Newer servers send only "model"/"checked". */
const GUESS_SOURCES = ['model', 'zero-shot'];

/**
 * Only what the screen shows is kept: times, counts, camera ids and names, the photo id and how sure the label is.
 * Everything else (weather, feeder times, notes, people at the camera, locations) is dropped here.
 */
export function normalizeSeason(raw: any): Season {
  if (!raw || typeof raw !== 'object') throw new Error("The server sent something that isn't a season log.");
  const names: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw.names && typeof raw.names === 'object' ? raw.names : {})) if (typeof v === 'string') names[k] = v;
  const log: Record<string, SeasonVisit[]> = {};
  const rawLog = raw.log && typeof raw.log === 'object' ? raw.log : {};
  const groups = (Array.isArray(raw.groups) ? raw.groups : []).filter((g: unknown): g is string => typeof g === 'string' && Array.isArray(rawLog[g]));
  for (const g of groups) {
    log[g] = (rawLog[g] as unknown[])
      .filter((v): v is any[] => Array.isArray(v) && isTs(v[0]))
      .map((v) => ({
        start: v[0],
        end: isTs(v[1]) ? v[1] : v[0],
        most: num(v[2]) ?? 1,
        cameras: typeof v[3] === 'string' ? v[3].split(',').filter(Boolean) : [],
        photo: Number.isInteger(v[4]) && v[4] > 0 ? v[4] : null,
        confidence: num(v[5]) ?? 0,
        checked: typeof v[6] === 'string' ? !GUESS_SOURCES.includes(v[6]) : false,
      }));
  }
  const cameras: Record<string, string> = {};
  for (const c of Array.isArray(raw.cameras) ? raw.cameras : [])
    if (c && typeof c.camera === 'string') cameras[c.camera] = typeof c.name === 'string' && c.name ? c.name : c.camera;
  return { groups, names, log, cameras };
}

/** The season log for a selection, fetched only when asked. Not saved on the phone. */
export async function getSeason(sel?: Selection): Promise<Season> {
  const r = await webRequest('/season' + selectionQuery(sel));
  return normalizeSeason(await getJson(r.url, { headers: { ...r.headers, Accept: 'application/json' } }));
}

/** The newest visits with a photo this key may open, newest first (a linked spot's "Recent photos"). */
export function latestPhotos(s: Season, n = 6): (SeasonVisit & { group: string; name: string })[] {
  const seen = new Set<number>();
  return dayGroups(s)
    .flatMap((g) => s.log[g].filter((v) => v.photo !== null).map((v) => ({ ...v, group: g, name: s.names[g] ?? g })))
    .sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : 0))
    .filter((v) => !seen.has(v.photo!) && !!seen.add(v.photo!))
    .slice(0, n);
}

/** Cards shown at first on a day, and added by each "Show more". */
export const DAY_PAGE = 24;

/** The groups shown as the day's pills: every animal except the "All deer" sum (its kinds are there already). */
export const dayGroups = (s: Season) => s.groups.filter((g) => g !== 'deer_all');

/** Days (YYYY-MM-DD) with at least one visit, newest first, with how many visits each. */
export function visitDays(s: Season): { day: string; visits: number }[] {
  const by = new Map<string, number>();
  for (const g of dayGroups(s)) for (const v of s.log[g]) by.set(v.start.slice(0, 10), (by.get(v.start.slice(0, 10)) ?? 0) + 1);
  return [...by].map(([day, visits]) => ({ day, visits })).sort((a, b) => (a.day < b.day ? 1 : -1));
}

/** The animals spotted that day, most visits first (the pills after All). */
export function spottedOn(s: Season, day: string): { group: string; name: string; visits: number }[] {
  return dayGroups(s)
    .map((g) => ({ group: g, name: s.names[g] ?? g, visits: s.log[g].filter((v) => v.start.startsWith(day)).length }))
    .filter((x) => x.visits > 0)
    .sort((a, b) => b.visits - a.visits);
}

export type DayCard = SeasonVisit & { group: string; name: string; key: string };

/** The day's visits, oldest first: every animal's for All (each card named), or one animal's. */
export function dayCards(s: Season, day: string, group: 'all' | string): DayCard[] {
  const gs = group === 'all' ? dayGroups(s) : dayGroups(s).filter((g) => g === group);
  return gs
    .flatMap((g) => s.log[g].filter((v) => v.start.startsWith(day)).map((v, i) => ({ ...v, group: g, name: s.names[g] ?? g, key: `${g}:${v.start}:${i}` })))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
}

/** "Sat, Dec 19" for a YYYY-MM-DD day (local, as the server's log is). */
export function fmtDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return Number.isNaN(t.getTime()) ? day : t.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "7:10 am" for a server time (local, no zone). */
export function fmtClock(ts: string): string {
  const h = Number(ts.slice(11, 13)),
    m = ts.slice(14, 16);
  return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

/** The card's time: "7:10 AM" or "7:10 AM–7:42 AM" (the same AM/PM as the rest of the app), plus "×3" when several were seen at once. */
export function cardTime(v: SeasonVisit): string {
  const long = Date.parse(v.end) - Date.parse(v.start) >= 60e3;
  return `${fmtClock(v.start)}${long ? `–${fmtClock(v.end)}` : ''}${v.most > 1 ? ` · ×${v.most}` : ''}`;
}

/** The badge on a card: "Confirmed" (checked by eye) or "AI guess 87%". */
export const badge = (v: SeasonVisit) => (v.checked ? 'Confirmed' : `AI guess ${Math.round(100 * v.confidence)}%`);

/**
 * The heading over the day's photos, worded as the server's web page does (plain.js dayCaption):
 * "Photos from Sat, Dec 19 · 5 visits, all animals", "Photos from Sat, Dec 19 · Buck · 2 visits", or "Visits on …"
 * for a key without photos, which also gets the note "Photos aren’t shared with this key." In the web app (needApp),
 * a key that may see photos gets WEB_PHOTOS_NOTE instead: photos are shown in the Android app only.
 */
export function dayCaption(o: { day: string; all: boolean; name: string; n: number; photos: boolean; needApp?: boolean }): { head: string; note: string } {
  const visits = `${o.n} visit${o.n === 1 ? '' : 's'}`;
  const count = o.all ? `${visits}, all animals` : `${o.name} · ${visits}`;
  const note = o.photos ? '' : o.needApp ? WEB_PHOTOS_NOTE : 'Photos aren’t shared with this key.';
  if (!o.n) return { head: `No ${o.all ? 'animal' : o.name.toLowerCase()} ${o.photos ? 'photos' : 'visits'} on ${fmtDay(o.day)}`, note };
  return { head: `${o.photos ? 'Photos from ' : 'Visits on '}${fmtDay(o.day)} · ${count}`, note };
}

/** The server's header on its "Photo not available" picture (photocache.HEADER). */
export const UNAVAILABLE_HEADER = 'x-chf-photo';

export class PhotoUnavailable extends Error {}

/**
 * The note in the web app (iPhone, or any browser) where photos would be: photos are shown in the Android app only.
 * On an iPhone, the server's own web page in Safari shows them.
 */
export const WEB_PHOTOS_NOTE =
  'Photos show in the Android app, not in the web app. On an iPhone, open your server’s web page in Safari to see them.';

/**
 * True in the web build (on another site than the server): photos are shown in the Android app only. This is a
 * deliberate choice: the server's photo routes stay closed to other websites, so the web app never asks for photos.
 */
export const photosNeedApp = () => !Capacitor.isNativePlatform() && typeof location !== 'undefined' && !sameOrigin();
function sameOrigin(): boolean {
  const p = forecastServer.pairing;
  try {
    return !!p && new URL(p.url).origin === location.origin;
  } catch {
    return false;
  }
}

/**
 * A photo (or its thumbnail) as an object URL, fetched with the key in the Authorization header. In memory only:
 * the caller revokes it (PhotoUrls). A share key's request asks for no caching. The server's own "not available"
 * picture (the source is offline) is turned into PhotoUnavailable so the screen can say so.
 */
export async function fetchPhoto(id: number, kind: 'thumb' | 'full', signal?: AbortSignal): Promise<string> {
  if (!Number.isInteger(id) || id <= 0) throw new PhotoUnavailable('No such photo.');
  const r = await webRequest(`/photos/${id}${kind === 'thumb' ? '/thumb' : ''}`);
  const img = await getImage(r.url, { headers: r.headers, signal, noStore: r.role !== 'admin', timeoutMs: kind === 'thumb' ? 30000 : 60000 });
  if (img.headers[UNAVAILABLE_HEADER] === 'unavailable') throw new PhotoUnavailable('Photo not available');
  return URL.createObjectURL(img.blob);
}

/**
 * The object URLs a screen made, so they're all revoked when it's done with them (a day changes, the viewer closes,
 * the screen is left). Also runs a few fetches at a time, so a big day doesn't ask the server for every photo at once.
 */
export class PhotoUrls {
  private urls = new Set<string>();
  private queue: (() => void)[] = [];
  private busy = 0;
  private ctrl = new AbortController();
  constructor(private atOnce = 4) {}

  /** Fetch a photo through the queue; resolves to an object URL owned by this set. */
  async get(id: number, kind: 'thumb' | 'full'): Promise<string> {
    const signal = this.ctrl.signal;
    if (this.busy >= this.atOnce) await new Promise<void>((go) => this.queue.push(go));
    this.busy++;
    try {
      if (signal.aborted) throw new Error('Canceled');
      const u = await fetchPhoto(id, kind, signal);
      if (signal.aborted) {
        URL.revokeObjectURL(u);
        throw new Error('Canceled');
      }
      this.urls.add(u);
      return u;
    } finally {
      this.busy--;
      this.queue.shift()?.();
    }
  }

  /** Revoke one URL (e.g. the viewer's full photo when it moves on). */
  drop(u: string | null | undefined) {
    if (u && this.urls.delete(u)) URL.revokeObjectURL(u);
  }

  get size() {
    return this.urls.size;
  }

  /** Revoke every URL and cancel what's still waiting or loading. */
  clear() {
    this.ctrl.abort();
    this.ctrl = new AbortController();
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls.clear();
    const waiting = this.queue.splice(0);
    waiting.forEach((go) => go());
  }
}
