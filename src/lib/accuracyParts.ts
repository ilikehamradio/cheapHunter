/**
 * The longer parts of "Cameras and accuracy", from the server's check of itself: each week, each camera and spot, and each
 * thing it tried. With the cleaning both lib/accuracy.ts and this use: junk is left out, never shown.
 */
import { sentence } from './deerTimes';
import { parseLocal } from './forecastServer';

export type Raw = Record<string, unknown>;
export const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
export const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);
export const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
export const share = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v <= 1 ? v : null);
export const time = (v: unknown): number | null => {
  const t = typeof v === 'string' ? parseLocal(v).getTime() : NaN;
  return Number.isNaN(t) ? null : t;
};
/** A day ("2026-12-21") or a time, as local time: a bare day alone would be read as UTC, a day early here. */
const dayTime = (v: unknown) => time(typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? `${v}T00:00:00` : v);
/** The year too, when it isn't this one. */
export const day = (t: number) => new Date(t).toLocaleDateString([], { month: 'short', day: 'numeric', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
export const clock = (t: number) => `${day(t)}, ${new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
export const pct = (p: number) => `${Math.round(100 * p)}%`;
export const n = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString()} ${x === 1 ? one : many}`;
/** So many hours, in words: "5 hours", "3 days". */
export const long = (h: number) => (h < 1 ? 'under an hour' : h < 48 ? n(Math.round(h), 'hour') : n(Math.round(h / 24), 'day'));
/** "Creek", "Creek and Ridge", "Creek, Ridge and 3 more" */
export const named = (xs: string[], most = 3) => {
  const all = xs.length > most ? [...xs.slice(0, most - 1), `${xs.length - most + 1} more`] : xs;
  return all.length < 2 ? (all[0] ?? '') : `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}`;
};

// ---------------------------------------------------------------- said against seen, by the chance it said

export type CalRow = { range: string; said: number; seen: number; saidText: string; seenText: string; count: string };
export function calRows(raw: unknown): CalRow[] {
  return rows(raw).flatMap((c) => {
    const said = share(c.said), seen = share(c.seen), k = whole(c.n), a = share(c.from), b = share(c.to);
    return said === null || seen === null || !k || a === null || b === null ? [] : [{
      range: `${Math.round(100 * a)} to ${pct(b)}`, said: 100 * said, seen: 100 * seen, saidText: pct(said), seenText: pct(seen), count: n(k, 'hour'),
    }];
  });
}

// ---------------------------------------------------------------- week by week

export type Week = { start: number; label: string; said: number; seen: number; hours: number; error: number | null; usual: number | null };
const WEEK = 7 * 86400e3;
/** Fewer weeks than this is no picture yet. */
export const WEEKS_MIN = 3;
/** The most weeks a chart shows: bars stay wide enough to tap on a small phone. */
export const WEEKS_MAX = 26;

export function weeksOf(raw: unknown): Week[] {
  const by = new Map<number, Week>();
  for (const w of rows(raw)) {
    const start = dayTime(w.start), said = share(w.said), seen = share(w.seen), hours = whole(w.hours), error = num(w.error), usual = num(w.usual_error);
    if (start === null || said === null || seen === null || !hours) continue;
    const both = error !== null && usual !== null && error >= 0 && usual >= 0;
    by.set(start, { start, label: day(start), said, seen, hours, error: both ? error : null, usual: both ? usual : null });
  }
  return [...by.values()].sort((a, b) => a.start - b.start);
}

export type Change = { t: number; date: string; text: string };
export const changesOf = (raw: unknown): Change[] =>
  rows(raw)
    .flatMap((c) => {
      const t = dayTime(c.date), text = sentence(c.text, 160);
      return t === null || !text ? [] : [{ t, date: day(t), text }];
    })
    .sort((a, b) => a.t - b.t);

/** Each week in its place in time: a week nobody watched stays an empty place, never a zero. */
export type Slot = { at: number; week: Week; changes: Change[] };
export function slotsOf(all: Week[], changes: Change[] = [], most = WEEKS_MAX): { count: number; slots: Slot[]; loose: { at: number; changes: Change[] }[] } {
  if (!all.length) return { count: 0, slots: [], loose: [] };
  const last = all[all.length - 1].start;
  const back = (t: number) => Math.round((t - last) / WEEK);
  const kept = all.filter((w) => back(w.start) > -most);
  const first = back(kept[0].start), slots: Slot[] = [];
  for (const week of kept) if (slots[slots.length - 1]?.at !== back(week.start) - first) slots.push({ at: back(week.start) - first, week, changes: [] });
  const count = 1 - first, loose = new Map<number, Change[]>();
  for (const c of changes) {
    // a few hours' slack: a clock change in between makes a week an hour short
    const at = Math.floor((c.t - last + 7200e3) / WEEK) - first;
    if (at < 0 || at >= count) continue;
    const s = slots.find((x) => x.at === at);
    if (s) s.changes.push(c);
    else loose.set(at, [...(loose.get(at) ?? []), c]);
  }
  return { count, slots, loose: [...loose].map(([at, cs]) => ({ at, changes: cs })) };
}

/** The newest weeks in one line, each week counting by its hours. */
export function weeksLine(ws: Week[]): string {
  const last = ws.slice(-4), hours = last.reduce((a, w) => a + w.hours, 0);
  const mean = (f: (w: Week) => number) => last.reduce((a, w) => a + f(w) * w.hours, 0) / hours;
  return hours ? `The last ${n(last.length, 'week')} checked: it said ${pct(mean((w) => w.said))} an hour, and ${pct(mean((w) => w.seen))} of ${n(hours, 'hour')} had a visit.` : '';
}
/** How many weeks it beat plainly guessing the season's average. */
export function beatLine(ws: Week[]): string | null {
  const x = ws.filter((w) => w.error !== null && w.usual !== null);
  return x.length ? `It was closer than the season’s average in ${x.filter((w) => w.error! < w.usual!).length} of ${n(x.length, 'week')}.` : null;
}

// ---------------------------------------------------------------- each camera, each spot

export type PlaceTone = 'ok' | 'more' | 'less' | 'unknown';
export type Place = {
  key: string; name: string; hours: string; tone: PlaceTone; words: string; said: number; seen: number; low: number | null; high: number | null; error: number | null; usual: number | null;
  /** How many cameras (a spot) */
  cameras: number;
};
const PLACE_WORDS: Record<PlaceTone, string> = { ok: 'As it said', more: 'More often than it said', less: 'Less often than it said', unknown: 'Too few hours to tell' };

export function placesOf(raw: unknown): Place[] {
  const order: PlaceTone[] = ['more', 'less', 'ok', 'unknown'];
  return rows(raw)
    .flatMap((p) => {
      const key = sentence(p.camera ?? p.key, 200), said = share(p.said), seen = share(p.seen), k = whole(p.hours);
      if (!key || said === null || seen === null || !k) return [];
      let low = share(p.low), high = share(p.high);
      if (low === null || high === null || low > high || low > seen + 0.015 || high < seen - 0.015) low = high = null;
      // the server's bounds stop at 1 and 99%, what was seen doesn't (never in 600 hours): the range takes it in
      else [low, high] = [Math.min(low, seen), Math.max(high, seen)];
      // in the whole percents shown: never "less often than it said" over the same two numbers
      const r = (x: number) => Math.round(100 * x);
      const tone: PlaceTone = low === null || high === null ? 'unknown' : r(said) < r(low) ? 'more' : r(said) > r(high) ? 'less' : 'ok';
      return [{ key, name: sentence(p.name, 120) ?? key, hours: n(k, 'hour'), k, tone, words: PLACE_WORDS[tone], said, seen, low, high, error: num(p.error), usual: num(p.usual_error), cameras: Array.isArray(p.cameras) ? p.cameras.length : 1 }];
    })
    .sort((a, b) => order.indexOf(a.tone) - order.indexOf(b.tone) || b.k - a.k)
    .map(({ k: _, ...p }) => p);
}
/** The verdict over a list of cameras or spots. */
export function placesLine(ps: Place[], one: string): string {
  const known = ps.filter((p) => p.tone !== 'unknown'), off = (t: PlaceTone) => named(known.filter((p) => p.tone === t).map((p) => p.name));
  if (!known.length) return `Too few hours yet to tell ${one} from ${one}.`;
  const ok = known.filter((p) => p.tone === 'ok').length, more = off('more'), less = off('less');
  const head = !ok ? '' : known.length === 1 && ok ? `It did as it said at ${known[0].name}.` : ok === known.length ? `It did as it said at all ${n(ok, one)}.` : `It did as it said at ${ok} of ${n(known.length, one)}.`;
  return [head, more && `More visits than it said at ${more}.`, less && `Fewer visits than it said at ${less}.`].filter(Boolean).join(' ');
}

// ---------------------------------------------------------------- what was tried

export type FactorVerdict = 'helps' | 'no_help' | 'unclear' | 'no_data';
export type Factor = { key: string; name: string; verdict: FactorVerdict; word: string; inUse: boolean; much: string | null; weeks: string | null; text: string | null };
const FACTOR_WORDS: Record<FactorVerdict, string> = { helps: 'Helps', no_help: 'Doesn’t help', unclear: 'Not clear', no_data: 'No data yet' };
const VERDICTS = Object.keys(FACTOR_WORDS) as FactorVerdict[];

export function factorsOf(raw: unknown): Factor[] {
  return rows(raw)
    .flatMap((f) => {
      const name = sentence(f.name, 60), key = sentence(f.key, 60) ?? name;
      if (!name || !key) return [];
      const verdict = VERDICTS.find((v) => v === f.verdict) ?? 'unclear', c = num(f.change_pct), better = whole(f.better_weeks), weeks = whole(f.weeks);
      const size = c === null ? 0 : Math.round(10 * Math.abs(c)) / 10;
      const much = verdict === 'no_data' || c === null ? null : size === 0 ? 'no change in error' : `${size}% ${c < 0 ? 'less' : 'more'} error with it`;
      const text = sentence(f.text), of = weeks && better !== null && better <= weeks ? `${better} of ${weeks}` : null;
      return [{ key, name, verdict, word: FACTOR_WORDS[verdict], inUse: f.in_use === true, much, c: c ?? 0, weeks: of && !text?.includes(of) ? of : null, text }];
    })
    .sort((a, b) => VERDICTS.indexOf(a.verdict) - VERDICTS.indexOf(b.verdict) || a.c - b.c)
    .map(({ c: _, ...f }) => f);
}
const small = (s: string) => (/^\p{Lu}\p{Ll}/u.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** The verdict first: what helps, and what was tried and doesn't. */
export function factorsLine(fs: Factor[]): string {
  const of = (v: FactorVerdict) => named(fs.filter((f) => f.verdict === v).map((f) => small(f.name)), 6);
  const helps = of('helps'), no = of('no_help');
  return [helps ? `What helps: ${helps}.` : 'Nothing tried has clearly helped yet.', no && `No help so far: ${no}.`].filter(Boolean).join(' ');
}
/** Which weather it was tried with: the forecast of that time, or what was measured after. */
export function weatherLine(raw: unknown): string | null {
  const w = obj(raw), a = whole(w.as_forecast_hours), b = whole(w.as_recorded_hours);
  if (a === null || b === null || !(a + b)) return null;
  if (!b) return `Weather was tested as it was forecast at the time, over ${n(a, 'hour')}.`;
  return `Weather was tested ${a ? `as it was forecast at the time for ${n(a, 'hour')}, and ` : ''}as measured afterward for ${n(b, 'hour')}. A real forecast is a little less sure than that.`;
}
