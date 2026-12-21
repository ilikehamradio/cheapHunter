/**
 * Sun, moon and solunar feeding periods — computed on-device, so it works
 * offline anywhere.
 *
 * Major periods: ~2 h centered on moon transit (overhead) and underfoot.
 * Minor periods: ~1 h centered on moonrise and moonset.
 */
import * as SunCalc from 'suncalc';

export type Period = { start: Date; end: Date; label: string };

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

/** Find moon transit (max altitude) and underfoot (min altitude) for a day. */
function moonTransits(day: Date, lat: number, lon: number) {
  const start = new Date(day);
  start.setHours(0, 0, 0, 0);
  let maxT = start, minT = start, maxA = -Infinity, minA = Infinity;
  for (let m = 0; m <= 24 * 60; m += 10) {
    const t = new Date(start.getTime() + m * MIN);
    const a = SunCalc.getMoonPosition(t, lat, lon).altitude;
    if (a > maxA) { maxA = a; maxT = t; }
    if (a < minA) { minA = a; minT = t; }
  }
  return { overhead: maxT, underfoot: minT };
}

const around = (t: Date, halfMin: number, label: string): Period => ({
  start: new Date(t.getTime() - halfMin * MIN),
  end: new Date(t.getTime() + halfMin * MIN),
  label,
});

export function dayOutlook(day: Date, lat: number, lon: number, legalOffsetMin = 30): DayOutlook {
  const noon = new Date(day);
  noon.setHours(12, 0, 0, 0);
  const times = SunCalc.getTimes(noon, lat, lon);
  // polar day/night: fall back to noon so the UI still renders
  const sun = { sunrise: times.sunrise ?? noon, sunset: times.sunset ?? noon };
  const moon = SunCalc.getMoonTimes(noon, lat, lon);
  const illum = SunCalc.getMoonIllumination(noon);
  const { overhead, underfoot } = moonTransits(day, lat, lon);
  const majors = [around(overhead, 60, 'Moon overhead'), around(underfoot, 60, 'Moon underfoot')].sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  );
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
    legalStart: new Date(sun.sunrise.getTime() - legalOffsetMin * MIN),
    legalEnd: new Date(sun.sunset.getTime() + legalOffsetMin * MIN),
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
