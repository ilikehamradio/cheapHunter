const mockKv = new Map<string, { value: unknown; updated: number }>();
vi.mock('../../src/lib/db', () => ({
  kvGet: async (k: string) => mockKv.get(k) ?? null,
  kvSet: async (k: string, v: unknown) => void mockKv.set(k, { value: v, updated: Date.now() }),
  kvTrimPrefix: async (prefix: string, keep: number) => {
    const keys = [...mockKv.entries()].filter(([k]) => k.startsWith(prefix)).sort((a, b) => b[1].updated - a[1].updated).map(([k]) => k);
    for (const k of keys.slice(keep)) mockKv.delete(k);
  },
}));

import { currentPeriod, dailyFor, getForecast, hourPassed, MAX_SAVED_AREAS, type Forecast } from '../../src/lib/weather';

const points = {
  properties: {
    forecastHourly: 'https://api.weather.gov/gridpoints/OHX/1,1/forecast/hourly',
    forecast: 'https://api.weather.gov/gridpoints/OHX/1,1/forecast',
    relativeLocation: { properties: { city: 'Exampleton', state: 'IL' } },
  },
};
const hourly = {
  properties: {
    periods: [
      { startTime: '2026-12-06T07:00:00-06:00', temperature: 31, temperatureUnit: 'F', windSpeed: '5 mph', windDirection: 'NW', probabilityOfPrecipitation: { value: 0 }, relativeHumidity: { value: 80 }, shortForecast: 'Clear', isDaytime: true },
      { startTime: '2026-12-06T08:00:00-06:00', temperature: 34, temperatureUnit: 'F', windSpeed: '10 to 15 mph', windDirection: 'SSW', probabilityOfPrecipitation: { value: null }, relativeHumidity: { value: 70 }, shortForecast: 'Sunny', isDaytime: true },
      { startTime: '2026-12-06T09:00:00-06:00', temperature: 38, temperatureUnit: 'F', windSpeed: 'Calm', windDirection: '', probabilityOfPrecipitation: null, relativeHumidity: null, shortForecast: 'Sunny', isDaytime: true },
    ],
  },
};
const daily = { properties: { periods: [{ name: 'Today', temperature: 45, temperatureUnit: 'F', windDirection: 'SW', windSpeed: '5 mph', shortForecast: 'Sunny', detailedForecast: 'Sunny.' }] } };

let calls: string[] = [];
let failNetwork = false;
beforeEach(() => {
  mockKv.clear();
  calls = [];
  failNetwork = false;
  (global as any).fetch = vi.fn(async (url: string, init?: any) => {
    calls.push(url);
    expect(init.headers['User-Agent']).toMatch(/CheapHunter/); // NWS requires a UA
    if (failNetwork) throw new Error('offline');
    const body = url.includes('/points/') ? points : url.endsWith('/hourly') ? hourly : daily;
    return { ok: true, status: 200, json: async () => body } as any;
  });
});

