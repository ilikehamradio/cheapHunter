/**
 * The scent cone's wind stays fresh while the cone is on: the next hour's wind at each hourly boundary, a refresh
 * back in the app and when signal returns (one request for several triggers), and a saved copy that couldn't be
 * refreshed is labeled with its time. Demo data only (the Gila, New Mexico demo location).
 */
import { readFileSync } from 'node:fs';
import { createConeWind, HOUR_SLACK_MS, LABEL_GRACE_MS, nextBoundary, windAsOfLabel, windAsOfTime, type ConeWind } from '../../src/lib/coneWind';
import type { Forecast } from '../../src/lib/weather';

const LAT = 33.3;
const LON = -108.45;
/** 6:00 AM local on a fixed day: hourly periods start on the hour. */
const T0 = new Date(2026, 10, 14, 6, 0, 0).getTime();
const H = 3600e3;

function forecast(fetched: number, dirs: string[], startAt = T0): Forecast {
  const deg: Record<string, number> = { N: 0, E: 90, S: 180, W: 270, SW: 225, NE: 45 };
  return {
    place: 'Gila, NM',
    fetched,
    hourly: dirs.map((d, i) => ({
      start: new Date(startAt + i * H).toISOString(),
      temp: 40,
      tempUnit: 'F',
      windMph: 5 + i,
      windDir: d,
      windFromDeg: deg[d] ?? null,
      precipPct: 0,
      humidity: 50,
      short: 'Clear',
      isDay: true,
    })),
    daily: [],
  };
}
type Res = { forecast: Forecast; stale: boolean; fetched: number } | null;
const res = (f: Forecast, stale: boolean): Res => ({ forecast: f, stale, fetched: f.fetched });

function harness(get: (lat: number, lon: number, preferCache?: boolean) => Promise<Res>, online = true) {
  const winds: ConeWind[] = [];
  let none = 0;
  const net = { online };
  const calls: boolean[] = [];
  const c = createConeWind(
    (w) => winds.push(w),
    () => none++,
    {
      getForecast: (lat, lon, pc) => {
        calls.push(!!pc);
        return get(lat, lon, pc);
      },
      online: () => net.online,
      now: () => Date.now(),
    },
  );
  return { c, winds, calls, net, none: () => none, last: () => winds[winds.length - 1] };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0 + 10 * 60e3); // 6:10 AM
});
afterEach(() => vi.useRealTimers());

describe('nextBoundary', () => {
  test('the start of the next hourly period, or the last period\'s end, or null once the forecast has run out', () => {
    const f = forecast(T0, ['W', 'SW', 'S']);
    expect(nextBoundary(f, T0 + 10 * 60e3)).toBe(T0 + H);
    expect(nextBoundary(f, T0 + 2 * H + 5)).toBe(T0 + 3 * H);
    expect(nextBoundary(f, T0 + 3 * H)).toBeNull();
    expect(nextBoundary(forecast(T0, []), T0)).toBeNull();
  });
});

describe('windAsOfLabel', () => {
  test('today: just the time; an older copy: the time and the day', () => {
    const now = T0 + 3 * H;
    expect(windAsOfLabel(T0 + 42 * 60e3, now)).toMatch(/^Wind as of 6:42\sAM$/);
    expect(windAsOfLabel(T0 - 24 * H, now)).toMatch(/^Wind as of 6:00\sAM \w{3}$/);
  });
});

