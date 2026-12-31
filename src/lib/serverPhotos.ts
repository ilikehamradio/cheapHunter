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
  /** How many photos the visit has that this key may open; not there: the server doesn't say (older), or no photos for this key. */
  photos?: number;
  /** Just fixed on this screen (applyFixLocally): the key its card had, and keeps. */
  cardKey?: string;
};

/** A day's own facts, each null when not known. */
export type DayFacts = {
  high: number | null;
  low: number | null;
  /** Strongest wind, mph. */
  wind: number | null;
  /** Inches. */
  rain: number | null;
  /** Percent. */
  cloud: number | null;
  /** "07:15", the server's wall clock */
  sunrise: string | null;
  sunset: string | null;
  moon: string | null;
};

export type Season = {
  /** Animal groups, most important first (deer kinds, then the rest). "deer_all" adds the deer kinds up. */
  groups: string[];
  names: Record<string, string>;
  log: Record<string, SeasonVisit[]>;
  cameras: Record<string, string>;
  /** Each camera's property (for the Cameras picker), as the server lets this key see them. No locations. */
  cameraProperty: Record<string, number>;
  /** The properties those cameras are at: id and the owner's own label, nothing else. */
  properties: { property_id: number; name: string }[];
  /** The first and last day (YYYY-MM-DD) with a photo for this selection; null when there are none yet. */
  first: string | null;
  last: string | null;
  /** The first day of this season (July 1, or your opening day if it's in spring); null from an older server. */
  seasonStart?: string | null;
  /**
   * Per day, the hours the server counts as "camera likely on" (inside stretches with a photo at least every 3 days).
   * 0 marks a day with no photos for 3 days or more around it.
   */
  covered: Record<string, number>;
  /** Per day: that day's weather, sun and moon at the first property picked, as far as the server knows them. */
  facts: Record<string, DayFacts>;
  /** When someone was at a camera (the owner's own log only; a share key never gets these). Local times. */
  people: string[];
  /** The feeder's drops on the owner's record, or null: clock hours (0–23), from this day on ('' = always). */
  drops: { hours: number[]; since: string } | null;
  /** Photos up to this many minutes apart are one visit (newer servers say). */
  gapMinutes?: number;
  /** The server's time zone, for "today" on its wall clock (the log's days are its days). */
  tz: string | null;
};

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const isTs = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v);

/** The server's id sources other than these are checks by eye (web.checked). Newer servers send only "model"/"checked". */
const GUESS_SOURCES = ['model', 'zero-shot'];

/**
 * Only what the screen shows is kept: times, counts, camera ids and names, the photo id and how sure the label is.
 * Everything else (notes, clocks, locations) is dropped here.
 */
