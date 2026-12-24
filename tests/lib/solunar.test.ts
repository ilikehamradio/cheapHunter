import { dayOutlook, fmtTime } from '../../src/lib/solunar';

const MIN = 60_000;
// rural central Illinois
const LAT = 39.93;
const LON = -89.86;

describe('dayOutlook', () => {
  const day = dayOutlook(new Date('2026-12-06T12:00:00-06:00'), LAT, LON, 30);

  test('sunrise/sunset are on that day in the expected window (UTC)', () => {
    // Early December in central Illinois: sunrise ~13:06 UTC, sunset ~22:34 UTC, ~9.46 h of daylight (NOAA formula)
    expect(day.sunrise.getUTCHours()).toBeGreaterThanOrEqual(12);
    expect(day.sunrise.getUTCHours()).toBeLessThanOrEqual(13);
    expect(day.sunset.getUTCHours()).toBeGreaterThanOrEqual(22);
    expect(day.sunset.getUTCHours()).toBeLessThanOrEqual(23);
    expect(day.sunset.getTime() - day.sunrise.getTime()).toBeGreaterThan(9.25 * 3600e3);
    expect(day.sunset.getTime() - day.sunrise.getTime()).toBeLessThan(9.75 * 3600e3);
  });

  test('legal shooting light is offset from sun times', () => {
    expect(day.sunrise.getTime() - day.legalStart.getTime()).toBe(30 * MIN);
    expect(day.legalEnd.getTime() - day.sunset.getTime()).toBe(30 * MIN);
    const zero = dayOutlook(new Date('2026-12-06T12:00:00-06:00'), LAT, LON, 0);
    expect(zero.legalStart.getTime()).toBe(zero.sunrise.getTime());
  });

  test('two major periods of 2h, ~12.4h apart, sorted', () => {
    expect(day.majors).toHaveLength(2);
    for (const p of day.majors) expect(p.end.getTime() - p.start.getTime()).toBe(120 * MIN);
    expect(day.majors[0].start.getTime()).toBeLessThan(day.majors[1].start.getTime());
    const gapH = (day.majors[1].start.getTime() - day.majors[0].start.getTime()) / 3600e3;
    expect(gapH).toBeGreaterThan(11);
    expect(gapH).toBeLessThan(13.5);
    expect(day.majors.map((p) => p.label).sort()).toEqual(['Moon overhead', 'Moon underfoot']);
  });

  test('minor periods are 1h around moonrise/moonset', () => {
    expect(day.minors.length).toBeGreaterThanOrEqual(1);
    expect(day.minors.length).toBeLessThanOrEqual(2);
    for (const p of day.minors) expect(p.end.getTime() - p.start.getTime()).toBe(60 * MIN);
  });

  test('moon phase is consistent', () => {
    expect(day.moonPhase).toBeGreaterThanOrEqual(0);
    expect(day.moonPhase).toBeLessThan(1);
    expect(day.moonIllum).toBeGreaterThanOrEqual(0);
    expect(day.moonIllum).toBeLessThanOrEqual(1);
    expect(day.moonPhaseName).toMatch(/Moon|Crescent|Quarter|Gibbous/);
  });

  test('rating is 1–5 for every day of a month', () => {
    for (let i = 0; i < 30; i++) {
      const d = new Date('2026-12-01T12:00:00Z');
      d.setUTCDate(d.getUTCDate() + i);
      const o = dayOutlook(d, LAT, LON);
      expect(o.rating).toBeGreaterThanOrEqual(1);
      expect(o.rating).toBeLessThanOrEqual(5);
      expect(Number.isInteger(o.rating)).toBe(true);
    }
  });

  test('full and new moons are named correctly', () => {
    // 2026-12-24 is a full moon; 2026-12-09 a new moon
    expect(dayOutlook(new Date('2026-12-24T12:00:00Z'), LAT, LON).moonPhaseName).toBe('Full Moon');
    expect(dayOutlook(new Date('2026-12-09T12:00:00Z'), LAT, LON).moonPhaseName).toBe('New Moon');
  });

  test('polar night does not throw', () => {
    expect(() => dayOutlook(new Date('2026-12-21T12:00:00Z'), 80, 15)).not.toThrow();
  });
});

describe('fmtTime', () => {
  test('formats valid dates and dashes invalid ones', () => {
    expect(fmtTime(new Date('2026-12-06T13:05:00Z'))).toMatch(/\d{1,2}:05/);
    expect(fmtTime(undefined)).toBe('—');
    expect(fmtTime(new Date('nope'))).toBe('—');
  });
});

describe('moon transits near midnight (A15)', () => {
  // Use the process time zone; the checks below only compare against local day bounds.
  test('every major is centered on a real peak inside its own day, in time order', () => {
    for (let i = 0; i < 40; i++) {
      const d = new Date(2026, 11, 1 + i, 12);
      const o = dayOutlook(d, LAT, LON);
      const s = new Date(d); s.setHours(0, 0, 0, 0);
      const e = new Date(s); e.setDate(e.getDate() + 1);
      for (const p of o.majors) {
        const mid = (p.start.getTime() + p.end.getTime()) / 2;
        expect(mid).toBeGreaterThanOrEqual(s.getTime());
        expect(mid).toBeLessThan(e.getTime());
        expect(!!p.tonight).toBe(p.end.getTime() > e.getTime());
      }
      for (let k = 1; k < o.majors.length; k++) expect(o.majors[k].start.getTime()).toBeGreaterThanOrEqual(o.majors[k - 1].start.getTime());
      expect(o.majors.length).toBeGreaterThanOrEqual(1);
      expect(o.majors.length).toBeLessThanOrEqual(3);
    }
  });

  test('a transit just before midnight shows on that day as tonight, not on the next day', () => {
    // scan a month for a day with an overhead transit in the last hour of the day
    let found = false;
    for (let i = 0; i < 60 && !found; i++) {
      const d = new Date(2026, 10, 1 + i, 12);
      const o = dayOutlook(d, LAT, LON);
      const late = o.majors.find((p) => p.tonight);
      if (!late) continue;
      found = true;
      const next = new Date(d); next.setDate(next.getDate() + 1);
      const n = dayOutlook(next, LAT, LON);
      // the next day must not repeat the same window
      expect(n.majors.some((p) => Math.abs(p.start.getTime() - late.start.getTime()) < 30 * MIN)).toBe(false);
    }
    expect(found).toBe(true);
  });
});
