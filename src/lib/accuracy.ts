/**
 * "Cameras and accuracy" and the "Chance for a day" card: the server's coverage (when each camera ran), its check of its own
 * forecast, and the chance of a visit in a day, as words and positions the screens can show. Junk is left out, never shown.
 */
import { noun, sentence } from './deerTimes';
import { parseLocal, type VisitKind } from './forecastServer';
import { VISIT_KINDS } from './visitLog';
import {
  calRows, changesOf, clock, day, factorsOf, long, n, named, num, obj, pct, placesOf, rows, share, time, weatherLine, weeksOf, whole, type CalRow, type Change, type Factor, type Place, type Raw, type Week,
} from './accuracyParts';

export type { CalRow } from './accuracyParts';

const hour = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric' });

// ---------------------------------------------------------------- the chance for a day

export type DayRow = {
  id: 'daylight' | 'all_day';
  label: string;
  pct: number;
  range: string;
  /** "Seen: 10 of the last 21 days a camera ran" */
  seen: string;
  property: string | null;
  /** How the same way of working did on days already known */
  check: string | null;
};
export type DayChance = { rows: DayRow[]; note: string | null };

/** null: an older server, or nothing to say. */
export function dayChanceOf(raw: unknown, note?: unknown): DayChance | null {
  const r = obj(raw);
  const out: DayRow[] = [];
  for (const [id, label] of [['daylight', 'At least one visit during shooting light'], ['all_day', 'At least one visit in 24 hours']] as const) {
    const x = obj(r[id]);
    const p = whole(x.pct), lo = whole(x.low), hi = whole(x.high), hits = whole(x.hits), days = whole(x.days);
    if (p === null || lo === null || hi === null || hits === null || !days || p > 100 || hi > 100 || lo > p || hi < p || hits > days) continue;
    const c = obj(x.check), said = share(c.said), seen = share(c.seen), tested = whole(c.tested_days);
    out.push({
      id, label, pct: p, range: lo === hi ? `likely ${lo}%` : `likely ${lo} to ${hi}%`, seen: `Observed on ${hits} of the last ${n(days, 'day')} with full coverage`, property: sentence(x.property, 80),
      check: tested && said !== null && seen !== null ? `${label}: on ${n(tested, 'past day')} it said ${pct(said)} on average, and ${pct(seen)} had a visit.` : null,
    });
  }
  const why = sentence(note);
  return out.length || why ? { rows: out, note: out.length ? null : why } : null;
}

/** "A camera was moved … on Dec 20. …", as sent; null: nothing changed lately. */
export const setupChangedNote = (v: unknown): string | null => sentence(obj(v).text);

// ---------------------------------------------------------------- when each camera ran

export type Tone = 'ok' | 'wait' | 'off';
export type Bar = { left: number; width: number; off: boolean };
export type Mark = { left: number; label: string };
export type Gap = { label: string; why: string; off: boolean; start: number };
export type Coverage = {
  cameras: {
    camera: string; name: string; state: string; tone: Tone; text: string; covered: string | null; /** The timeline in words, for a screen reader */ said: string; bars: Bar[]; gaps: Gap[]; marks: Mark[];
    facts: [string, string][]; events: string[];
    /** The rest of its numbers, folded (a server that sends how reliable it is); [] otherwise */
    more: [string, string][];
    /** What came in, newest first: "Dec 20, 8:00 AM", "212 photos from a card", "taken Dec 1 to Dec 19" */
    imports: { when: string; text: string; span: string | null }[];
    /** Silent, and nobody has said why */
    asks: boolean;
    /** Logged as stopped or taken down, or as out of touch: "Running again" is the likely next thing */
    down: boolean;
    /** Where "it stopped" most likely was: its last photo, when it's silent now */
    stoppedAt: Date | null;
    propertyId: number | null;
  }[];
  properties: { id: number; name: string; covered: string | null; bars: Bar[]; marks: Mark[]; text: string }[];
  feeders: { id: number; when: string; text: string }[];
  /** Observation sites: cameras that watch the same spot are one. null: an older server */
  spots: { key: string; name: string; propertyId: number | null; cameras: string[]; tone: Tone; state: string; text: string; covered: string | null; bars: Bar[]; marks: Mark[]; watched: string; fresh: string }[] | null;
  /** Moves, outages and feeder changes, for the marks on the weekly chart */
  changes: Change[];
  ticks: { left: number; label: string }[];
  /** The timeline in words: "Sep 19 to Dec 30" */
  span: string;
};
const STATES: Record<string, [string, Tone]> = {
  running: ['Running', 'ok'], waiting: ['Card not in yet', 'wait'], quiet: ['Silent', 'wait'], off: ['Stopped', 'off'], removed: ['Taken down', 'off'], none: ['No photos yet', 'wait'], signal: ['No signal', 'wait'],
};
const EVENT_WORDS: Partial<Record<VisitKind, string>> = { off: 'Stopped', on: 'Running again', removed: 'Taken down', moved: 'Moved or re-aimed', installed: 'Put up', awaiting: 'Card still in it', signal: 'Lost its signal', feeder: 'Feeder fixed or serviced' };
const WHY: Record<string, string> = { off: 'Off, as you logged', card: 'Not known: its card isn’t in yet', signal: 'Not known: it had no signal' };