export function normalizeSeason(raw: any): Season {
  if (!raw || typeof raw !== 'object') throw new Error("The server sent something that isn't a season log.");
  // keyed by a species label, which can be any text ("constructor", "__proto__"): objects with nothing inherited
  const names: Record<string, string> = Object.create(null);
  for (const [k, v] of Object.entries(raw.names && typeof raw.names === 'object' ? raw.names : {})) if (typeof v === 'string') names[k] = v;
  const log: Record<string, SeasonVisit[]> = Object.create(null);
  const rawLog = raw.log && typeof raw.log === 'object' ? raw.log : {};
  const groups = (Array.isArray(raw.groups) ? raw.groups : []).filter((g: unknown): g is string => typeof g === 'string' && Object.prototype.hasOwnProperty.call(rawLog, g) && Array.isArray(rawLog[g]));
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
        ...(Number.isInteger(v[8]) && v[8] > 0 ? { photos: v[8] as number } : {}),
      }));
  }
  const cameras: Record<string, string> = Object.create(null);
  const cameraProperty: Record<string, number> = Object.create(null);
  for (const c of Array.isArray(raw.cameras) ? raw.cameras : [])
    if (c && typeof c.camera === 'string') {
      cameras[c.camera] = typeof c.name === 'string' && c.name ? c.name : c.camera;
      if (Number.isInteger(c.property_id)) cameraProperty[c.camera] = c.property_id;
    }
  const properties = (Array.isArray(raw.properties) ? raw.properties : [])
    .filter((p: any) => p && Number.isInteger(p.property_id))
    .map((p: any) => ({ property_id: p.property_id as number, name: typeof p.name === 'string' && p.name ? p.name : `Property ${p.property_id}` }));
  const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v);
  const covered: Record<string, number> = {};
  const facts: Record<string, DayFacts> = {};
  const within = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : null);
  const hhmm = (v: unknown) => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
  for (const [d, v] of Object.entries(raw.days && typeof raw.days === 'object' ? raw.days : {}))
    if (isDay(d) && Array.isArray(v)) {
      covered[d] = num(v[0]) ?? 0;
      facts[d] = {
        high: within(v[1], -100, 150), low: within(v[2], -100, 150), wind: within(v[3], 0, 250), rain: within(v[4], 0, 100), cloud: within(v[5], 0, 100),
        sunrise: hhmm(v[6]), sunset: hhmm(v[7]), moon: typeof v[8] === 'string' && /^[A-Za-z ]{3,30}$/.test(v[8]) ? v[8].toLowerCase() : null,
      };
    }
  const people = [...new Set((Array.isArray(raw.people) ? raw.people : []).filter(isTs) as string[])].sort();
  const f = raw.feeder && typeof raw.feeder === 'object' && raw.feeder.enabled === true ? raw.feeder : null;
  const dropHours = [...new Set((Array.isArray(f?.times) ? f.times : []).map(hhmm).filter(Boolean).map((t: any) => Number(t.slice(0, 2))) as number[])].sort((a, b) => a - b);
  const drops = dropHours.length ? { hours: dropHours, since: isDay(f.since) ? f.since : '' } : null;
  const first = isDay(raw.first) ? raw.first : null;
  return { groups, names, log, cameras, cameraProperty, properties, first, last: isDay(raw.last) ? raw.last : first, seasonStart: isDay(raw.season_start) ? raw.season_start : null, covered, facts, people, drops, tz: typeof raw.tz === 'string' && raw.tz ? raw.tz : null, ...((num(raw.visit_gap_minutes) ?? 0) > 0 ? { gapMinutes: raw.visit_gap_minutes as number } : {}) };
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

/** Days (YYYY-MM-DD) with at least one visit, newest first, with how many visits each (counted as the calendar does). */
export function visitDays(s: Season): { day: string; visits: number }[] {
  return Object.entries(dayCounts(s).visits)
    .map(([day, visits]) => ({ day, visits }))
    .sort((a, b) => (a.day < b.day ? 1 : -1));
}

/**
 * Each group's visits by day (YYYY-MM-DD), built once per log: a whole season's range or calendar then looks a day up
 * instead of reading every visit again for each day. A fix makes a new log (applyFixLocally), so a new index; a list
 * changed in place (another list, or another length) is indexed again too.
 */
type DayIndex = { lists: [string, SeasonVisit[], number][]; days: Map<string, Record<string, SeasonVisit[]>> };
const byDayCache = new WeakMap<object, DayIndex>();
function byDay(s: Season): Map<string, Record<string, SeasonVisit[]>> {
  const had = byDayCache.get(s.log);
  if (had && had.lists.length === Object.keys(s.log).length && had.lists.every(([g, vs, n]) => s.log[g] === vs && vs.length === n)) return had.days;
  const m = new Map<string, Record<string, SeasonVisit[]>>();
  for (const [g, vs] of Object.entries(s.log))
    for (const v of vs) {
      const d = v.start.slice(0, 10);
      let r = m.get(d);
      if (!r) m.set(d, (r = Object.create(null) as Record<string, SeasonVisit[]>));
      (r[g] ??= []).push(v);
    }
  byDayCache.set(s.log, { lists: Object.entries(s.log).map(([g, vs]) => [g, vs, vs.length]), days: m });
  return m;
}
/** A group's visits starting that day, oldest first (as the log has them). */
const onDay = (s: Season, g: string, day: string): SeasonVisit[] => byDay(s).get(day)?.[g] ?? [];

