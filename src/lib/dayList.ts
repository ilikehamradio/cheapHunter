/**
 * The coming days, one line each (a server that sends `days`; older ones don't, and the best-sit cards show instead):
 * each day's best 2 hours, the chance in % and its margin, in day order or best first. The same rules as the web app's
 * daylist.js. Whatever a server sends, only a real day with a real % and margin becomes a number on the screen.
 */
import { Preferences } from '@capacitor/preferences';
import { ref } from 'vue';
import { fmtWindow, localIso, parseLocal, type AnimalForecast, type ForecastDay } from './forecastServer';

export type DayOrder = 'day' | 'best';

/** A day ready to show. */
export type DayLine = {
  date: string;
  start: string;
  end: string;
  /** "Sun, Dec 27" and "6:30–8:30 AM" */
  day: string;
  time: string;
  /** "40°F · cloudy · light wind", or null without weather */
  weather: string | null;
  /** The chance, a whole 1..99, or null */
  pct: number | null;
  /** "give or take 15%", or null without a margin */
  margin: string | null;
  /** 1 = the week's best; days with the same % share it. null without a % */
  rank: number | null;
  /** For the opened day: what the margin means, once ("That means somewhere from 20% to 50%."), and the count behind it. */
  opened: string | null;
  /** For the opened day: "Evening, 3:30–5:30 PM: 5%, give or take 8%", the best window in the day's other half; or null. */
  other: string | null;
  propertyId?: number;
  property: string | null;
};

const whole = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);
/** A sentence from the server, on one line and never a screen of text; null for anything without words. */
export function sentence(v: unknown, max = 300): string | null {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!/[\p{L}\p{N}]/u.test(t)) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

const windWord = (mph: number) => (mph < 4 ? 'calm' : mph < 12 ? 'light wind' : mph < 20 ? 'breezy' : 'windy');
function weatherOf(d: ForecastDay): string | null {
  const num = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && v >= lo && v <= hi ? v : null);
  const temp = num(d.temp, -100, 150);
  const wind = num(d.wind, 0, 250);
  const sky = sentence(d.sky, 24);
  const out = [temp === null ? '' : `${Math.round(temp)}°F`, sky ? sky.toLowerCase() : '', wind === null ? '' : windWord(wind)].filter(Boolean);
  return out.length ? out.join(' · ') : null;
}

/** "6:30–8:30 AM"; "11 AM–1 PM" across noon. */
export const shortTime = (w: { start: string; end: string }) =>
  fmtWindow({ ...w, p: null }).time.replace(/(\s)(AM|PM) – (\d+(?::\d+)?)\s\2$/, '–$3$1$2').replace(' – ', '–');

/** What the % and its margin mean, for the opened day: "35%, give or take 15%. That means somewhere from 20% to 50%." */
const spelledOut = (pct: number, margin: number | null): string | null =>
  margin === null ? null : `${pct}%, give or take ${margin}%. That means somewhere from ${Math.max(1, pct - margin)}% to ${Math.min(99, pct + margin)}%.`;

/** The day's other half in a line; null unless it's a real window of the same day, still ahead, with a real % and margin. */
function otherLine(o: ForecastDay['other'], start: Date, now: Date): string | null {
  if (!o || typeof o !== 'object') return null;
  const a = parseLocal(o.start), b = parseLocal(o.end);
  const pct = whole(o.pct, 1, 99), margin = whole(o.margin, 1, 98);
  const long = b.getTime() - a.getTime(); // NaN when either isn't a time
  if (pct === null || margin === null || !(long > 0 && long <= 4 * 3600e3) || b <= now) return null;
  if (a.getTime() === start.getTime() || localIso(a).slice(0, 10) !== localIso(start).slice(0, 10)) return null;
  return `${a > start ? 'Evening' : 'Morning'}, ${shortTime({ start: localIso(a), end: localIso(b) })}: ${pct}%, give or take ${margin}%`;
}

/**
 * The days to show, in date order: real ones only, one a date, 7 at most, none whose 2 hours are over (an old saved
 * copy). null: the server doesn't send `days` (an older one), so the best-sit cards show.
 */
