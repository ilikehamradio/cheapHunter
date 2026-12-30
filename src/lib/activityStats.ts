/**
 * "Activity charts": the server's counts of the hours its cameras watched and the hours that had the animal (GET /activity), as
 * bars, squares and words. An hour no camera watched is its own thing, never a zero. Junk is left out, never shown.
 */
import { sentence } from './deerTimes';
import { parseLocal } from './forecastServer';
import { confidenceOf, count, dayWords, hourSpan, hourTick, isoDay, obj, percentOf, rangeWords, rows, time, whole, type Confidence, type Raw } from './hourly';

/** One bar. value null: nothing to draw, for the reason in `none`. */
export type ChartBar = {
  key: string;
  /** Read out and shown when it's picked */
  label: string;
  says: string;
  value: number | null;
  low?: number;
  high?: number;
  /** A second value to compare with, drawn as a line across */
  usual?: number | null;
  /** unwatched: no camera; few: too few hours for a share; blank: nothing belongs here (an hour already over) */
  none?: 'unwatched' | 'few' | 'blank';
  /** Under the bar */
  tick?: string;
  /** What changed at the cameras then */
  changes?: string[];
  /** Its row in the table: the cells after the label */
  cells: string[];
};
export type HeatCell = { /** 0 none seen, 1 to 4 cold to hot, null no camera watched */ level: number | null; says: string; text: string };
export type HeatWeek = { start: string; label: string; short: string; cells: HeatCell[]; changes: string[] };
export type StatRow = { key: string; name: string; more: string | null; share: string; range: string | null; seen: string; visits: string | null; extra: string | null };
export type Option = { key: string; name: string; propertyId?: number | null };
export type Activity = {
  animal: string;
  name: string;
  animals: Option[];
  span: string;
  outcome: string;
  /** Hours any camera watched; 0: nothing to chart */
  watched: number;
  sample: string;
  confidence: Confidence | null;
  rangeNote: string | null;
  encounters: string | null;
  clock: ChartBar[];
  heat: HeatWeek[];
  days: ChartBar[];
  weeks: ChartBar[];
  cameras: StatRow[];
  spots: StatRow[];
  spotOptions: (Option & { cameras: string[] })[];
  changes: { when: string; text: string }[];
};

const MAX_WEEKS = 160;
const DAY = 86400e3;
/** The day k days on, whatever the clocks did. */
const plus = (d: Date, k: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + k);
const apart = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);
const hoursOf = (seen: number, watched: number) => `${seen.toLocaleString()} of ${count(watched, 'watched hour')}`;
const share = (pct: number, low: number | null, high: number | null) => `${pct}% of the hours${low !== null && high !== null ? `, likely ${rangeWords(low, high)}` : ''}`;
const interval = (x: Raw, pct: number | null) => {
  const low = percentOf(x.low), high = percentOf(x.high);
  // the range leans toward the usual, so for a rare hour it can start just over what was seen (0%, likely 1 to 2%): it takes that in
  return pct !== null && low !== null && high !== null && low <= high ? { low: Math.min(low, pct), high: Math.max(high, pct) } : { low: null, high: null };
};

/** Every step from the first row to the last, the missing ones too: a gap in time looks like one. Newest `max` kept. */
function steps(raw: Raw[], field: string, step: number, max: number): { d: Date; x: Raw }[] {
  const by = new Map<string, Raw>();
  for (const x of raw) {
    const t = time(x[field]);
    if (t) by.set(isoDay(t), x);
  }
  const keys = [...by.keys()].sort();
  if (!keys.length) return [];
  const last = parseLocal(keys[keys.length - 1]), first = parseLocal(keys[0]);
  const n = Math.min(max, Math.floor(apart(first, last) / step) + 1);
  return Array.from({ length: n }, (_, i) => {
    const d = plus(last, -step * (n - 1 - i));
    return { d, x: by.get(isoDay(d)) ?? {} };
  });
}

/** Month names under the bars, never closer than `gap` bars. */
function monthTicks(ds: Date[], gap: number): (string | undefined)[] {
  let last = -Infinity, month = -1;
  return ds.map((d, i) => {
    const m = d.getMonth();
    if (m === month) return undefined;
    // the first bar's month only when there's room before the next one starts
    const next = ds.findIndex((x, k) => k > i && x.getMonth() !== m);
    if (i - last < gap || (month === -1 && next !== -1 && next < gap)) return void (month = m);
    month = m;
    last = i;
    return d.toLocaleDateString([], m === 0 ? { month: 'short', year: '2-digit' } : { month: 'short' });
  });
}

const LEVELS = [0.25, 0.5, 0.75];