/** How a camera's photos get here, in words. */
function arrives(delivery: unknown, delay: number | null, most: number | null): string | null {
  const up = (h: number) => long(Math.ceil(h));
  if (delivery === 'live') return delay === null ? 'Live' : `Live: usually within ${up(Math.max(1, delay))}${most !== null && Math.ceil(most) > Math.ceil(Math.max(1, delay)) ? `, almost always within ${up(most)}` : ''}`;
  if (delivery === 'late' || delivery === 'batches') return `${delivery === 'late' ? 'Late' : 'In batches'}${delay === null ? '' : `: usually ${long(delay)} after they’re taken`}`;
  return delivery === 'unknown' ? 'Not known yet' : null;
}

export function coverageOf(raw: unknown): Coverage | null {
  const r = obj(raw), from = time(r.from), to = time(r.to);
  if (!Array.isArray(r.cameras)) return null;
  const a = from ?? to ?? 0, len = Math.max(1, (to ?? a) - a);
  const at = (t: number) => Math.max(0, Math.min(100, (100 * (t - a)) / len));
  const bars = (x: Raw): Bar[] => [...rows(x.segments).map((s) => ({ s, off: false })), ...rows(x.gaps).filter((g) => g.why === 'off').map((s) => ({ s, off: true }))].flatMap(({ s, off }) => {
    const b = time(s.start), e = time(s.end);
    return b === null || e === null || e <= b ? [] : [{ left: at(b), width: Math.max(0.4, at(e) - at(b)), off }];
  });
  const covered = (x: Raw) => (whole(x.covered_pct) === null ? null : `${Math.min(100, whole(x.covered_pct)!)}%`);
  const cameras = rows(r.cameras).flatMap((c) => {
    const id = typeof c.camera === 'string' && c.camera ? c.camera : null;
    if (!id) return [];
    const [state, tone] = STATES[String(c.state)] ?? ['Not known', 'wait'];
    const last = time(c.last_photo), first = time(c.first_photo), got = time(c.last_received), photos = whole(c.photos) ?? 0, hours = whole(c.hours) ?? 0, seen = whole(c.animal_hours);
    const evs = rows(c.events).flatMap((e) => {
      const t = time(e.ts), w = EVENT_WORDS[String(e.kind) as VisitKind];
      return t === null || !w ? [] : [{ t, w }];
    });
    const gaps = rows(c.gaps).flatMap((g) => {
      const b = time(g.start), e = time(g.end), h = num(g.hours);
      if (b === null || e === null || !h) return [];
      return [{ start: b, off: g.why === 'off', label: `${day(b)} to ${to !== null && e >= to ? 'now' : day(e)} (${long(h)})`, why: WHY[String(g.why)] ?? 'Not known: off, or nothing came by' }];
    });
    const state0 = String(c.state), silent = ['waiting', 'quiet', 'signal'].includes(state0), lastKind = [...evs].sort((x, y) => x.t - y.t).pop()?.w;
    const rel = c.reliability && typeof c.reliability === 'object' ? obj(c.reliability) : null;
    const basic: [string, string][] = [
      ['First photo', first === null ? 'None yet' : clock(first)], ['Last photo', last === null ? 'None yet' : clock(last)], ['Last received', got === null ? 'None yet' : clock(got)],
      ['Photos', photos.toLocaleString()], ['Hours it ran', hours.toLocaleString()],
      ...(seen !== null && hours ? [['Hours with an animal', `${seen.toLocaleString()} (${pct(Math.min(1, seen / hours))})`] as [string, string]] : []),
    ];
    const imported = (x: unknown) => {
      const i = obj(x), t = time(i.at), k = whole(i.photos), a = time(i.first), b = time(i.last);
      const text = sentence(i.text, 160) ?? (k === null ? null : n(k, 'photo'));
      return t === null || !text ? [] : [{ when: clock(t), text, span: a === null || b === null || b < a ? null : day(a) === day(b) ? `taken ${day(a)}` : `taken ${day(a)} to ${day(b)}` }];
    };
    const main: [string, string][] = [], more: [string, string][] = [];
    if (rel) {
      const put = (to: [string, string][], label: string, x: string | null) => { if (x !== null) to.push([label, x]); };
      const outages = whole(rel.outages), longest = num(rel.longest_gap_hours), perDay = num(rel.photos_per_day), month = whole(rel.last_30d_pct), off = whole(rel.off_hours), dark = whole(rel.unknown_hours);
      put(main, 'Last photo', last === null ? 'None yet' : clock(last));
      put(main, 'Time it ran', covered(c) === null ? null : `${covered(c)}${first === null ? '' : ` since ${day(first)}`}`);
      put(main, 'Last 30 days', month === null || month > 100 ? null : `${month}%`);
      put(main, 'Gaps', outages === null ? null : outages ? `${outages.toLocaleString()}${longest ? `, the longest ${long(longest)}` : ''}` : 'None');
      put(main, 'Photos a day', perDay === null || perDay < 0 ? null : perDay > 0 && perDay < 1 ? 'fewer than 1' : `about ${Math.round(perDay).toLocaleString()}`);
      put(main, 'How photos arrive', arrives(c.delivery, num(rel.delay_hours), num(rel.delay_p90_hours)));
      const li = imported(c.last_import)[0];
      put(main, 'Last import', li ? `${li.text}, ${li.when}` : null);
      more.push(...basic.filter(([k]) => k !== 'Last photo'));
      put(more, 'Hours off, as logged', off === null ? null : off.toLocaleString());
      put(more, 'Hours not known', dark === null ? null : dark.toLocaleString());
    }
    return [{
      camera: id, name: sentence(c.name, 120) ?? id, state, tone, text: sentence(c.state_text) ?? '', covered: covered(c), said: first === null ? 'No photos yet' : `Since ${day(first)}: ran ${covered(c) ?? 'an unknown part'} of the time`, bars: bars(c), gaps, stoppedAt: silent && last !== null ? new Date(last) : null,
      propertyId: whole(c.property_id), marks: evs.map((e) => ({ left: at(e.t), label: `${e.w}, ${day(e.t)}` })), events: [...evs].reverse().map((e) => `${e.w}: ${clock(e.t)}`),
      facts: rel ? main : basic, more, imports: rows(c.imports).slice(0, 10).flatMap(imported),
      asks: (state0 === 'waiting' || state0 === 'quiet') && lastKind !== EVENT_WORDS.awaiting, down: ['off', 'removed', 'signal'].includes(state0),
    }];
  });
  const feeders = rows(r.feeders).flatMap((f) => {
    const id = whole(f.property_id), t = time(f.changed_at), times = Array.isArray(f.times) ? f.times.filter((x): x is string => typeof x === 'string' && /^\d\d:\d\d$/.test(x)) : [];
    if (id === null) return [];
    const say = times.map((x) => parseLocal(`2026-01-01T${x}:00`).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })).join(', ');
    return [{ id, t, when: t !== null ? clock(t) : f.changed_at === '' ? 'Before that' : 'Now', text: f.enabled === true ? `On${say ? `: ${say}` : ''}` : 'Off' }];
  });
  const properties = rows(r.properties).flatMap((p) => {
    const id = whole(p.property_id), hours = whole(p.hours) ?? 0, bridged = whole(p.bridged_hours) ?? 0;
    if (id === null) return [];
    return [{
      id, name: sentence(p.name, 120) ?? 'Property', covered: covered(p), bars: bars(p), marks: feeders.filter((f) => f.id === id && f.t !== null).map((f) => ({ left: at(f.t!), label: `Feeder ${f.text}, ${f.when}` })),
      text: `Watched ${hours.toLocaleString()} hours${bridged ? `, ${bridged.toLocaleString()} of them only by another camera while the busiest one was silent` : ''}.`,
    }];
  });
  const nameOf = new Map(cameras.map((c) => [c.camera, c]));
  const spots = !Array.isArray(r.spots) ? null : rows(r.spots).flatMap((p) => {
    const key = sentence(p.key, 400), ids = Array.isArray(p.cameras) ? p.cameras.filter((x): x is string => typeof x === 'string' && !!x) : [];
    if (!key || !ids.length) return [];
    const [state, tone] = STATES[String(p.state)] ?? ['Not known', 'wait'], hours = whole(p.hours) ?? 0, bridged = whole(p.bridged_hours) ?? 0, last = time(p.last_photo), got = time(p.last_received);
    const names = ids.map((x) => nameOf.get(x)?.name ?? x);
    return [{
      key, name: sentence(p.name, 160) ?? named(names), propertyId: whole(p.property_id), cameras: names, state, tone, text: sentence(p.state_text) ?? '', covered: covered(p), bars: bars(p), marks: ids.flatMap((x) => nameOf.get(x)?.marks ?? []),
      watched: `Watched ${n(hours, 'hour')}${covered(p) ? `, ${covered(p)} of the time` : ''}.${bridged ? ` For ${n(bridged, 'hour')} of them, one camera covered while another was silent.` : ''}`,
      fresh: last === null ? 'No photos yet.' : `Newest photo ${clock(last)}${got === null ? '' : `, received ${clock(got)}`}.`,
    }];
  });
  const ticks: Coverage['ticks'] = [];
  if (from !== null && to !== null) for (const k of [0, 1 / 3, 2 / 3, 1]) ticks.push({ left: 100 * k, label: k === 1 ? 'now' : len < 4 * 86400e3 ? `${day(from + k * len)}, ${hour(from + k * len)}` : day(from + k * len) });
  if (len < 4 * 86400e3) ticks.splice(1, 2); // the longer words of a short span: only its two ends
  return { cameras, properties, feeders: feeders.map(({ id, when, text }) => ({ id, when, text })), spots, changes: changesOf(r.changes), ticks, span: from !== null && to !== null ? `${day(from)} to ${day(to)}` : '' };
}