/** The animals spotted that day, most visits first (the pills after All). Each kind of deer counts its own visits. */
export function spottedOn(s: Season, day: string): { group: string; name: string; visits: number }[] {
  return dayGroups(s)
    .map((g) => ({ group: g, name: s.names[g] ?? g, visits: onDay(s, g, day).length }))
    .filter((x) => x.visits > 0)
    .sort((a, b) => b.visits - a.visits);
}

/** The kinds of deer the server tells apart (plain.js DEER_KINDS). */
export const DEER_KINDS = ['buck', 'doe', 'fawn', 'deer'];

/**
 * A card on the day. kinds: the kinds of deer in it (["buck", "doe"] for a buck and a doe that came together), null
 * for any other animal. noun: the word for its badge and "at once" ("deer" for a card of several kinds).
 */
export type DayCard = SeasonVisit & { group: string; name: string; key: string; kinds: string[] | null; noun?: string };

/**
 * One day's visits as the calendar counts them, oldest first (the web page's plain.js dayUnits, the same rules). Each
 * "All deer" visit is one card; the kinds of deer in it are the kinds' own visits that start inside it at one of its
 * cameras. With one kind, the card is that kind's own visit ("Buck"); with two or more it is the "All deer" visit, its
 * best photo, named "Buck + Doe". Other animals: their own visits. Without an "All deer" list, each kind on its own.
 */
export function dayUnits(s: Season, day: string): DayCard[] {
  const on = (g: string) => onDay(s, g, day);
  const kinds = DEER_KINDS.filter((g) => s.log[g]);
  const deer = s.log.deer_all ? on('deer_all') : null;
  const name = (g: string) => s.names[g] ?? g;
  const out: DayCard[] = [];
  const add = (v: SeasonVisit, group: string, ks: string[] | null, nm = name(group), noun?: string) =>
    out.push({ ...v, group, name: nm, kinds: ks, key: '', ...(noun ? { noun } : {}) });
  for (const v of deer ?? []) {
    const cams = new Set(v.cameras);
    const inside = (k: SeasonVisit) => k.start >= v.start && k.start <= v.end && k.cameras.some((c) => cams.has(c));
    // a kind's visit starts inside it: on its day, or a later one when it runs past midnight
    const near = (g: string) => (v.end.slice(0, 10) === day ? on(g) : s.log[g]);
    const ks = kinds.filter((g) => near(g).some(inside));
    if (ks.length === 1) add(near(ks[0]).find(inside)!, ks[0], ks);
    else add(v, 'deer_all', ks, ks.length ? ks.map(name).join(' + ') : 'Deer', 'deer');
  }
  for (const g of s.groups.filter((g) => g !== 'deer_all' && !(deer && DEER_KINDS.includes(g))))
    for (const v of on(g)) add(v, g, DEER_KINDS.includes(g) ? [g] : null);
  return stableKeys(out.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)));
}

/**
 * Each card's key: its visit (start and cameras), not its animal or place in the list, so a card fixed to another animal
 * (or one whose neighbor went) stays the same card on screen: no redraw, its photo kept. Two visits at the same
 * minute at the same cameras (a deer and a turkey) are told apart by their animal.
 */
function stableKeys(cards: DayCard[]): DayCard[] {
  const seen = new Set<string>();
  // a card just fixed keeps its key, whatever order the animals of that minute are in now
  for (const c of cards)
    if (c.cardKey && !seen.has(c.cardKey)) seen.add((c.key = c.cardKey));
  for (const c of cards) {
    if (c.key) continue;
    let k = `${c.start}|${c.cameras.join(',')}`;
    if (seen.has(k)) k += `|${c.group}`;
    const b = k;
    for (let n = 2; seen.has(k); n++) k = `${b}|${n}`;
    seen.add(k);
    c.key = k;
  }
  return cards;
}


/** The day's cards, oldest first: All (dayUnits, as the calendar counts), or one animal's own visits. */
export function dayCards(s: Season, day: string, group: 'all' | string): DayCard[] {
  if (group === 'all') return dayUnits(s, day);
  // Keep the same cards and photo links as All, including one shared visit for a buck and doe.
  if (group === 'deer_all') return dayUnits(s, day).filter(c => c.kinds !== null);
  const cards: DayCard[] = onDay(s, group, day)
    .map((v) => ({ ...v, group, name: s.names[group] ?? group, kinds: DEER_KINDS.includes(group) ? [group] : null, key: '' }))
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  return stableKeys(cards);
}