describe('createConeWind', () => {
  test('a fresh saved copy: shown at once with no label, and no extra request', async () => {
    const f = forecast(T0 + 5 * 60e3, ['W', 'SW']);
    const h = harness(async () => res(f, false));
    await h.c.start(LAT, LON);
    expect(h.calls).toEqual([true]); // the cached copy only
    expect(h.last()).toMatchObject({ period: { windDir: 'W' }, asOf: null });
    h.c.stop();
  });

  test('an old saved copy, with signal: shown at once, refreshed in the background, no label when the refresh works', async () => {
    const old = forecast(T0 - 3 * H, ['N', 'W', 'S', 'E', 'NE', 'SW'], T0 - 3 * H);
    const fresh = forecast(T0 + 10 * 60e3, ['SW', 'S']);
    let resolveFresh!: (r: Res) => void;
    const h = harness((_a, _b, pc) => (pc ? Promise.resolve(res(old, true)) : new Promise<Res>((r) => (resolveFresh = r))));
    const started = h.c.start(LAT, LON);
    await vi.advanceTimersByTimeAsync(0);
    // the cone draws right away from the saved copy (this hour: E), the label holds off while the refresh is on its way
    expect(h.winds[0]).toMatchObject({ period: { windDir: 'E' }, asOf: null });
    expect(h.calls).toEqual([true, false]);
    resolveFresh(res(fresh, false));
    await started;
    expect(h.last()).toMatchObject({ period: { windDir: 'SW' }, asOf: null });
    await vi.advanceTimersByTimeAsync(LABEL_GRACE_MS + 10);
    expect(h.last().asOf).toBeNull(); // never labeled: it was refreshed in time
    h.c.stop();
  });

  test('an old saved copy with no signal: labeled with the time it was saved, at once', async () => {
    const saved = T0 - 2 * H + 42 * 60e3; // 4:42 AM
    const old = forecast(saved, ['N', 'W', 'S', 'E'], T0 - 2 * H);
    const h = harness(async () => res(old, true), false);
    await h.c.start(LAT, LON);
    expect(h.calls).toEqual([true]); // offline: no request
    expect(h.last()).toMatchObject({ period: { windDir: 'S' }, asOf: saved });
    expect(windAsOfLabel(h.last().asOf!)).toMatch(/^Wind as of 4:42\sAM$/);
    h.c.stop();
  });

  test('a refresh that fails: the label shows after a short wait (not silently stale)', async () => {
    const saved = T0 - H;
    const old = forecast(saved, ['N', 'W'], T0 - H);
    let resolveRefresh!: (r: Res) => void;
    const h = harness((_a, _b, pc) => (pc ? Promise.resolve(res(old, true)) : new Promise<Res>((r) => (resolveRefresh = r))));
    void h.c.start(LAT, LON);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.last()).toMatchObject({ period: { windDir: 'W' }, asOf: null });
    await vi.advanceTimersByTimeAsync(LABEL_GRACE_MS);
    expect(h.last()).toMatchObject({ period: { windDir: 'W' }, asOf: saved }); // the refresh is slow: labeled
    resolveRefresh(res(old, true)); // the weather service is down: the same copy, stale
    await vi.advanceTimersByTimeAsync(0);
    expect(h.last()).toMatchObject({ period: { windDir: 'W' }, asOf: saved });
    h.c.stop();
  });

  test('each hour: the next period\'s wind from the copy in hand, then a refresh (the weather module skips one under 30 min old)', async () => {
    const f = forecast(T0 + 5 * 60e3, ['W', 'SW', 'S']);
    const h = harness(async () => res(f, false));
    await h.c.start(LAT, LON);
    expect(h.last().period.windDir).toBe('W');
    await vi.advanceTimersByTimeAsync(50 * 60e3 - 1); // 7:00 AM, before the slack
    expect(h.last().period.windDir).toBe('W');
    await vi.advanceTimersByTimeAsync(HOUR_SLACK_MS + 1);
    expect(h.last().period.windDir).toBe('SW');
    expect(h.calls).toEqual([true, false]); // one refresh at the boundary
    await vi.advanceTimersByTimeAsync(H);
    expect(h.last().period.windDir).toBe('S');
    expect(h.calls).toEqual([true, false, false]); // hourly, no more often
    h.c.stop();
    await vi.advanceTimersByTimeAsync(3 * H);
    expect(h.calls).toHaveLength(3); // stopped: no more timers
  });

  test('offline at the hour: the next hour shows from the copy, labeled with its time once it is no longer fresh', async () => {
    const saved = T0 + 5 * 60e3;
    const f = forecast(saved, ['W', 'SW', 'S']);
    const h = harness(async (_a, _b, pc) => res(f, !pc), false); // the refresh gives the same copy back, stale
    await h.c.start(LAT, LON);
    expect(h.last().asOf).toBeNull();
    await vi.advanceTimersByTimeAsync(50 * 60e3 + HOUR_SLACK_MS + 1);
    expect(h.last()).toMatchObject({ period: { windDir: 'SW' }, asOf: saved });
    h.c.stop();
  });

  test('back in the app and signal back together: one request', async () => {
    const f = forecast(T0, ['W', 'SW']);
    let resolve!: (r: Res) => void;
    const h = harness((_a, _b, pc) => (pc ? Promise.resolve(res(f, false)) : new Promise<Res>((r) => (resolve = r))));
    await h.c.start(LAT, LON);
    const a = h.c.refresh();
    const b = h.c.refresh();
    expect(h.calls).toEqual([true, false]);
    resolve(res(forecast(T0 + 20 * 60e3, ['NE', 'N']), false));
    await Promise.all([a, b]);
    expect(h.last().period.windDir).toBe('NE'); // updated in place
    h.c.stop();
  });

  test('nothing saved and no signal: "No wind data" once; a wind already shown (another cell) stays as a guide', async () => {
    const h = harness(async () => {
      throw new Error('offline');
    }, false);
    await h.c.start(LAT, LON);
    expect(h.none()).toBe(1);
    h.c.stop();

    let first = true;
    const f = forecast(T0, ['W', 'SW']);
    const h2 = harness(async () => {
      if (first) return (first = false), res(f, false);
      throw new Error('offline');
    }, false);
    await h2.c.start(LAT, LON);
    await h2.c.start(LAT + 0.5, LON); // moved to a cell with nothing saved
    expect(h2.none()).toBe(0);
    expect(h2.last().period.windDir).toBe('W');
    h2.c.stop();
  });

  test('a start superseded by a newer one (moved again, or turned off) never shows its late answer', async () => {
    let resolveA!: (r: Res) => void;
    const h = harness((lat) => (lat === LAT ? new Promise<Res>((r) => (resolveA = r)) : Promise.resolve(res(forecast(T0, ['S']), false))));
    const a = h.c.start(LAT, LON);
    await h.c.start(LAT + 0.5, LON);
    resolveA(res(forecast(T0, ['N']), false));
    await a;
    expect(h.winds.map((w) => w.period.windDir)).toEqual(['S']);
    h.c.stop();
  });
});

