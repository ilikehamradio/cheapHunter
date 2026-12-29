/**
 * The "Moon and weather" card: how often the animal came with the moon and weather each way, as the server counted it
 * from the owner's own photos, against the usual for the same hours of the day. It looks back; it predicts nothing.
 */
import { noun, sentence } from './deerTimes';
import { parseLocal } from './forecastServer';

export type ConditionRow = {
  value: string;
  label: string;
  /** "+30%", "−20%" or "usual", against the same hours of the day */
  change: string;
  /** "31 of 181 hours" */
  count: string;
  /** "42% in daylight" (the moon's phase only) */
  daylight: string | null;
  /** The bar, from the middle: where it starts and how wide, in % of the track */
  left: number;
  width: number;
  up: boolean;
  /** More than luck explains */
  clear: boolean;
};
export type ConditionGroup = { factor: string; title: string; rows: ConditionRow[] };
export type Conditions = { lead: string; since: string; groups: ConditionGroup[] };

const TITLES: Record<string, string> = { moonpos: 'Where the moon is', moon: 'Moon phase', temp: 'Temperature', sky: 'Sky', wind: 'Wind' };
const LABELS: Record<string, Record<string, string>> = {
  moonpos: { Overhead: 'Overhead', Underfoot: 'Underfoot', 'Rising or setting': 'Rising or setting', 'In between': 'Other hours' },
  moon: { New: 'New moon', Waxing: 'Waxing', Full: 'Full moon', Waning: 'Waning' },
};
/** For the sentence on top: "with the moon overhead" */
const WHEN: Record<string, (v: string) => string> = {
  moonpos: (v) => (v === 'Rising or setting' ? 'around moonrise and moonset' : v === 'In between' ? 'away from the moon’s times' : `with the moon ${v.toLowerCase()}`),
  moon: (v) => `on a ${v.toLowerCase()} moon`,
  temp: (v) => (/^\d+s$/.test(v) ? `in the ${v}` : /^Below/.test(v) ? v.toLowerCase().replace('°f', '°F') : `at ${v}`),
  sky: (v) => ({ Rain: 'in rain', Snow: 'in snow' })[v] ?? `under ${/^clear$/i.test(v) ? 'a clear' : `a ${v.toLowerCase()}`} sky`,
  wind: (v) => `with wind ${v.toLowerCase()}`,
};
const whole = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null);
const day = (v: unknown) => {
  const d = typeof v === 'string' ? parseLocal(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString([], { month: 'short', day: 'numeric' }) : null;
};
const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** null: not sent (an older server, too few visits) or nothing in it that makes sense. */
export function conditionsOf(raw: unknown, name?: string): Conditions | null {
  const r = raw as { from?: unknown; through?: unknown; factors?: unknown } | null;
  if (!r || typeof r !== 'object' || !Array.isArray(r.factors)) return null;
  const groups: ConditionGroup[] = [];
  const more: string[] = [], less: string[] = [];
  for (const f of r.factors as ({ factor?: unknown; levels?: unknown } | null)[]) {
    const factor = typeof f?.factor === 'string' && Object.hasOwn(TITLES, f.factor) ? f.factor : null;
    if (!factor || !Array.isArray(f!.levels)) continue;
    const rows: ConditionRow[] = [];
    for (const l of f!.levels as (Record<string, unknown> | null)[]) {
      const value = sentence(l?.value, 40), hits = whole(l?.hits), hours = whole(l?.hours), ratio = l?.ratio, lit = whole(l?.daylight_hits);
      if (!value || hits === null || !hours || hits > hours || typeof ratio !== 'number' || !(ratio >= 0 && ratio < 100)) continue;
      const pct = Math.round((ratio - 1) * 10) * 10, off = Math.min(1, Math.abs(ratio - 1)) * 50;
      const clear = l!.clear === true;
      if (clear) (ratio > 1 ? more : less).push(WHEN[factor](value));
      rows.push({
        value, label: LABELS[factor]?.[value] ?? value, clear, up: ratio >= 1, left: ratio >= 1 ? 50 : 50 - off, width: off,
        change: pct > 0 ? `+${pct}%` : pct < 0 ? `\u2212${-pct}%` : 'usual', count: `${hits} of ${hours} hours`,
        daylight: factor === 'moon' && hits >= 10 && lit !== null && lit <= hits ? `${Math.round((100 * lit) / hits)}% of visits in daylight` : null,
      });
    }
    if (rows.length > 1) groups.push({ factor, title: TITLES[factor], rows });
  }
  if (!groups.length) return null;
  const who = noun(name), They = who === 'deer' ? 'Deer' : `${/^[aeiou]/.test(who) ? 'An' : 'A'} ${who}`;
  const parts = [more.length ? `more often ${list(more)}` : '', less.length ? `less often ${list(less)}` : ''].filter(Boolean);
  const from = day(r.from), to = day(r.through);
  return {
    lead: parts.length ? `${They} came clearly ${parts.join(', and ')}.` : 'Nothing stands out clearly yet: the differences below could be luck.',
    since: from && to ? `Your photos from ${from} to ${to}.` : 'Your photos so far.', groups,
  };
}