describe('getForecast', () => {
  test('resolves the grid point then fetches hourly + daily, parsing wind', async () => {
    const r = (await getForecast(39.93, -89.86))!;
    expect(calls[0]).toBe('https://api.weather.gov/points/39.9300,-89.8600');
    expect(r.stale).toBe(false);
    expect(r.forecast.place).toBe('Exampleton, IL');
    const [a, b, c] = r.forecast.hourly;
    expect(a).toMatchObject({ temp: 31, windMph: 5, windDir: 'NW', windFromDeg: 315, precipPct: 0, humidity: 80 });
    expect(b).toMatchObject({ windMph: 10, windFromDeg: 202.5, precipPct: null }); // "10 to 15 mph" → 10
    expect(c).toMatchObject({ windMph: 0, windFromDeg: null, precipPct: null, humidity: null }); // calm
    expect(r.forecast.daily[0]).toMatchObject({ name: 'Today', wind: 'SW 5 mph' });
  });

  test('a fresh cached forecast is reused without the network', async () => {
    await getForecast(39.93, -89.86);
    calls = [];
    const r = (await getForecast(39.93, -89.86))!;
    expect(calls).toHaveLength(0);
    expect(r.stale).toBe(false);
  });

  test('nearby points share a cache cell (0.1°)', async () => {
    await getForecast(39.93, -89.86);
    calls = [];
    await getForecast(39.94, -89.87); // both round to the 39.9, -89.9 cell
    expect(calls).toHaveLength(0);
  });

  test('offline with an old cache → returns it marked stale', async () => {
    await getForecast(39.93, -89.86);
    const key = [...mockKv.keys()][0];
    mockKv.set(key, { ...mockKv.get(key)!, updated: Date.now() - 6 * 3600e3 });
    failNetwork = true;
    const r = (await getForecast(39.93, -89.86))!;
    expect(r.stale).toBe(true);
    expect(r.forecast.place).toBe('Exampleton, IL');
  });

  test('preferCache returns an old cache without trying the network', async () => {
    await getForecast(39.93, -89.86);
    const key = [...mockKv.keys()][0];
    mockKv.set(key, { ...mockKv.get(key)!, updated: Date.now() - 6 * 3600e3 });
    calls = [];
    const r = (await getForecast(39.93, -89.86, true))!;
    expect(calls).toHaveLength(0);
    expect(r.stale).toBe(true);
  });

  test('force asks again even when the saved copy is recent (pull to refresh, signal back)', async () => {
    await getForecast(39.93, -89.86);
    calls = [];
    const r = (await getForecast(39.93, -89.86, false, true))!;
    expect(calls.length).toBeGreaterThan(0);
    expect(r.stale).toBe(false);
  });

  test('every failure (no signal, timeout, DNS, server error) falls back to the saved copy, with when it was saved', async () => {
    const first = (await getForecast(39.93, -89.86))!;
    for (const fail of [new TypeError('Failed to fetch'), new Error('The operation timed out'), new Error('Unable to resolve host')]) {
      (global as any).fetch = vi.fn(async () => {
        throw fail;
      });
      const r = (await getForecast(39.93, -89.86, false, true))!;
      expect(r).toMatchObject({ stale: true, fetched: first.fetched });
    }
    (global as any).fetch = vi.fn(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    expect((await getForecast(39.93, -89.86, false, true))!.stale).toBe(true);
  });

  test(`only the newest ${MAX_SAVED_AREAS} areas are kept`, async () => {
    let t = 1_000_000;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => (t += 1000));
    try {
      for (let i = 0; i < MAX_SAVED_AREAS + 3; i++) await getForecast(39.9 + i, -89.8);
      const keys = [...mockKv.keys()];
      expect(keys).toHaveLength(MAX_SAVED_AREAS);
      expect(keys).not.toContain('wx:39.9,-89.8'); // the oldest went first
      expect(keys).toContain(`wx:${(39.9 + MAX_SAVED_AREAS + 2).toFixed(1)},-89.8`);
    } finally {
      now.mockRestore();
    }
  });

  test('offline with no cache → throws', async () => {
    failNetwork = true;
    await expect(getForecast(39.93, -89.86)).rejects.toThrow('offline');
  });
});

describe('currentPeriod', () => {
  const f = (starts: string[]): Forecast => ({
    place: 'x',
    fetched: 0,
    daily: [],
    hourly: starts.map((start) => ({ start, temp: 0, tempUnit: 'F', windMph: 0, windDir: 'N', windFromDeg: 0, precipPct: null, humidity: null, short: '', isDay: true })),
  });

  afterEach(() => vi.useRealTimers());

  test('picks the period covering now', () => {
    vi.useFakeTimers({ now: new Date('2026-12-06T14:30:00Z') });
    const p = currentPeriod(f(['2026-12-06T13:00:00Z', '2026-12-06T14:00:00Z', '2026-12-06T15:00:00Z']));
    expect(p!.start).toBe('2026-12-06T14:00:00Z');
  });

  test('the last period covers one hour', () => {
    vi.useFakeTimers({ now: new Date('2026-12-06T15:30:00Z') });
    expect(currentPeriod(f(['2026-12-06T14:00:00Z', '2026-12-06T15:00:00Z']))!.start).toBe('2026-12-06T15:00:00Z');
  });

  test('the first period when the forecast starts later; nothing once every hour has passed (an old saved copy)', () => {
    vi.useFakeTimers({ now: new Date('2026-12-06T10:00:00Z') });
    expect(currentPeriod(f(['2026-12-06T14:00:00Z']))!.start).toBe('2026-12-06T14:00:00Z');
    vi.useFakeTimers({ now: new Date('2027-01-01T00:00:00Z') });
    expect(currentPeriod(f(['2026-12-06T14:00:00Z']))).toBeUndefined();
    expect(currentPeriod(f([]))).toBeUndefined();
  });

  test('hourPassed: an hour is over once its end is reached', () => {
    const [h] = f(['2026-12-06T14:00:00Z']).hourly;
    expect(hourPassed(h, Date.parse('2026-12-06T14:59:00Z'))).toBe(false);
    expect(hourPassed(h, Date.parse('2026-12-06T15:00:00Z'))).toBe(true);
  });
});