/** null: not an answer this screen can show. */
export function activityOf(raw: unknown): Activity | null {
  const r = obj(raw);
  if (!Array.isArray(r.clock) || !Array.isArray(r.heatmap)) return null;
  const s = obj(r.sample), from = time(r.from), to = time(r.to);
  const changes = rows(r.changes).flatMap((c) => {
    const t = time(c.date), text = sentence(c.text, 200);
    return t && text ? [{ t, text }] : [];
  }).sort((a, b) => b.t.getTime() - a.t.getTime());
  const within = (d: Date, days: number) => {
    const end = plus(d, days);
    return changes.filter((c) => c.t >= d && c.t < end).map((c) => `${dayWords(c.t)}: ${c.text}`).reverse();
  };

  const hours = new Map(rows(r.clock).flatMap((x) => (whole(x.hour) !== null ? [[whole(x.hour)!, x] as const] : [])));
  const clock = Array.from({ length: 24 }, (_, h): ChartBar => {
    const x = hours.get(h) ?? {}, watched = whole(x.watched) ?? 0, hit = Math.min(whole(x.hit) ?? 0, watched), pct = percentOf(x.pct), { low, high } = interval(x, pct);
    const base = { key: String(h), label: hourSpan(h), tick: hourTick(h) };
    if (!watched) return { ...base, value: null, none: 'unwatched', says: 'No camera watched then.', cells: ['not watched', '', '0'] };
    if (pct === null) return { ...base, value: null, none: 'few', says: `${hoursOf(hit, watched)}: too few to say.`, cells: ['too few hours', '', `${hit} of ${watched}`] };
    return { ...base, value: pct, ...(low !== null && high !== null ? { low, high } : {}), says: `${share(pct, low, high)}. ${hoursOf(hit, watched)}.`, cells: [`${pct}%`, low !== null && high !== null ? rangeWords(low, high) : '', `${hit} of ${watched}`] };
  });

  const heat = steps(rows(r.heatmap), 'start', 7, MAX_WEEKS).map(({ d, x }): HeatWeek => {
    const hits = Array.isArray(x.hits) ? x.hits : [], seen = Array.isArray(x.watched) ? x.watched : [];
    return {
      start: isoDay(d), label: `Week of ${dayWords(d)}`, short: d.toLocaleDateString([], { month: 'short', day: 'numeric' }), changes: within(d, 7),
      cells: Array.from({ length: 24 }, (_, h): HeatCell => {
        const w = whole(seen[h]) ?? 0, k = Math.min(whole(hits[h]) ?? 0, w);
        if (!w) return { level: null, says: 'no camera watched then', text: '–' };
        const p = k / w;
        return { level: k ? LEVELS.filter((l) => p > l).length + 1 : 0, says: `Sightings on ${k} of ${count(w, 'day')} with a camera active during this hour (${Math.round(p * 100)}%)`, text: `${k}/${w}` };
      }),
    };
  }).reverse();

  const dayRows = steps(rows(r.days), 'date', 1, MAX_WEEKS * 7), dayTicks = monthTicks(dayRows.map((x) => x.d), 9);
  const days = dayRows.map(({ d, x }, i): ChartBar => {
    const watched = whole(x.watched_hours) ?? 0, hit = Math.min(whole(x.hit_hours) ?? 0, watched), visits = whole(x.visits) ?? 0;
    const base = { key: isoDay(d), label: `${d.toLocaleDateString([], { weekday: 'short' })}, ${dayWords(d)}`, tick: dayTicks[i], changes: within(d, 1) };
    if (!watched) return { ...base, value: null, none: 'unwatched', says: 'No camera watched that day.', cells: ['not watched', '', '0'] };
    return { ...base, value: visits, says: `${count(visits, 'visit')}, in ${hoursOf(hit, watched)}.`, cells: [String(visits), String(hit), String(watched)] };
  });

  const weekRows = steps(rows(r.weeks), 'start', 7, MAX_WEEKS), weekTicks = weekRows.length <= 5 ? weekRows.map(({ d }) => d.toLocaleDateString([], { month: 'short', day: 'numeric' })) : monthTicks(weekRows.map((x) => x.d), 6);
  const weeks = weekRows.map(({ d, x }, i): ChartBar => {
    const watched = whole(x.watched_hours) ?? 0, hit = Math.min(whole(x.hit_hours) ?? 0, watched), visits = whole(x.visits) ?? 0, pct = percentOf(x.pct), { low, high } = interval(x, pct);
    const base = { key: isoDay(d), label: `Week of ${dayWords(d)}`, tick: weekTicks[i], changes: within(d, 7) };
    if (!watched) return { ...base, value: null, none: 'unwatched', says: 'No camera watched that week.', cells: ['not watched', '', '0', ''] };
    if (pct === null) return { ...base, value: null, none: 'few', says: `${hoursOf(hit, watched)}: too few to say.`, cells: ['too few hours', '', `${hit} of ${watched}`, String(visits)] };
    return { ...base, value: pct, ...(low !== null && high !== null ? { low, high } : {}), says: `${share(pct, low, high)}. ${hoursOf(hit, watched)}, ${count(visits, 'visit')}.`, cells: [`${pct}%`, low !== null && high !== null ? rangeWords(low, high) : '', `${hit} of ${watched}`, String(visits)] };
  });

  const stat = (x: Raw, key: string): StatRow & { order: number } => {
    const watched = whole(x.watched_hours) ?? 0, hit = Math.min(whole(x.hit_hours) ?? 0, watched), pct = percentOf(x.pct), { low, high } = interval(x, pct), visits = whole(x.visits), per = x.photos_per_visit, night = percentOf(x.night_pct), last = time(x.last_seen), photos = whole(x.photos);
    const extra = [photos === null ? null : count(photos, 'photo'), typeof per === 'number' && per > 0 ? `${per >= 10 ? Math.round(per) : Math.round(per * 10) / 10} a visit` : null, night === null ? null : `${night}% at night`, last ? `last seen ${dayWords(last)}` : null].filter(Boolean).join(' · ');
    return {
      key, name: sentence(x.name, 120) ?? key, more: null, order: watched ? (pct ?? -1) : -2, extra: extra || null, visits: visits === null ? null : count(visits, 'visit'),
      share: !watched ? 'Not watched' : pct === null ? 'Too few hours' : `${pct}%`, range: low !== null && high !== null ? rangeWords(low, high) : null, seen: watched ? `${hit.toLocaleString()} of ${watched.toLocaleString()} hours` : 'no hours',
    };
  };
  const ranked = (list: (StatRow & { order: number })[]): StatRow[] => list.sort((a, b) => b.order - a.order).map(({ order: _, ...x }) => x);
  const cameraRows = rows(r.cameras).flatMap((x) => (typeof x.camera === 'string' && x.camera ? [{ x, key: x.camera }] : []));
  const cameraName = new Map(cameraRows.map(({ x, key }) => [key, sentence(x.name, 120) ?? key]));
  const spotRows = rows(r.spots).flatMap((x) => (typeof x.key === 'string' && x.key ? [{ x, key: x.key, cams: (Array.isArray(x.cameras) ? x.cameras : []).filter((c): c is string => typeof c === 'string') }] : []));

  const animal = typeof r.animal === 'string' && r.animal ? r.animal : 'deer_all', name = sentence(r.name, 60) ?? 'Any deer';
  const animals = rows(r.animals).flatMap((a): Option[] => (typeof a.key === 'string' && a.key ? [{ key: a.key, name: sentence(a.name, 60) ?? a.key }] : []));
  if (!animals.some((a) => a.key === animal)) animals.unshift({ key: animal, name });
  const watched = whole(s.watched_hours) ?? 0, hit = Math.min(whole(s.hit_hours) ?? 0, watched), nDays = whole(s.days), visits = whole(s.visits);
  return {
    animal, name, animals, span: from && to ? `${dayWords(from)} to ${dayWords(to)}` : '', watched,
    outcome: sentence(r.outcome, 120) ?? 'at least one photographed in the hour',
    sample: sentence(s.text) ?? `Seen in ${hoursOf(hit, watched)}${nDays ? ` on ${count(nDays, 'day')}` : ''}${visits === null ? '' : `, ${count(visits, 'visit')}`}.`,
    confidence: confidenceOf(s.confidence), rangeNote: sentence(r.range_note), encounters: sentence(obj(r.encounters).text),
    clock, heat, days, weeks,
    cameras: ranked(cameraRows.map(({ x, key }) => stat(x, key))),
    // a site of one camera is that camera's own row
    spots: ranked(spotRows.filter((s) => s.cams.length > 1).map(({ x, key, cams }) => {
      const row = stat(x, key), names = cams.map((c) => cameraName.get(c)).filter((c): c is string => !!c);
      return { ...row, more: names.length === cams.length && names.every((c) => row.name.includes(c)) ? null : names.join(', ') || count(cams.length, 'camera') };
    })),
    spotOptions: spotRows.filter((s) => s.cams.length > 1).map(({ x, key, cams }) => ({ key, name: sentence(x.name, 120) ?? key, cameras: cams })),
    changes: changes.map((c) => ({ when: dayWords(c.t), text: c.text })),
  };
}

/** The top of the scale: a round number over everything drawn, with a round half. */
export function scaleTop(bars: ChartBar[], least: number): number {
  const most = Math.max(least, ...bars.flatMap((b) => [b.value ?? 0, b.high ?? 0, b.usual ?? 0]));
  for (let ten = 1; ; ten *= 10) for (const k of [2, 4, 6, 8, 10]) if (k * ten >= most) return k * ten;
}
