/**
 * What the cameras saw, as plain counts (a server that sends `odds`; older ones don't, and the best-sit cards show):
 * how often deer came by time of day, every visit of the last 14 days, and the coming week's weather and light. The
 * same rules as the web app's deertimes.js. Whatever a server sends, only a count, a time or a day that makes sense is
 * shown, and a percentage is always the plain share of the count under it, never a forecast.
 */
import { Preferences } from '@capacitor/preferences';
import { ref } from 'vue';
import { weatherWords } from './plainWords';
import { fmtWindow, localIso, parseLocal, type AnimalForecast, type FactDay, type ForecastHour, type OddsPart, type RecentDay } from './forecastServer';

export type PartId = 'morning' | 'evening';
export type PartLine = {
  id: PartId;
  /** "Morning" and "6:30–8:30 AM" */
  name: string;
  time: string;
  /** The share of the count, in whole percent: 7 of 18 is 39 */
  share: number;
  /** "7 of 18 mornings" */
  count: string;
  trend: 'up' | 'down' | null;
  /** What's behind it, a line each, for the opened row */
  behind: string[];
  propertyId?: number;
  property: string | null;
};
export type Dot = { left: number; lane: number; day: boolean };
export type ChartDay = {
  date: string;
  label: string;
  /** No camera ran that day (part of the cameras running counts as running) */
  none: boolean;
  /** Shooting light, in % of the day's width */
  light: { left: number; width: number } | null;
  /** Hours without a camera on a day one ran, in % too */
  off: { left: number; width: number }[];
  dots: Dot[];
  /** The moon's phase in the server's words, and when it was overhead and underfoot in % of the day; left out: not sent */
  moon?: { phase: string | null; marks: { left: number; over: boolean }[] };
  /** The row in words: "Wed, Dec 23: 3 deer visits, 1 in daylight (6:38 AM)" */
  said: string;
};
export type WeekLine = { date: string; day: string; light: string | null; weather: string | null; flag: string | null; /** Shooting light in clock hours (6.42 to 17.08), or null */ span: [number, number] | null; /** The server's rough order, 1 = best; null: none; left out: an older server */ rank?: number | null; /** The day's best 2 hours by the server's rough model, "6:21–8:00 AM"; left out: none */ best?: string; /** "Overhead 5:17 AM, underfoot 5:40 PM" and "Sets 11:08 AM"; left out: not sent */ moon?: string[] };

const whole = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null);
const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === 'number' && v >= lo && v <= hi ? v : null);
/** A server's local time, or null. */
const time = (v: unknown): Date | null => {
  const d = parseLocal(v as string);
  return Number.isNaN(d.getTime()) || typeof v !== 'string' || v.length < 16 ? null : d;
};
const isoDay = (d: Date) => localIso(d).slice(0, 10);
const clock = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const longDay = (d: Date) => d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
/** A sentence from the server, on one line and never a screen of text; null for anything without words. */
export function sentence(v: unknown, max = 300): string | null {
  const t = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '';
  if (!/[\p{L}\p{N}]/u.test(t)) return null;
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
}

/** The animal in a sentence: "deer", "buck", "turkey", "animal". */
export function noun(name: string | undefined): string {
  const n = (name ?? '').trim().toLowerCase();
  return !n || /^any( animal)?$/.test(n) ? 'animal' : /deer/.test(n) ? 'deer' : n;
}
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The two sections' titles: "When deer are moving · Any deer" and "Deer times, last 14 days". */
export const movingTitle = (name: string | undefined) => `When ${/deer|buck|doe|fawn/i.test(name ?? '') ? 'deer' : 'animals'} are moving${name ? ` · ${name}` : ''}`;
export const timesTitle = (name: string | undefined) => `${capital(noun(name))} times, last 14 days`;

const PARTS: { id: PartId; name: string; days: string }[] = [
  { id: 'morning', name: 'Morning', days: 'mornings' },
  { id: 'evening', name: 'Evening', days: 'evenings' },
];

/** Whether the server sends the counts at all; without them (an older server) the best-sit cards show. */
export const hasFacts = (a: Pick<AnimalForecast, 'odds'> | undefined): boolean => !!a && typeof a.odds === 'object' && a.odds !== null && !Array.isArray(a.odds);

