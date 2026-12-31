/**
 * Sun, moon and solunar feeding periods — computed on-device, so it works
 * offline anywhere.
 *
 * Major periods: ~2 h centered on moon transit (overhead) and underfoot.
 * Minor periods: ~1 h centered on moonrise and moonset.
 */
import * as SunCalc from 'suncalc';

export type Period = {
  start: Date;
  end: Date;
  label: string;
  /** The period runs past midnight into the next day ("tonight"). */
  tonight?: boolean;
};

export type DayOutlook = {
  date: Date;
  sunrise: Date;
  sunset: Date;
  legalStart: Date;
  legalEnd: Date;
  moonrise?: Date;
  moonset?: Date;
  moonPhase: number;
  moonIllum: number;
  moonPhaseName: string;
  majors: Period[];
  minors: Period[];
  /** 1–5 activity rating. */
  rating: number;
};

const MIN = 60_000;

function phaseName(p: number) {
  if (p < 0.03 || p > 0.97) return 'New Moon';
  if (p < 0.22) return 'Waxing Crescent';
  if (p < 0.28) return 'First Quarter';
  if (p < 0.47) return 'Waxing Gibbous';
  if (p < 0.53) return 'Full Moon';
  if (p < 0.72) return 'Waning Gibbous';
  if (p < 0.78) return 'Last Quarter';
  return 'Waning Crescent';
}

/**
 * Moon transits (overhead = highest, underfoot = lowest) whose moment falls on this day.
 * Searches from 1 h before midnight to 1 h after the next midnight so a transit near midnight is found as a real
 * peak, not picked up as the edge of the search. A day can have 0–2 of each (the lunar day is ~24 h 50 min).
 */
export function moonTransits(day: Date, lat: number, lon: number) {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 1);
  const alt = (ms: number) => SunCalc.getMoonPosition(new Date(ms), lat, lon).altitude;
  const step = 10 * MIN;
  const t0 = start.getTime() - 60 * MIN;
  const t1 = end.getTime() + 60 * MIN;
  const ts: number[] = [];
  for (let t = t0; t <= t1; t += step) ts.push(t);
  const as = ts.map(alt);
  // refine a coarse extreme to the minute
  const refine = (t: number, sign: 1 | -1) => {
    let best = t, bestA = sign * alt(t);
    for (let m = t - step; m <= t + step; m += MIN) {
      const a = sign * alt(m);
      if (a > bestA) { bestA = a; best = m; }
    }
    return best;
  };
  const overhead: Date[] = [];
  const underfoot: Date[] = [];
  for (let i = 1; i < ts.length - 1; i++) {
    const isMax = as[i] >= as[i - 1] && as[i] > as[i + 1];
    const isMin = as[i] <= as[i - 1] && as[i] < as[i + 1];
    if (!isMax && !isMin) continue;
    const t = refine(ts[i], isMax ? 1 : -1);
    if (t < start.getTime() || t >= end.getTime()) continue;
    (isMax ? overhead : underfoot).push(new Date(t));
  }
  return { overhead, underfoot, dayEnd: end };
}

const around = (t: Date, halfMin: number, label: string): Period => ({
  start: new Date(t.getTime() - halfMin * MIN),
  end: new Date(t.getTime() + halfMin * MIN),
  label,
});

/** Same local solar day and offsets for Weather and the map. */
export function shootingDay(day: Date, lat: number, lon: number, offset: number) {
  const noon = new Date(day);
  noon.setHours(12, 0, 0, 0);
  const times = SunCalc.getTimes(noon, lat, lon);
  const sunrise = times.sunrise ?? noon;
  const sunset = times.sunset ?? noon;
  const legalStart = new Date(+sunrise - offset * MIN);
  const legalEnd = new Date(+sunset + offset * MIN);
  // Keep Weather's polar fallback out of the countdown.
  const available = !!times.sunrise && !!times.sunset && sunrise < sunset && legalStart < legalEnd;
  return { noon, sunrise, sunset, legalStart, legalEnd, available };
}

export function lightTransition(now: Date, today: ReturnType<typeof shootingDay>, tomorrow: ReturnType<typeof shootingDay>) {
  if (!today.available || !Number.isFinite(+now)) return null;
  const closing = now >= today.legalStart && now < today.legalEnd;
  const nextDay = now >= today.legalEnd;
  if (nextDay && !tomorrow.available) return null;
  const time = closing ? today.legalEnd : nextDay ? tomorrow.legalStart : today.legalStart;
  const minutes = Math.ceil((+time - +now) / MIN);
  if (minutes <= 0) return null;
  const remaining = minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;
  return { label: closing ? 'Closes' : 'Opens', nextDay, time, remaining };
}

export function dayOutlook(day: Date, lat: number, lon: number, legalOffsetMin = 30): DayOutlook {
  const sun = shootingDay(day, lat, lon, legalOffsetMin);
  const { noon } = sun;
  const moon = SunCalc.getMoonTimes(noon, lat, lon);
  const illum = SunCalc.getMoonIllumination(noon);
  const { overhead, underfoot, dayEnd } = moonTransits(day, lat, lon);
  const majors = [
    ...overhead.map((t) => around(t, 60, 'Moon overhead')),
    ...underfoot.map((t) => around(t, 60, 'Moon underfoot')),
  ]
    .map((p) => (p.end.getTime() > dayEnd.getTime() ? { ...p, tonight: true } : p))
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const minors: Period[] = [];
  if (moon.rise) minors.push(around(moon.rise, 30, 'Moonrise'));
  if (moon.set) minors.push(around(moon.set, 30, 'Moonset'));
  minors.sort((a, b) => a.start.getTime() - b.start.getTime());

  // Rating: periods overlapping dawn/dusk + new/full moon score higher.
  const nearLight = (p: Period) =>
    [sun.sunrise, sun.sunset].some((s) => Math.abs(s.getTime() - (p.start.getTime() + p.end.getTime()) / 2) < 90 * MIN);
  let rating = 2;
  if (majors.some(nearLight)) rating += 1.5;
  if (minors.some(nearLight)) rating += 0.5;
  const ph = illum.phase;
  if (ph < 0.06 || ph > 0.94 || Math.abs(ph - 0.5) < 0.06) rating += 1;

  return {
    date: noon,
    sunrise: sun.sunrise,
    sunset: sun.sunset,
    legalStart: sun.legalStart,
    legalEnd: sun.legalEnd,
    moonrise: moon.rise,
    moonset: moon.set,
    moonPhase: ph,
    moonIllum: illum.fraction,
    moonPhaseName: phaseName(ph),
    majors,
    minors,
    rating: Math.max(1, Math.min(5, Math.round(rating))),
  };
}

export function fmtTime(d?: Date) {
  if (!d || isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
