/**
 * "Hour by hour" (Forecast): the chance of the animal on camera in each hour of a day with its likely range, beside how often that
 * hour usually has one; the "being recalibrated" banner; and how fresh each property's photos are. The server's fields become
 * words and numbers ready to show. Junk is left out, never shown; an older server sends none of it.
 */
import { sentence } from './deerTimes';
import { localIso, parseLocal } from './forecastServer';

export type Raw = Record<string, unknown>;
export const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {});
export const rows = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && !Array.isArray(x)) : []);
export const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
/** 0..100, rounded */
export const percentOf = (v: unknown): number | null => (typeof v === 'number' && v >= 0 && v <= 100 ? Math.round(v) : null);
export const time = (v: unknown): Date | null => {
  const d = typeof v === 'string' ? parseLocal(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
};
export const isoDay = (d: Date) => localIso(d).slice(0, 10);
export const count = (x: number, one: string, many = `${one}s`) => `${x.toLocaleString()} ${x === 1 ? one : many}`;
/** The year too, when it isn't this one. */
export const dayWords = (d: Date) => d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
const clock = (d: Date) => `${dayWords(d)}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;

const half = (h: number) => (h % 24 < 12 ? 'AM' : 'PM');
/** "6–7 AM", "11 AM–12 PM" */
export const hourSpan = (h: number) => `${h % 12 || 12}${half(h) === half(h + 1) ? '' : ` ${half(h)}`}–${(h + 1) % 12 || 12} ${half(h + 1)}`;
/** Under the bars: "12a", "6a", "12p", "6p" */
export const hourTick = (h: number) => (h % 6 ? undefined : `${h % 12 || 12}${h < 12 ? 'a' : 'p'}`);

/** An estimate never says never, or always. */
const chance = (p: number) => (p <= 0 ? 'under 1%' : p >= 100 ? 'over 99%' : `${p}%`);
export const rangeWords = (lo: number, hi: number) => (lo === hi ? chance(lo) : hi >= 100 ? `${lo}% or more` : `${lo} to ${hi}%`);

export type Confidence = { level: 'good' | 'fair' | 'limited'; label: string };
export function confidenceOf(v: unknown): Confidence | null {
  return v === 'good' || v === 'fair' || v === 'limited' ? { level: v, label: `${v.charAt(0).toUpperCase()}${v.slice(1)} confidence` } : null;
}

// ---------------------------------------------------------------- the chance in each hour

export type HourChance = { hour: number; span: string; pct: number; low: number; high: number; usual: number | null; range: string; estimate: string; usualText: string };
export type HourDay = { date: string; label: string; hours: HourChance[]; /** "Highest at 6–7 AM: likely 8 to 21%" */ top: string };
export type Hourly = {
  days: HourDay[];
  outcome: string;
  /** false: simply how often lately, not a prediction */
  model: boolean;
  source: string;
  confidence: Confidence | null;
  why: string[];
  usual: string | null;
  /** "Current camera history": "10 days", "Conditions": "Changed recently" */
  facts: [string, string][];
  held: string | null;
  note: string | null;
};

/** null: an older server, or nothing to say. A note alone: why there are no hours. Hours already over are left out. */
export function hourlyOf(raw: unknown, note: unknown, now: Date): Hourly | null {
  const r = obj(raw), from = new Date(now);
  from.setMinutes(0, 0, 0);
  const today = isoDay(now), by = new Map<string, Map<number, HourChance>>();
  for (const x of rows(r.hours)) {
    const t = time(x.ts), pct = percentOf(x.pct), lo = percentOf(x.low), hi = percentOf(x.high), usual = percentOf(x.usual);
    if (!t || t < from || pct === null || lo === null || hi === null || lo > hi) continue;
    const low = Math.min(lo, pct), high = Math.max(hi, pct); // each rounded on its own
    const date = isoDay(t), hour = t.getHours(), day = by.get(date) ?? new Map<number, HourChance>();
    by.set(date, day);
    if (!day.has(hour)) day.set(hour, { hour, span: hourSpan(hour), pct, low, high, usual, range: rangeWords(low, high), estimate: chance(pct), usualText: usual === null ? 'not known' : chance(usual) });
  }
  const days = [...by].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, m]): HourDay => {
    const hours = [...m.values()].sort((a, b) => a.hour - b.hour), best = hours.reduce((a, b) => (b.pct > a.pct ? b : a));
    const long = parseLocal(date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
    return { date, label: date === today ? `Today · ${long}` : long, hours, top: `Highest at ${best.span}: likely ${best.range}` };
  });
  const why = sentence(note);
  if (!days.length && !why) return null;
  const model = r.source === 'model', n = whole(r.usual_days), current = whole(r.current_days), h = obj(r.held), held = whole(h.held), of = whole(h.of);
  return {
    days, model, note: days.length ? null : why,
    outcome: sentence(r.outcome, 120) ?? 'at least one on camera in the hour',
    source: sentence(r.source_text) ?? (model ? 'From the forecast model.' : 'From your history, not a prediction.'),
    confidence: confidenceOf(r.confidence),
    why: (Array.isArray(r.confidence_why) ? r.confidence_why : []).map((x) => sentence(x, 200)).filter((x): x is string => !!x).slice(0, 6),
    usual: days.some((d) => d.hours.some((x) => x.usual !== null)) ? 'Usual is how often that hour had one all season.' : null,
    facts: [
      ...(n ? [['Season’s history', count(n, 'day')] as [string, string]] : []), ...(current !== null ? [['Current camera history', count(current, 'day')] as [string, string]] : []),
      ...(typeof r.changed === 'boolean' ? [['Conditions', r.changed ? 'Changed recently' : 'Steady'] as [string, string]] : []),
    ],
    held: held !== null && of && held <= of ? `What happened landed in the likely range ${held} of ${count(of, 'time')} (each 4 hours of the day, in past weeks).` : null,
  };
}

/** The block for the animal: at one property of several, or for the cameras picked. A skipped animal still has its reason. */
export function hourlyFor(fc: unknown, animal: string, propertyId: number | undefined, now: Date): Hourly | null {
  const f = obj(fc), base = propertyId === undefined ? f : rows(f.properties).find((p) => p.property_id === propertyId);
  const a = obj(obj(base?.animals)[animal]), skipped = obj(obj(base?.skipped)[animal]);
  return hourlyOf(a.hourly, a.hourly_note ?? skipped.hourly_note, now);
}

// ---------------------------------------------------------------- after a change, and how fresh the photos are

export type Recalibrating = { text: string; progress: string | null };
/** null: nothing changed lately, or an older server. */
export function recalibratingOf(fc: unknown): Recalibrating | null {
  const r = obj(obj(fc).recalibrating), text = sentence(r.text, 400), days = whole(r.days_in), need = whole(r.days_needed), until = time(r.until);
  if (!text) return null;
  return { text, progress: days !== null && need ? `Day ${Math.min(Math.max(days, 1), need)} of ${need}${until ? `, until about ${dayWords(until)}` : ''}.` : null };
}

export type Fresh = { id: number; name: string; lines: string[] };
/** A row for each property, the one picked only when one is; []: a share key or an older server. */
export function freshnessOf(fc: unknown, propertyId?: number): Fresh[] {
  return rows(obj(fc).freshness).flatMap((x) => {
    const id = whole(x.property_id), all = whole(x.cameras), on = whole(x.running), seen = percentOf(x.watched_7d_pct), photo = time(x.last_photo), got = time(x.last_received);
    if (id === null || (propertyId !== undefined && id !== propertyId)) return [];
    const first = [all === null || on === null ? null : all ? `${Math.min(on, all)} of ${count(all, 'camera')} running` : 'No cameras yet', all && seen !== null ? `watched ${seen}% of the last 7 days` : null];
    const then = [photo ? `Last photo ${clock(photo)}` : all ? 'No photos yet' : null, got ? `last received ${clock(got)}` : null];
    const lines = [first, then].map((l) => l.filter(Boolean).join(' · ')).filter(Boolean);
    return [{ id, name: sentence(x.property, 120) ?? 'Property', lines: lines.length ? lines : [sentence(x.text)].filter((t): t is string => !!t) }];
  }).filter((f) => f.lines.length);
}

/** The server has the activity charts: it came with the newer camera events or the freshness. */
export const chartsSupported = (fc: unknown): boolean => Array.isArray(obj(fc).event_kinds) || Array.isArray(obj(fc).freshness);