/** The parts of the day with a count that makes sense, the most often first. */
export function partLines(odds: AnimalForecast['odds']): PartLine[] {
  const out: PartLine[] = [];
  for (const { id, name, days: unit } of PARTS) {
    const p = (odds as Record<string, OddsPart | null> | null | undefined)?.[id];
    if (!p || typeof p !== 'object') continue;
    const days = whole(p.days, 1, 999), hits = whole(p.hits, 0, days ?? 0), a = time(p.start), b = time(p.end);
    if (days === null || hits === null || !a || !b || b <= a || b.getTime() - a.getTime() > 6 * 3600e3) continue;
    const low = whole(p.low, 0, 100), high = whole(p.high, 0, 100), pid = whole(p.property_id, 0, Number.MAX_SAFE_INTEGER);
    const trend = p.trend === 'up' || p.trend === 'down' ? p.trend : null;
    out.push({
      id, name, share: Math.round((100 * hits) / days), count: `${hits} of ${days} ${unit}`, trend,
      time: fmtWindow({ start: localIso(a), end: localIso(b), p: null }).time.replace(/(\s)(AM|PM) – (\d+(?::\d+)?)\s\2$/, '–$3$1$2').replace(' – ', '–'),
      behind: [
        sentence(p.basis),
        trend ? sentence(p.trend_basis) : null,
        low !== null && high !== null && low < high ? `It could be anywhere from ${low}% to ${high}% over the long run.` : null,
      ].filter((x): x is string => !!x),
      ...(pid === null ? {} : { propertyId: pid }), property: sentence(p.property, 120),
    });
  }
  return out.sort((x, y) => y.share - x.share);
}

/**
 * The hours between the two, in a small line of its own: "Midday: deer on 4 of 18 days". They're far longer than 2
 * hours, so their % would say too much beside the others.
 */
export function middayLine(odds: AnimalForecast['odds'], name?: string): string | null {
  const p = odds?.midday, days = whole(p?.days, 1, 999), hits = whole(p?.hits, 0, days ?? 0);
  return days === null || hits === null ? null : `Midday: ${noun(name)} on ${hits} of ${days} ${days === 1 ? 'day' : 'days'}`;
}

/** Hours of the day without a camera, from the hours one ran; null when the server doesn't say. */
function gaps(running: unknown): [number, number][] | null {
  if (!Array.isArray(running)) return null;
  const on = running.filter((x): x is [number, number] => Array.isArray(x) && num(x[0], 0, 24) !== null && num(x[1], 0, 24) !== null && x[1] > x[0]).sort((x, y) => x[0] - y[0]);
  if (running.length && !on.length) return null; // all junk: not "no camera"
  const out: [number, number][] = [];
  let at = 0;
  for (const [a, b] of on) {
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < 24) out.push([at, 24]);
  return out;
}

/** Visits this close (hours) would sit on each other at phone width: the later one goes on another line of the row. */
const CLOSE = 0.95;
const hourOf = (d: Date) => d.getHours() + d.getMinutes() / 60;

/**
 * The last 14 days for the chart, newest first; null when the server doesn't send any (an older one, or a share key
 * that may not see when animals came).
 */
export function chartDays(raw: unknown, name?: string): ChartDay[] | null {
  if (!Array.isArray(raw)) return null;
  const by = new Map<string, ChartDay>();
  for (const r of raw as (RecentDay | null)[]) {
    const day = r && typeof r === 'object' && typeof r.date === 'string' ? parseLocal(r.date) : null;
    if (!r || !day || Number.isNaN(day.getTime())) continue;
    const date = isoDay(day);
    if (by.has(date)) continue;
    const on = (v: unknown) => {
      const t = time(v);
      return t && isoDay(t) === date ? t : null;
    };
    const a = on(r.light_start), b = on(r.light_end);
    const light = a && b && b > a ? { from: hourOf(a), to: hourOf(b) } : null;
    const visits = (Array.isArray(r.visits) ? r.visits : [])
      .map((v) => ({ t: on(v?.ts), d: v?.daylight }))
      .filter((v): v is { t: Date; d: boolean } => !!v.t)
      .map(({ t, d }) => ({ t, h: hourOf(t), day: typeof d === 'boolean' ? d : !!light && hourOf(t) >= light.from && hourOf(t) <= light.to }))
      .sort((x, y) => x.h - y.h);
    const last = [-9, -9, -9]; // the row's three lines: the middle one first
    const dots = visits.map((v) => {
      let k = last.findIndex((h) => v.h - h >= CLOSE);
      if (k < 0) k = last.indexOf(Math.min(...last));
      last[k] = v.h;
      return { left: (100 * v.h) / 24, lane: [0, -1, 1][k], day: v.day };
    });
    const away = gaps(r.running);
    const none = !dots.length && away?.length === 1 && away[0][0] === 0 && away[0][1] === 24;
    const lit = visits.filter((v) => v.day), moon = moonOn(r.moon, date);
    by.set(date, {
      date, none, dots, ...(moon ? { moon } : {}), off: none ? [] : (away ?? []).map(([x, y]) => ({ left: (100 * x) / 24, width: (100 * (y - x)) / 24 })), label: day.toLocaleDateString([], { weekday: 'short' }) + ` ${day.getDate()}`,
      light: light && { left: (100 * light.from) / 24, width: (100 * (light.to - light.from)) / 24 },
      said: `${longDay(day)}: ${
        none ? 'no camera running' : dots.length ? `${dots.length} ${noun(name)} ${dots.length === 1 ? 'visit' : 'visits'}, ${lit.length ? `${lit.length} in daylight (${lit.map((v) => clock(v.t)).join(', ')})` : 'none in daylight'}` : `no ${noun(name)} seen`
      }`,
    });
  }
  const out = [...by.values()].sort((x, y) => (x.date < y.date ? 1 : -1)).slice(0, 14);
  // the newest day's last hours may only be still to come, or not sent yet: not "no camera"
  if (out[0]) out[0].off = out[0].off.filter((x) => x.left + x.width < 100);
  for (const d of out) {
    if (d.off.length) d.said += ', a camera ran only part of the day';
    if (d.moon?.phase) d.said += `, ${moonName(d.moon.phase)}`;
  }
  return out.length ? out : null;
}