describe('MapPage wiring', () => {
  const src = readFileSync('src/views/MapPage.vue', 'utf8');
  test('the cone\'s wind comes from the controller, restarted when turned on again and stopped when turned off', () => {
    expect(src).toContain('const coneWind = createConeWind(');
    expect(src).toContain('if (!cone) return coneWind.stop();');
    expect(src).toContain('void coneWind.start(origin[1], origin[0]);');
    expect(src).not.toMatch(/getForecast\(origin\[1\], origin\[0\], true\)/);
  });
  test('refreshed back in the app and when the connection returns, and cleaned up when the map goes away', () => {
    expect(src).toMatch(/stopResume = onAppResume\(\(\) => \{[\s\S]*?refreshWind\(\);/);
    expect(src).toContain("window.addEventListener('online', refreshWind);");
    expect(src).toContain("window.removeEventListener('online', refreshWind);");
  });
  test('a narrow phone (360 px and below): just "as of 6:42 AM", kept on one line with "From: …" (G1)', () => {
    expect(windAsOfTime(T0 + 42 * 60e3, T0 + H)).toMatch(/^6:42\sAM$/);
    const narrow = src.slice(src.indexOf('@media (max-width: 360px) {'));
    expect(narrow).toMatch(/^@media \(max-width: 360px\) \{\s*\.wind-asof-word \{\s*display: none;\s*\}\s*\.wind-from \{\s*flex-wrap: nowrap;\s*\}\s*\.wind-asof \{\s*flex: none;/);
    expect(src).toContain('const windAsOfAt = computed(() => (windAsOf.value != null ? windAsOfTime(windAsOf.value) : null));');
  });
  test('the label carries the saved copy\'s time for screen readers too', () => {
    expect(src).toMatch(/\$\{windAsOfText \? ` \$\{windAsOfText\}, from the forecast saved then\.` : ''\}/);
  });
});