// ---------------------------------------------------------------- how good the forecast is

export type Check = {
  key: string;
  name: string;
  verdict: string;
  tone: 'good' | 'even' | 'none';
  /** Why no hourly % is shown, as sent */
  why: string | null;
  /** The last weeks were well off what was said */
  lately: string | null;
  against: { label: string; error: string; diff: string; own: boolean }[];
  calibration: CalRow[];
  kept: { text: string; day: string | null; calibration: CalRow[]; enough: boolean };
  days: string[];
  details: [string, string][];
  /** In a few words, for the top of the screen */
  short: string;
  /** Said when what it says and what happens have come apart */
  drift: string | null;
  /** It holds up lately, or it's too soon to say: quieter */
  steady: string | null;
  adapted: string | null;
  weekly: Week[];
  issuedWeekly: Week[];
  cameras: Place[];
  spots: Place[];
  factors: Factor[];
  weather: string | null;
  /** What the score is about, and how the other way of asking does */
  presence: { text: string; calibration: CalRow[] } | null;
};
const FEATS: Record<string, string> = {
  block: 'time of day', light: 'light', temp: 'temperature', moonpos: 'where the moon is', moon: 'moon phase', since: 'time since people were there', prop: 'property', rut: 'the rut', opener: 'the season opener',
};