/** Nothing to draw: "No deer on your cameras in the last 14 days."; null when there are visits. */
export function nothingSeen(days: ChartDay[], name?: string): string | null {
  if (days.some((d) => d.dots.length)) return null;
  return days.every((d) => d.none) ? 'No camera ran in the last 14 days.' : `No ${noun(name)} on the cameras in the last 14 days.`;
}

/** The chart in a sentence, for a screen reader. */
export function chartSummary(days: ChartDay[], name?: string): string {
  const n = days.reduce((s, d) => s + d.dots.length, 0), lit = days.reduce((s, d) => s + d.dots.filter((x) => x.day).length, 0), off = days.filter((d) => d.none).length;
  return `${n} ${noun(name)} ${n === 1 ? 'visit' : 'visits'} in the last 14 days, ${lit} of them in daylight.${off ? ` No camera ran on ${off} ${off === 1 ? 'day' : 'days'}.` : ''}`;
}

/** "Wed, Dec 23, 6:38 AM", or null. */
export function lastDaylight(v: unknown): string | null {
  const t = time((v as { ts?: unknown } | null)?.ts);
  return t ? `${longDay(t)}, ${clock(t)}` : null;
}

const POINTS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
function windWords(d: Pick<FactDay, 'wind' | 'wind_mph' | 'wind_dir'>): string {
  const mph = num(d.wind_mph ?? d.wind, 0, 250);
  if (mph === null) return '';
  if (Math.round(mph) === 0) return 'calm';
  const deg = num(d.wind_dir, 0, 360);
  const dir = deg !== null ? POINTS[Math.round(deg / 45) % 8] : typeof d.wind_dir === 'string' && /^[NSEW]{1,3}$/i.test(d.wind_dir.trim()) ? d.wind_dir.trim().toUpperCase() : '';
  return `wind ${dir ? `${dir} ` : ''}${Math.round(mph)} mph`;
}
function tempWords(d: FactDay): string {
  const one = num(d.temp, -100, 150);
  const a = num(d.temp_low, -100, 150) ?? one, b = num(d.temp_high, -100, 150) ?? one;
  const lo = a ?? b, hi = b ?? a;
  if (lo === null || hi === null) return '';
  const [x, y] = [Math.round(Math.min(lo, hi)), Math.round(Math.max(lo, hi))];
  return x === y ? `${x}°F` : `${x}${x < 0 ? ' to ' : '–'}${y}°F`;
}

/** "6:21–8:00 AM", "11:00 AM–1:00 PM" */
const clockSpan = (a: Date, b: Date) => `${clock(a)}–${clock(b)}`.replace(/\s(AM|PM)(–.*\s\1)$/, '$2');
/** The day's moon times in words, the ones that fall on that day; [] when not sent. */
function moonLines(m: FactDay['moon'], date: string): string[] {
  const at = (words: string, v: unknown) => {
    const t = time(v);
    return t && isoDay(t) === date ? `${words} ${clock(t)}` : '';
  };
  return [[at('overhead', m?.overhead), at('underfoot', m?.underfoot)], [at('rises', m?.rise), at('sets', m?.set)]]
    .map((x) => capital(x.filter(Boolean).join(', ')))
    .filter(Boolean);
}