export function dayLines(raw: unknown, now = new Date()): DayLine[] | null {
  if (!Array.isArray(raw)) return null;
  const by = new Map<string, DayLine>();
  const sent = new Map<string, number | null>();
  for (const d of raw as (ForecastDay | null)[]) {
    if (!d || typeof d !== 'object') continue;
    const start = parseLocal(d.start as string);
    if (Number.isNaN(start.getTime())) continue;
    const date = localIso(start).slice(0, 10);
    // the day it says it is and the day its hours are on: when they differ, neither can be trusted
    if (typeof d.date === 'string' && d.date !== date) continue;
    let end = parseLocal(d.end as string);
    const long = end.getTime() - start.getTime();
    if (!(long > 0 && long <= 4 * 3600e3)) end = new Date(start.getTime() + 2 * 3600e3);
    if (end.getTime() <= now.getTime() || by.has(date)) continue;
    const w = { start: localIso(start), end: localIso(end) };
    const pct = whole(d.pct, 1, 99);
    const margin = whole(d.margin, 1, 98);
    const pid = whole(d.property_id, 0, Number.MAX_SAFE_INTEGER);
    sent.set(date, pct === null ? null : whole(d.rank, 1, 99));
    by.set(date, {
      date, ...w, day: fmtWindow({ ...w, p: null }).day, time: shortTime(w), weather: weatherOf(d),
      pct, margin: pct === null || margin === null ? null : `give or take ${margin}%`, rank: null,
      opened: pct === null ? null : [spelledOut(pct, margin), sentence(d.basis)].filter(Boolean).join(' ') || null,
      other: pct === null ? null : otherLine(d.other, start, now), ...(pid === null ? {} : { propertyId: pid }), property: sentence(d.property, 120),
    });
  }
  const out = [...by.values()].sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 7);
  // the server's own ranks; worked out here from the % when one is missing, or the best day is already over
  const withPct = out.filter((x) => x.pct !== null);
  const ranks = withPct.map((x) => sent.get(x.date) ?? null);
  const good = ranks.every((r) => r !== null) && ranks.includes(1);
  withPct.forEach((x, i) => (x.rank = good ? ranks[i] : 1 + withPct.filter((y) => y.pct! > x.pct!).length));
  return out;
}

/** By day (as they come), or best first: by rank, then date; a day without a % last. */
export const inOrder = (rows: DayLine[], order: DayOrder): DayLine[] =>
  order === 'best' ? [...rows].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (a.date < b.date ? -1 : 1)) : rows;

/** Why there's no %, to show once in place of the rows; null when there's a % to show (or no day at all and no reason). */
export function noDaysReason(a: Pick<AnimalForecast, 'days_reason'> | undefined, rows: DayLine[]): string | null {
  const said = sentence(a?.days_reason, 600);
  if (said) return said;
  return rows.length && rows.every((r) => r.pct === null) ? 'No % for the coming days yet. The server didn’t say why.' : null;
}

/** "Counting photos through Dec 26.", or null without a real date. */
export function throughLine(v: unknown): string | null {
  const d = parseLocal(v as string);
  return Number.isNaN(d.getTime()) ? null : `Counting photos through ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}.`;
}

/** What the % means: "The chance a deer comes by a camera in those 2 hours." */
export function chanceLine(name: string | undefined): string {
  const n = (name ?? '').trim().toLowerCase();
  const who = !n || /^any( animal)?$/.test(n) ? 'an animal' : /deer/.test(n) ? 'a deer' : `${/^[aeiou]/.test(n) ? 'an' : 'a'} ${n}`;
  return `The chance ${who} comes by a camera in those 2 hours.`;
}

const KEY = 'forecastDayOrder';
/** How the days are ordered, remembered on this phone (or browser). In day order until someone picks otherwise. */
export const dayOrder = ref<DayOrder>('day');
let picked = false;
export async function loadDayOrder(): Promise<void> {
  try {
    const v = (await Preferences.get({ key: KEY })).value;
    if (!picked) dayOrder.value = v === 'best' ? 'best' : 'day';
  } catch {
    // no storage: in day order
  }
}
export async function setDayOrder(o: DayOrder): Promise<void> {
  picked = true;
  dayOrder.value = o;
  try {
    await Preferences.set({ key: KEY, value: o });
  } catch {
    // no storage: for this visit only
  }
}