/**
 * The heading's numbers under All, as the web page has them: the deer visits (each "All deer" visit once) and the other
 * animals' visits, adding up to All. deer is null on a server that tells no deer apart (the heading then says
 * "5 visits, all animals").
 */
export function dayTotals(s: Season, day: string): { all: number; deer: number | null; others: number } {
  const u = dayUnits(s, day),
    deer = u.filter((c) => c.kinds).length;
  const hasDeer = s.groups.some((g) => g === 'deer_all' || DEER_KINDS.includes(g));
  return { all: u.length, deer: hasDeer ? deer : null, others: u.length - deer };
}

// ------------------------------------------------------------------ the "Last 14 days" view (it took over Recent activity)
/** How many days the Season log's "Last 14 days" view shows, today included. */
export const RECENT_DAYS = 14;

/** The last n days up to today (YYYY-MM-DD, the server's wall-clock days), newest first: today, yesterday, … */
export function lastDays(today: string, n = RECENT_DAYS): string[] {
  const [y, m, d] = today.split('-').map(Number);
  const out: string[] = [];
  for (let i = 0; i < n; i++) {
    const t = new Date(Date.UTC(y, m - 1, d - i));
    out.push(`${t.getUTCFullYear()}-${String(t.getUTCMonth() + 1).padStart(2, '0')}-${String(t.getUTCDate()).padStart(2, '0')}`);
  }
  return out;
}

/**
 * The animals spotted over those days, most visits first, counted in visits as the calendar and each day's pills count
 * them (each kind of deer its own visits), not in sightings.
 */
export function spottedIn(s: Season, days: string[]): { group: string; name: string; visits: number }[] {
  const by = new Map<string, number>();
  for (const d of days) for (const x of spottedOn(s, d)) by.set(x.group, (by.get(x.group) ?? 0) + x.visits);
  return dayGroups(s)
    .filter((g) => by.has(g))
    .map((g) => ({ group: g, name: s.names[g] ?? g, visits: by.get(g)! }))
    .sort((a, b) => b.visits - a.visits);
}

/** dayTotals over those days: All adds up the calendar's counts for them. */
export function recentTotals(s: Season, days: string[]): { all: number; deer: number | null; others: number } {
  let all = 0,
    deer = 0,
    others = 0,
    has: number | null = null;
  for (const d of days) {
    const t = dayTotals(s, d);
    all += t.all;
    others += t.others;
    if (t.deer !== null) (deer += t.deer), (has = 0);
  }
  return { all, deer: has === null ? null : deer, others };
}

/** A list of the animals spotted, with the picked one always in it: 0 visits when it didn't come in those days. */
export function withPicked(list: { group: string; name: string; visits: number }[], picked: 'all' | string, name: string): { group: string; name: string; visits: number }[] {
  return picked === 'all' || list.some((x) => x.group === picked) ? list : [...list, { group: picked, name, visits: 0 }];
}

/**
 * Which chips fit in so many rows of width px (their places, in order), leaving room for a "More" chip when some don't.
 * The picked one is always among them. Without a layout (every width 0) all of them fit.
 */
export function chipsThatFit(widths: number[], width: number, gap: number, rows: number, more: number, picked: number): number[] {
  const rowsOf = (ws: number[]) => {
    let r = 1,
      x = 0;
    for (const w of ws) x && x + gap + w > width + 0.5 ? (r++, (x = w)) : (x += (x ? gap : 0) + w);
    return r;
  };
  const all = widths.map((_, i) => i);
  if (rowsOf(widths) <= rows) return all;
  for (let n = widths.length - 1; n > 0; n--) {
    const idx = picked >= n ? [...all.slice(0, n), picked] : all.slice(0, n);
    if (rowsOf([...idx.map((i) => widths[i]), more]) <= rows) return idx;
  }
  return picked > 0 ? [0, picked] : [0];
}