/** The coming days in order: weather, wind, shooting light and moon, and the server's rough best time. Real days from today on, one a date, 7 at most. */
export function weekLines(raw: unknown, now = new Date()): WeekLine[] {
  const by = new Map<string, WeekLine>();
  for (const d of (Array.isArray(raw) ? raw : []) as (FactDay | null)[]) {
    const day = d && typeof d === 'object' && typeof d.date === 'string' ? parseLocal(d.date) : null;
    if (!d || !day || Number.isNaN(day.getTime())) continue;
    const date = isoDay(day);
    if (date < isoDay(now) || by.has(date)) continue;
    const a = time(d.light_start), b = time(d.light_end);
    const weather = [tempWords(d), sentence(d.sky, 24)?.toLowerCase() ?? '', windWords(d)].filter(Boolean).join(' · ');
    const lit = !!a && !!b && b > a && isoDay(a) === date && isoDay(b) === date;
    const from = time(d.best?.start), to = time(d.best?.end), moon = moonLines(d.moon, date);
    const best = from && to && to > from && isoDay(from) === date && isoDay(to) === date ? clockSpan(from, to) : null;
    by.set(date, { date, day: longDay(day), light: lit ? `${clock(a)} – ${clock(b)}` : null, span: lit ? [hourOf(a), hourOf(b)] : null, weather: weather || null, flag: sentence(d.flag, 80), ...('rank' in d ? { rank: whole(d.rank, 1, 99) } : {}), ...(best ? { best } : {}), ...(moon.length ? { moon } : {}) });
  }
  return [...by.values()].sort((x, y) => (x.date < y.date ? -1 : 1)).slice(0, 7);
}

const PHASES = ['new', 'waxing crescent', 'first quarter', 'waxing gibbous', 'full', 'waning gibbous', 'last quarter', 'waning crescent'];
/** The lit part of the moon in a 12 by 12 box, as an SVG path: '' for a new moon, null for a phase it doesn't know. */
export function moonShape(phase: string | null): string | null {
  const i = PHASES.indexOf(phase?.toLowerCase() ?? '');
  if (i < 1) return i ? null : '';
  if (i === 4) return 'M6 1A5 5 0 0 1 6 11A5 5 0 0 1 6 1Z';
  const right = i < 4 ? 1 : 0; // waxing: the right side is lit
  const edge = i % 4 === 2 ? 'L6 1' : `A2.6 5 0 0 ${i === 3 || i === 5 ? right : 1 - right} 6 1`;
  return `M6 1A5 5 0 0 ${right} 6 11${edge}Z`;
}
function moonOn(m: RecentDay['moon'], date: string): ChartDay['moon'] {
  if (!m || typeof m !== 'object') return undefined;
  const phase = sentence(m.phase, 40);
  const marks = ([[m.overhead, true], [m.underfoot, false]] as const).flatMap(([v, over]) => {
    const t = time(v);
    return t && isoDay(t) === date ? [{ left: (100 * hourOf(t)) / 24, over }] : [];
  });
  return phase || marks.length ? { phase, marks } : undefined;
}
const moonName = (p: string) => `${p.toLowerCase()}${/^(new|full)$/i.test(p) ? ' moon' : ''}`;

export type DayOrder = 'day' | 'best';
/** Whether there's an order to switch to: a server that ranks the days (an older one doesn't). */
export const canRank = (rows: WeekLine[]): boolean => rows.length > 1 && rows.some((r) => r.rank !== undefined);
/**
 * Best first: by the server's rank, then date, days without one last; numbered from 1 among the days shown (an old
 * saved copy's best day may be over). null: no day stands out (no ranks, or all the same).
 */
export function bestFirst(rows: WeekLine[]): WeekLine[] | null {
  const ranks = rows.flatMap((r) => r.rank ?? []);
  if (new Set(ranks).size < 2) return null;
  return rows
    .map((r) => ({ ...r, rank: r.rank == null ? null : 1 + ranks.filter((x) => x < r.rank!).length }))
    .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || (a.date < b.date ? -1 : 1));
}