/** Every animal's check, "Any deer" first; [] when there's none yet. null: not an answer. */
export function checksOf(raw: unknown): Check[] | null {
  const r = obj(raw);
  if (!r.animals || typeof r.animals !== 'object') return null;
  const minDays = whole(r.issued_min_days) ?? 7;
  const out = Object.entries(obj(r.animals)).map(([key, v]): Check => {
    const a = obj(v), name = sentence(a.name, 60) ?? key, h = obj(a.honest), s = obj(a.scores), base = obj(a.baselines), m = obj(a.model), rec = obj(a.recent), k = obj(a.issued), who = noun(name);
    const skill = num(h.bss), low = num(h.low), high = num(h.high), own = num(h.brier) ?? num(s.brier), weeks = whole(h.weeks) ?? whole(a.weeks) ?? 0;
    const season = num(base.season);
    const better = skill === null ? '' : `${Math.abs(Math.round(100 * skill))}%`;
    const tone = skill === null ? 'none' : skill > 0 && low !== null && low > 0 ? 'good' : 'even';
    const verdict = skill === null ? 'Not checked yet: it takes a few weeks of photos.'
      : tone === 'good' ? `Better than the season’s average: ${better} less error over ${n(weeks, 'week')} of your photos.`
      : skill > 0 ? `Maybe a little better than the season’s average (${better} less error), but over ${n(weeks, 'week')} that could be luck.`
      : `No better than the season’s average over ${n(weeks, 'week')} of your photos.`;
    const drift = obj(a.drift), driftText = sentence(drift.text), drifting = drift.state === 'drifting';
    const pr = obj(a.presence), ph = obj(pr.honest), ps = obj(pr.scores), pskill = num(ph.bss) ?? num(ps.bss), pe = pskill === null ? 0 : Math.round(100 * pskill);
    const what = who === 'animal' ? 'one' : who;
    const presence = pskill === null ? null : {
      text: `The score above is for a new visit starting in the hour. For at least one ${who} on camera in the hour, new or still there, it ${pe > 0 ? `has ${pe}% less error than` : 'does no better than'} the season’s average.`,
      calibration: calRows(pr.calibration),
    };
    const rs = share(rec.said), rh = share(rec.seen);
    const against: Check['against'] = [];
    if (own !== null && season) {
      const diff = (x: number) => { const d = Math.round(100 * (x / season - 1)); return d === 0 ? 'the same' : `${d > 0 ? '+' : '\u2212'}${Math.abs(d)}%`; };
      against.push({ label: 'This forecast', error: own.toFixed(3), diff: diff(own), own: true }, { label: 'The season’s average', error: season.toFixed(3), diff: 'compared to this', own: false });
      for (const [id, label] of [['recent', 'The last 2 weeks’ average'], ['clock', 'Each time of day’s average']] as const) {
        const x = num(base[id]);
        if (x !== null) against.push({ label, error: x.toFixed(3), diff: diff(x), own: false });
      }
    }
    const beaten = skill === null || skill <= 0 || own === null ? null : (num(base.clock) ?? own) < own ? 'simply going by the time of day' : (num(base.recent) ?? own) < own ? 'the last 2 weeks’ average' : null;
    const kd = whole(k.days) ?? 0, ks = share(k.said), kh = share(k.seen), enough = kd >= minDays && ks !== null && kh !== null, dd = obj(k.day), dn = whole(dd.n), ds = share(dd.said), dh = share(dd.seen);
    const f = Array.isArray(m.feats) ? m.feats.map((x) => FEATS[String(x)]).filter(Boolean) : [];
    const details: [string, string][] = [];
    const put = (label: string, x: string | null) => { if (x !== null) details.push([label, x]); };
    put('What it looks at', f.length ? f.join(', ') : null);
    put('A week’s weight halves after', num(m.half_life_days) ? n(num(m.half_life_days)!, 'day') : null);
    put('Hours checked', whole(s.n) === null ? null : `${whole(s.n)!.toLocaleString()}, ${(whole(s.visits) ?? 0).toLocaleString()} with a visit`);
    put('Skill against the average', skill === null ? null : `${skill.toFixed(3)}${low !== null && high !== null ? ` (95% range ${low.toFixed(3)} to ${high.toFixed(3)})` : ''}`);
    put('Brier score', own === null ? null : own.toFixed(4));
    put('Log loss', num(s.log_loss) === null ? null : num(s.log_loss)!.toFixed(4));
    put('Ranking (AUC, 0.5 = guessing)', num(s.auc) === null ? null : num(s.auc)!.toFixed(2));
    if (presence) {
      put(`Brier score, any ${what} in the hour`, num(ph.brier ?? ps.brier) === null ? null : num(ph.brier ?? ps.brier)!.toFixed(4));
      put(`Ranking, any ${what} in the hour`, num(ps.auc) === null ? null : num(ps.auc)!.toFixed(2));
    }
    return {
      short: drifting ? 'its chances are off lately' : skill === null ? 'not checked yet' : beaten || skill <= 0 ? 'no better than a plain guess so far' : tone === 'good' ? 'better than a plain guess' : 'maybe a little better than a plain guess',
      drift: drifting ? driftText ?? 'Lately, what it says and what happens have come apart.' : null, steady: drifting ? null : driftText, adapted: sentence(obj(a.adapted).text),
      weekly: weeksOf(a.weekly), issuedWeekly: weeksOf(a.issued_weekly), cameras: placesOf(a.by_camera), spots: placesOf(a.by_spot), factors: factorsOf(a.factors), weather: weatherLine(a.weather_tested), presence,
      key, name, verdict: beaten ? `${verdict} But ${beaten} did better still.` : verdict, tone: beaten && tone === 'good' ? 'even' : tone, why: a.show_pct === true ? null : sentence(a.pct_note),
      lately: !drifting && rec.ok === false && rs !== null && rh !== null ? `Lately it’s off: over the last ${n(whole(rec.weeks) ?? 2, 'week')} it said ${pct(rs)} for a sit and ${pct(rh)} had a visit.` : null,
      against, calibration: calRows(a.calibration),
      kept: {
        enough, calibration: enough ? calRows(k.calibration) : [],
        text: enough ? `Over ${n(kd, 'day')} it said ${pct(ks!)} an hour on average, and ${pct(kh!)} of the hours had a visit.` : `${kd} of ${minDays} days checked so far. The first score shows after ${minDays}.`,
        day: enough && dn && ds !== null && dh !== null ? `For a whole day in shooting light it said ${pct(ds)}, and ${who === 'animal' ? 'one' : who} came on ${pct(dh)} of ${n(dn, 'day')}.` : null,
      },
      days: (['daylight', 'all_day'] as const).flatMap((id) => {
        const c = obj(obj(a.day)[id]), t = whole(c.tested_days), said = share(c.said), seen = share(c.seen);
        return t && said !== null && seen !== null ? [`${id === 'daylight' ? 'During shooting light' : 'Full 24-hour day'}: said ${pct(said)}, happened ${pct(seen)}, over ${n(t, 'day')}.`] : [];
      }),
      details,
    };
  });
  return out.sort((x, y) => Number(y.key === 'deer_all') - Number(x.key === 'deer_all'));
}

// ---------------------------------------------------------------- the log of trips and camera events

export type LogRow = { id: number; what: string; where: string | null; propertyId: number | null; when: string; note: string | null };
export function logOf(raw: unknown, name: (camera: string) => string | undefined): LogRow[] {
  return rows(raw)
    .flatMap((x) => {
      const id = whole(x.refill_id), t = time(x.ts);
      return id === null || t === null ? [] : [{ id, t, x }];
    })
    .sort((a, b) => b.t - a.t || b.id - a.id)
    .map(({ id, t, x }) => ({
      id, when: clock(t), note: sentence(x.note, 200), propertyId: whole(x.property_id), where: typeof x.camera === 'string' && x.camera ? (name(x.camera) ?? x.camera) : null,
      what: EVENT_WORDS[String(x.kind) as VisitKind] ?? VISIT_KINDS.find((k) => k.value === x.kind)?.label ?? 'A trip',
    }));
}
