const mockKv = new Map<string, { value: unknown; updated: number }>();
jest.mock('../../src/lib/db', () => ({
  kvGet: async (k: string) => mockKv.get(k) ?? null,
  kvSet: async (k: string, v: unknown) => void mockKv.set(k, { value: v, updated: Date.now() }),
}));

import { currentPeriod, getForecast, type Forecast } from '../../src/lib/weather';

const points = {
  properties: {
    forecastHourly: 'https://api.weather.gov/gridpoints/OHX/1,1/forecast/hourly',
    forecast: 'https://api.weather.gov/gridpoints/OHX/1,1/forecast',
    relativeLocation: { properties: { city: 'Sparta', state: 'TN' } },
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
  (global as any).fetch = jest.fn(async (url: string, init?: any) => {
    calls.push(url);
    expect(init.headers['User-Agent']).toMatch(/CheapHunter/); // NWS requires a UA
    if (failNetwork) throw new Error('offline');
    const body = url.includes('/points/') ? points : url.endsWith('/hourly') ? hourly : daily;
    return { ok: true, status: 200, json: async () => body } as any;
  });
});

describe('getForecast', () => {
  test('resolves the grid point then fetches hourly + daily, parsing wind', async () => {
    const r = (await getForecast(35.93, -85.46))!;
    expect(calls[0]).toBe('https://api.weather.gov/points/35.9300,-85.4600');
    expect(r.stale).toBe(false);
    expect(r.forecast.place).toBe('Sparta, TN');
    const [a, b, c] = r.forecast.hourly;
    expect(a).toMatchObject({ temp: 31, windMph: 5, windDir: 'NW', windFromDeg: 315, precipPct: 0, humidity: 80 });
    expect(b).toMatchObject({ windMph: 10, windFromDeg: 202.5, precipPct: null }); // "10 to 15 mph" → 10
    expect(c).toMatchObject({ windMph: 0, windFromDeg: null, precipPct: null, humidity: null }); // calm
    expect(r.forecast.daily[0]).toMatchObject({ name: 'Today', wind: 'SW 5 mph' });
  });

  test('a fresh cached forecast is reused without the network', async () => {
    await getForecast(35.93, -85.46);
    calls = [];
    const r = (await getForecast(35.93, -85.46))!;
    expect(calls).toHaveLength(0);
    expect(r.stale).toBe(false);
  });

  test('nearby points share a cache cell (0.1°)', async () => {
    await getForecast(35.93, -85.46);
    calls = [];
    await getForecast(35.94, -85.47); // both round to the 35.9, -85.5 cell
    expect(calls).toHaveLength(0);
  });

  test('offline with an old cache → returns it marked stale', async () => {
    await getForecast(35.93, -85.46);
    const key = [...mockKv.keys()][0];
    mockKv.set(key, { ...mockKv.get(key)!, updated: Date.now() - 6 * 3600e3 });
    failNetwork = true;
    const r = (await getForecast(35.93, -85.46))!;
    expect(r.stale).toBe(true);
    expect(r.forecast.place).toBe('Sparta, TN');
  });

  test('preferCache returns an old cache without trying the network', async () => {
    await getForecast(35.93, -85.46);
    const key = [...mockKv.keys()][0];
    mockKv.set(key, { ...mockKv.get(key)!, updated: Date.now() - 6 * 3600e3 });
    calls = [];
    const r = (await getForecast(35.93, -85.46, true))!;
    expect(calls).toHaveLength(0);
    expect(r.stale).toBe(true);
  });

  test('offline with no cache → throws', async () => {
    failNetwork = true;
    await expect(getForecast(35.93, -85.46)).rejects.toThrow('offline');
  });
});

describe('currentPeriod', () => {
  const f = (starts: string[]): Forecast => ({
    place: 'x',
    fetched: 0,
    daily: [],
    hourly: starts.map((start) => ({ start, temp: 0, tempUnit: 'F', windMph: 0, windDir: 'N', windFromDeg: 0, precipPct: null, humidity: null, short: '', isDay: true })),
  });

  afterEach(() => jest.useRealTimers());

  test('picks the period covering now', () => {
    jest.useFakeTimers({ now: new Date('2026-12-06T14:30:00Z') });
    const p = currentPeriod(f(['2026-12-06T13:00:00Z', '2026-12-06T14:00:00Z', '2026-12-06T15:00:00Z']));
    expect(p!.start).toBe('2026-12-06T14:00:00Z');
  });

  test('the last period covers one hour', () => {
    jest.useFakeTimers({ now: new Date('2026-12-06T15:30:00Z') });
    expect(currentPeriod(f(['2026-12-06T14:00:00Z', '2026-12-06T15:00:00Z']))!.start).toBe('2026-12-06T15:00:00Z');
  });

  test('falls back to the first period when now is outside the forecast', () => {
    jest.useFakeTimers({ now: new Date('2027-01-01T00:00:00Z') });
    expect(currentPeriod(f(['2026-12-06T14:00:00Z']))!.start).toBe('2026-12-06T14:00:00Z');
    expect(currentPeriod(f([]))).toBeUndefined();
  });
});