describe('dailyFor', () => {
  const day = (name: string, start?: string) => ({ name, start, temp: 40, tempUnit: 'F', wind: 'N 5 mph', short: 'Sunny', detailed: '' });
  const f = (fetched: number, daily: ReturnType<typeof day>[]): Forecast => ({ place: 'x', fetched, hourly: [], daily });
  const wd = (d: Date) => d.toLocaleDateString(undefined, { weekday: 'long' });

  test('matched by the period\'s own date, so an old copy\'s weekday never stands in for next week\'s', () => {
    const tue = new Date(2026, 11, 22, 12);
    const fc = f(tue.getTime(), [day(wd(tue), tue.toISOString())]);
    expect(dailyFor(fc, new Date(2026, 11, 22, 0))).toBeDefined();
    expect(dailyFor(fc, new Date(2026, 11, 29, 0))).toBeUndefined(); // the same weekday, a week on
  });

  test('today and holidays, whatever the weather service calls them; the day before the night', () => {
    const at = (d: number, h: number) => new Date(2026, 11, d, h).toISOString();
    const fc = f(new Date(2026, 11, 24, 2).getTime(), [day('Overnight', at(24, 2)), day('Today', at(24, 6)), day('Tonight', at(24, 18)), day('Christmas Day', at(25, 6)), day('Friday Night', at(25, 18))]);
    expect(dailyFor(fc, new Date(2026, 11, 24, 0))?.name).toBe('Today');
    expect(dailyFor(fc, new Date(2026, 11, 25, 9))?.name).toBe('Christmas Day');
    const eve = f(new Date(2026, 11, 24, 19).getTime(), [day('Tonight', at(24, 19))]);
    expect(dailyFor(eve, new Date(2026, 11, 24, 19))?.name).toBe('Tonight');
    expect(dailyFor(eve, new Date(2026, 11, 25, 9))).toBeUndefined();
    // a copy without dates: "This Afternoon" is the day it was fetched, and no other
    const old = f(new Date(2026, 11, 24, 13).getTime(), [day('This Afternoon')]);
    expect(dailyFor(old, new Date(2026, 11, 24, 13))?.name).toBe('This Afternoon');
    expect(dailyFor(old, new Date(2026, 11, 25, 13))).toBeUndefined();
  });

  test('copies without dates: only within the week after they were fetched', () => {
    const tue = new Date(2026, 11, 22, 12);
    const fc = f(tue.getTime(), [day(wd(tue))]);
    expect(dailyFor(fc, new Date(2026, 11, 22, 0))).toBeDefined();
    expect(dailyFor(fc, new Date(2026, 11, 29, 0))).toBeUndefined();
  });

  test('the daily start time is kept from the weather service', async () => {
    (global as any).fetch = vi.fn(async (url: string) => {
      const body = url.includes('/points/')
        ? points
        : url.endsWith('/hourly')
          ? hourly
          : { properties: { periods: [{ ...daily.properties.periods[0], startTime: '2026-12-06T06:00:00-06:00' }] } };
      return { ok: true, status: 200, json: async () => body } as any;
    });
    const r = (await getForecast(39.9, -89.8))!;
    expect(r.forecast.daily[0].start).toBe('2026-12-06T06:00:00-06:00');
  });
});