/** The cards of those days (All, or one animal), newest first, as the day panel has them (dayCards). */
export function recentCards(s: Season, days: string[], group: 'all' | string): DayCard[] {
  return days.flatMap((d) => (byDay(s).has(d) ? dayCards(s, d, group).reverse() : []));
}

// ------------------------------------------------------------------ the Season log's ranges (the web page's the same)
/**
 * The ranges next to the calendar. The Season log always opens on "14" (Last 14 days); every other one is a tap
 * away, and a link can name one (?range=30, ?range=season, ?range=custom&from=…&to=…).
 */
export type SeasonRange = '7' | '14' | '30' | 'season' | 'custom';
export const RANGES: { id: SeasonRange; label: string }[] = [
  { id: '7', label: 'Last 7 days' },
  { id: '14', label: 'Last 14 days' },
  { id: '30', label: 'Last 30 days' },
  { id: 'season', label: 'Whole season' },
  { id: 'custom', label: 'Custom' },
];
const isDayStr = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v));

/** The days from `from` to `to` (both included), newest first. */
export function daysBetween(from: string, to: string): string[] {
  const a = Date.parse(from),
    b = Date.parse(to);
  if (Number.isNaN(a) || Number.isNaN(b) || b < a) return [];
  return lastDays(to, Math.round((b - a) / 86400000) + 1);
}

/**
 * A range's first and last day. The whole season runs from its first day (season: the server's; or the log's first day,
 * if later or the server is older) to today (or its last day, if later); a custom range is kept inside the log, its days in order (swapped if the start is after the end).
 */
export function rangeSpan(r: SeasonRange, today: string, first: string | null, last: string | null, custom?: { from?: string; to?: string }, season?: string | null): { from: string; to: string } {
  const end = last && last > today ? last : today;
  const start = first && first < end ? first : end;
  if (r === 'season') return { from: season && season > start && season <= end ? season : start, to: end };
  if (r === 'custom') {
    let f = isDayStr(custom?.from) ? custom!.from! : lastDays(today, RECENT_DAYS)[RECENT_DAYS - 1];
    let t = isDayStr(custom?.to) ? custom!.to! : today;
    if (f > t) [f, t] = [t, f];
    return { from: f < start ? start : f > end ? end : f, to: t > end ? end : t < start ? start : t };
  }
  const n = Number(r);
  return { from: lastDays(today, n)[n - 1], to: today };
}

/** "Nov 3 – Nov 16"; the years too when the span isn't all in this year ("Dec 20, 2025 – Jan 2, 2026"). One day: "Nov 16". */
export function fmtSpan(from: string, to: string, today: string): string {
  const yrs = from.slice(0, 4) !== to.slice(0, 4) || to.slice(0, 4) !== today.slice(0, 4);
  const one = (d: string) => {
    const [y, m, dd] = d.split('-').map(Number);
    return new Date(y, m - 1, dd).toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(yrs ? { year: 'numeric' } : {}) });
  };
  return from === to ? one(to) : `${one(from)} – ${one(to)}`;
}

/** The words for a range in sentences: "the last 7 days", "the whole season", "these days". */
export const rangeWords = (r: SeasonRange) => (r === 'season' ? 'the whole season' : r === 'custom' ? 'these days' : `the last ${r} days`);

/**
 * What a Season log link asks for: the calendar (?view=calendar), or a range (?range=…; the old ?view=recent of the
 * Recent activity screen is Last 14 days). Anything else, or nothing: Last 14 days, as the screen always opens.
 */
export function parseSeasonView(q: Record<string, unknown>): { view: 'calendar' | 'range'; range: SeasonRange; from?: string; to?: string } {
  if (q.view === 'calendar') return { view: 'calendar', range: '14' };
  const r = RANGES.find((x) => x.id === q.range)?.id ?? '14';
  if (r !== 'custom') return { view: 'range', range: r };
  return { view: 'range', range: r, ...(isDayStr(q.from) ? { from: q.from } : {}), ...(isDayStr(q.to) ? { to: q.to } : {}) };
}