const ORDER_KEY = 'forecastDayOrder';
/** How the days are ordered, remembered on this phone (or browser). By day until someone picks otherwise. */
export const dayOrder = ref<DayOrder>('day');
let picked = false;
export async function loadDayOrder(): Promise<void> {
  try {
    const v = (await Preferences.get({ key: ORDER_KEY })).value;
    if (!picked) dayOrder.value = v === 'best' ? 'best' : 'day';
  } catch {
    // no storage: by day
  }
}
export async function setDayOrder(o: DayOrder): Promise<void> {
  picked = true;
  dayOrder.value = o;
  try {
    await Preferences.set({ key: ORDER_KEY, value: o });
  } catch {
    // no storage: for this visit only
  }
}

/** The clock hours with shooting light in them; 6 AM to 6 PM when the light isn't known. */
const litHours = (span: WeekLine['span']): number[] => {
  const [a, b] = span ?? [6, 18];
  return Array.from({ length: 24 }, (_, h) => h).filter((h) => h + 1 > a && h < b);
};
const hourName = (h: number) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;

export type HourLine = {
  hour: number;
  label: string;
  /** "5 of 20 days", or "no camera" */
  count: string;
  /** The bar, in % of the busiest hour's */
  bar: number;
  /** Among the busiest: at least three quarters of the top hour's share (small counts can't tell those apart) */
  top: boolean;
};
/** Deer by hour over the last 3 weeks, for a day's daylight hours; null when the server doesn't send them. */
export function hourLines(raw: unknown, span: WeekLine['span']): HourLine[] | null {
  if (!Array.isArray(raw)) return null;
  const by = new Map<number, { hits: number; days: number }>();
  for (const x of raw as ({ hour?: unknown; hits?: unknown; days?: unknown } | null)[]) {
    const hour = whole(x?.hour, 0, 23), days = whole(x?.days, 1, 999), hits = whole(x?.hits, 0, days ?? 0);
    if (hour !== null && days !== null && hits !== null && !by.has(hour)) by.set(hour, { hits, days });
  }
  const hours = litHours(span);
  if (!hours.some((h) => by.has(h))) return null;
  const share = (h: number) => (by.has(h) ? by.get(h)!.hits / by.get(h)!.days : 0);
  const most = Math.max(...hours.map(share));
  return hours.map((h) => {
    const c = by.get(h);
    return { hour: h, label: hourName(h), count: c ? `${c.hits} of ${c.days} ${c.days === 1 ? 'day' : 'days'}` : 'no camera', bar: most ? (100 * share(h)) / most : 0, top: most > 0 && share(h) >= 0.75 * most };
  });
}

export type WeatherLine = { hour: number; label: string; temp: string; sky: string; wind: string };
/** A day's weather hour by hour through its shooting light, from the forecast's own hours; [] without any. */
export function weatherLines(raw: unknown, date: string, span: WeekLine['span']): WeatherLine[] {
  const by = new Map<number, ForecastHour>();
  for (const h of (Array.isArray(raw) ? raw : []) as (ForecastHour | null)[]) {
    const t = time(h?.ts);
    if (h && t && isoDay(t) === date && !by.has(t.getHours())) by.set(t.getHours(), h);
  }
  return litHours(span).flatMap((h) => {
    const x = by.get(h);
    if (!x) return [];
    const w = weatherWords({ temp_f: num(x.temp_f, -100, 150), precip_in: num(x.precip_in, 0, 50), cloud_pct: num(x.cloud_pct, 0, 100), wind_mph: null });
    const line = { hour: h, label: hourName(h), temp: w[0] ?? '', sky: w[1] ?? '', wind: windWords(x).replace(/^wind /, '') };
    return line.temp || line.wind ? [line] : [];
  });
}

/** The day's moon ("waning gibbous"), from its hours; null when not sent. */
export function moonOf(raw: unknown, date: string): string | null {
  for (const h of (Array.isArray(raw) ? raw : []) as (ForecastHour | null)[]) {
    if (typeof h?.ts === 'string' && h.ts.startsWith(date)) {
      const m = sentence(h.moon, 40);
      if (m) return m.toLowerCase();
    }
  }
  return null;
}

/** Why there are no counts, to show in place of the rows. */
export const noCounts = (a: Pick<AnimalForecast, 'odds_reason'> | undefined): string => sentence(a?.odds_reason, 600) ?? 'Not enough days with a camera running to count yet.';

/** "Counted from photos through Dec 26.", or null without a real date. */
export function throughLine(v: unknown): string | null {
  const d = typeof v === 'string' ? parseLocal(v) : new Date(NaN);
  return Number.isNaN(d.getTime()) ? null : `Counted from photos through ${d.toLocaleDateString([], { month: 'short', day: 'numeric' })}.`;
}