/** The link's query for a view (the camera and property the screen shows are kept by the caller). */
export function seasonViewQuery(view: 'calendar' | 'range', range: SeasonRange, span?: { from: string; to: string }): Record<string, string> {
  if (view === 'calendar') return { view: 'calendar' };
  return range === 'custom' && span ? { range, from: span.from, to: span.to } : { range };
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

/** An animal's name as a plain lowercase word, as the web page has it (app.js nounOf): "Buck", "Any deer" → "deer". */
export const nounOf = (name: string) => name.replace(/\s*\(.*\)$/, '').replace(/^Any /, '').toLowerCase();
/** The plural, as the web page has it (app.js nouns): deer stay deer, "raccoon" → "raccoons", "turkey" → "turkeys". */
/** An animal's name inside a sentence ("7 doe visits", "No doe on this day"). Deer whose sex isn't known never read as all deer. */
export const animalWord = (name: string) => (/^deer \(sex unknown\)$/i.test(name.trim()) ? 'unknown-sex deer' : nounOf(name));
export const nouns = (w: string) =>
  /(deer|elk|moose|sheep)$/.test(w) ? w : /(s|x|z|ch|sh)$/.test(w) ? `${w}es` : /[^aeiou]y$/.test(w) ? `${w.slice(0, -1)}ies` : `${w}s`;
/** " · 7 raccoons at once" when several were seen together (app.js atOnce); nothing for one. */
export const atOnce = (n: number, name: string) => (n > 1 ? ` · ${n} ${nouns(nounOf(name))} at once` : '');

/**
 * The card's time: "7:10 AM" or "7:10 AM–7:42 AM" (the same AM/PM as the rest of the app), plus " · 3 does at once"
 * when several were seen together (the web page's wording; it needs the card's animal name).
 */
export function cardTime(v: SeasonVisit & { name?: string; noun?: string }): string {
  const long = Date.parse(v.end) - Date.parse(v.start) >= 60e3;
  return `${fmtClock(v.start)}${long ? `–${fmtClock(v.end)}` : ''}${v.noun ? (v.most > 1 ? ` · ${v.most} ${nouns(v.noun)} at once` : '') : v.name ? atOnce(v.most, v.name) : v.most > 1 ? ` · ${v.most} at once` : ''}`;
}

/**
 * The badge on a card, word for word as the web page's (app.js sureText): "Checked by you" (a label the owner
 * confirmed), else "Very likely buck" (90%+), "Probably buck" (60%+) or "Maybe buck". The percent is never the
 * badge's text: it's in sureNote, for the screen-reader label and the hover title.
 */
export const badge = (v: SeasonVisit & { name: string; noun?: string }) =>
  v.checked ? 'Checked by you' : `${v.confidence >= 0.9 ? 'Very likely' : v.confidence >= 0.6 ? 'Probably' : 'Maybe'} ${v.noun ?? nounOf(v.name)}`;
/** "The computer’s guess: 87% sure" (the web badge's title); empty for a checked one. */
export const sureNote = (v: SeasonVisit) => (v.checked ? '' : `The computer’s guess: ${Math.round(100 * v.confidence)}% sure`);

/**
 * The day panel's words, as the server's web page has them (plain.js dayCaption), with "Tap" for a phone:
 * title "Photos from Sat, Dec 19 (today)", head "3 deer visits · 1 other animal visit" (All, counted as the calendar counts) or "Buck · 2 visits", and a note saying why
 * this day was picked to start (auto: "today", or "latest" in month), or that photos aren't shared with this key
 * ("Visits on …" then). A day with nothing says "No animal photos found for …": the data only knows which photos came
 * in, so it never says a camera was off. In the web app (needApp), a key that may see photos gets WEB_PHOTOS_NOTE:
 * photos are shown in the Android app only.
 */
export function dayCaption(o: {
  day: string;
  all: boolean;
  name: string;
  n: number;
  photos: boolean;
  needApp?: boolean;
  auto?: 'today' | 'latest' | '';
  month?: string;
  today?: boolean;
  others?: number;
  /** Under All: the deer visits (each "All deer" visit once, dayTotals); others then counts the rest. */
  deer?: number | null;
}): { title: string; head: string; note: string } {
  const what = o.photos ? 'photos' : 'visits';
  const visits = (n: number) => `${n} visit${n === 1 ? '' : 's'}`;
  const join = (...a: string[]) => a.filter(Boolean).join(' ');
  const day = fmtDay(o.day);
  const title = `${o.photos ? 'Photos from ' : 'Visits on '}${day}${o.today ? ' (today)' : ''}`;
  const noPhotos = o.photos ? '' : o.needApp ? WEB_PHOTOS_NOTE : 'Photos aren’t shared with this key.';
  const NOTHING = 'The cameras may have been running but caught no animals, or that day’s photos haven’t been added yet.';
  const pick = `Tap any day on the calendar to see its ${what}.`;
  const why =
    o.auto === 'today' ? `Today is picked to start. ${pick}` : o.auto === 'latest' ? `Picked to start: the latest day ${o.month ? `in ${o.month} ` : ''}with ${o.all ? '' : `${animalWord(o.name)} `}${what}. ${pick}` : '';
  // under All, the deer visits first, then the rest, adding up to All: "3 deer visits · 1 other animal visit"
  const allHead = () =>
    o.deer == null
      ? `${visits(o.n)}, all animals`
      : `${o.deer ? `${o.deer} deer visit${o.deer === 1 ? '' : 's'}` : 'No deer visits'}${o.others ? ` · ${o.others} other animal visit${o.others === 1 ? '' : 's'}` : ''}`;
  if (o.n) return { title, head: o.all ? allHead() : `${o.name} · ${visits(o.n)}`, note: join(why, noPhotos) };
  if (!o.all)
    return {
      title,
      head: `No ${animalWord(o.name)} on this day`,
      note: join(o.others ? 'Other animals were spotted that day.' : NOTHING, noPhotos),
    };
  return {
    title,
    head: `No ${o.photos ? 'animal photos' : 'visits'} found for ${day}`,
    note: join(NOTHING, noPhotos),
  };
}

// ------------------------------------------------------------------ the month calendar (plain.js CAL, the same rules)
// A month is an index, year * 12 + month (0 = January), so the year boundary is plain arithmetic; days are
// "YYYY-MM-DD" strings (the server's wall-clock days).
export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const monthOf = (d: string) => Number(d.slice(0, 4)) * 12 + (Number(d.slice(5, 7)) - 1);
export const monthName = (m: number) => `${MONTHS[m % 12]} ${Math.floor(m / 12)}`;
export const dayIso = (m: number, dd: number) => `${Math.floor(m / 12)}-${String((m % 12) + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;

/** The months the pickers offer: from the first photo's month to this month (or a later photo's: a clock set ahead). */
export function calRange(first: string, last: string | null, today: string): { min: number; max: number } {
  const min = monthOf(first),
    max = Math.max(monthOf(today), monthOf(last || first));
  return { min: Math.min(min, max), max };
}

/** One month as Monday-first weeks: 7 days each, null outside the month. */
export function monthWeeks(m: number): (string | null)[][] {
  const y = Math.floor(m / 12),
    mo = m % 12,
    n = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(y, mo, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let dd = 1; dd <= n; dd++) cells.push(dayIso(m, dd));
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/**
 * The day the panel opens on in month m: today, if it's in m and has visits; else the latest day in m with visits;
 * else the latest day in m (up to today) the cameras covered; else none.
 */
export function startDay(m: number, today: string, visitDays: Set<string>, covered: Set<string>): { day: string | null; auto: 'today' | 'latest' | '' } {
  const inM = (d: string) => monthOf(d) === m && d <= today;
  if (inM(today) && visitDays.has(today)) return { day: today, auto: 'today' };
  const ps = [...visitDays].filter(inM).sort();
  if (ps.length) return { day: ps[ps.length - 1], auto: 'latest' };
  const cs = [...covered].filter(inM).sort();
  return cs.length ? { day: cs[cs.length - 1], auto: '' } : { day: null, auto: '' };
}

/** Today on the server's wall clock (YYYY-MM-DD), or the phone's when the zone is unknown. */
export function serverToday(tz: string | null | undefined, now = new Date()): string {
  const local = () => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (!tz) return local();
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now).map((x) => [x.type, x.value]));
    return `${p.year}-${p.month}-${p.day}`;
  } catch {
    return local();
  }
}

/** Every animal's visits per day, counted as the day's All (dayUnits: a buck and a doe that came together once), and how many have a photo this key may open. */
export function dayCounts(s: Season, group: 'all' | string = 'all'): { visits: Record<string, number>; photos: Record<string, number> } {
  const visits: Record<string, number> = {},
    photos: Record<string, number> = {};
  for (const d of byDay(s).keys()) {
    const u = dayCards(s, d, group);
    if (!u.length) continue;
    visits[d] = u.length;
    const p = u.filter((c) => c.photo != null).length;
    if (p) photos[d] = p;
  }
  return { visits, photos };
}

/** The server's header on its "Photo not available" picture (photocache.HEADER). */
export const UNAVAILABLE_HEADER = 'x-chf-photo';

export class PhotoUnavailable extends Error {}

/** crop: just the spot a box shows (id: the box's), for the owner only. */
export type PhotoKind = 'thumb' | 'full' | 'crop';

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
export async function fetchPhoto(id: number, kind: PhotoKind, signal?: AbortSignal): Promise<string> {
  if (!Number.isInteger(id) || id <= 0) throw new PhotoUnavailable('No such photo.');
  const r = await webRequest(kind === 'crop' ? `/teach/crop/${id}?view=small` : `/photos/${id}${kind === 'thumb' ? '/thumb' : ''}`);
  const img = await getImage(r.url, { headers: r.headers, signal, noStore: r.role !== 'admin', timeoutMs: kind === 'full' ? 60000 : 30000 });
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
  /** With keepThumbs: each thumbnail once per photo, kept (oldest first out past the limit) until clear(). */
  private thumbs = new Map<number, Promise<string>>();
  private kept = new Set<string>();
  /**
   * keepThumbs (the Season log): a thumbnail is fetched once and kept while the screen is open, so switching days,
   * animals or views, or loading again after a fix, shows it at once instead of fetching and flickering. Still in
   * memory only, revoked by clear() (the screen is left).
   */
  constructor(
    private atOnce = 4,
    private keepThumbs = 0,
  ) {}

  /** Fetch a photo through the queue; resolves to an object URL owned by this set. */
  async get(id: number, kind: PhotoKind): Promise<string> {
    if (kind === 'thumb' && this.keepThumbs > 0) {
      const had = this.thumbs.get(id);
      if (had) {
        this.thumbs.delete(id);
        this.thumbs.set(id, had);
        return had;
      }
      const p = this.fetchOne(id, kind);
      this.thumbs.set(id, p);
      p.then(
        (u) => {
          this.kept.add(u);
          this.trim();
        },
        () => this.thumbs.get(id) === p && this.thumbs.delete(id),
      );
      return p;
    }
    return this.fetchOne(id, kind);
  }

  /** Past the limit, the thumbnails used longest ago go. */
  private trim() {
    for (const [id, p] of this.thumbs) {
      if (this.thumbs.size <= this.keepThumbs) break;
      this.thumbs.delete(id);
      void p.then((u) => {
        this.kept.delete(u);
        this.drop(u);
      }, () => {});
    }
  }

  private async fetchOne(id: number, kind: PhotoKind): Promise<string> {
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

  /** Revoke one URL (e.g. the viewer's full photo when it moves on). A kept thumbnail stays until clear(). */
  drop(u: string | null | undefined) {
    if (u && !this.kept.has(u) && this.urls.delete(u)) URL.revokeObjectURL(u);
  }

  get size() {
    return this.urls.size;
  }

  /** Revoke every URL and cancel what's still waiting or loading. */
  clear() {
    this.thumbs.clear();
    this.kept.clear();
    this.ctrl.abort();
    this.ctrl = new AbortController();
    for (const u of this.urls) URL.revokeObjectURL(u);
    this.urls.clear();
    const waiting = this.queue.splice(0);
    waiting.forEach((go) => go());
  }
}
