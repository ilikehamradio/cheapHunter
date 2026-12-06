/**
 * Hourly forecast from the National Weather Service (api.weather.gov — free,
 * public, no API key). The last forecast for each area is cached in SQLite so
 * wind direction and the scent cone still work after you lose signal.
 */
import { kvGet, kvSet } from './db';
import { cardinalToDeg } from './geo';

export type HourlyPeriod = {
  start: string;
  temp: number;
  tempUnit: string;
  windMph: number;
  windDir: string;
  /** Direction the wind blows FROM, in degrees. */
  windFromDeg: number | null;
  precipPct: number | null;
  humidity: number | null;
  short: string;
  isDay: boolean;
};

export type Forecast = {
  place: string;
  fetched: number;
  hourly: HourlyPeriod[];
  daily: { name: string; temp: number; tempUnit: string; wind: string; short: string; detailed: string }[];
};

const UA = { 'User-Agent': 'CheapHunter/1.0 (hunting map app)', Accept: 'application/geo+json' };

async function getJson(url: string) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { headers: UA, signal: ctrl.signal });
    if (!r.ok) throw new Error(`Weather service HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(t);
  }
}

const cacheKey = (lat: number, lon: number) => `wx:${lat.toFixed(1)},${lon.toFixed(1)}`;

export async function getForecast(lat: number, lon: number, preferCache = false): Promise<{ forecast: Forecast; stale: boolean } | null> {
  const key = cacheKey(lat, lon);
  const cached = await kvGet<Forecast>(key);
  const fresh = cached && Date.now() - cached.updated < 30 * 60 * 1000;
  if (cached && (fresh || preferCache)) return { forecast: cached.value, stale: !fresh };
  try {
    const pt = await getJson(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
    const p = pt.properties;
    const [hourly, daily] = await Promise.all([getJson(p.forecastHourly), getJson(p.forecast)]);
    const rel = p.relativeLocation?.properties;
    const forecast: Forecast = {
      place: rel ? `${rel.city}, ${rel.state}` : `${lat.toFixed(2)}, ${lon.toFixed(2)}`,
      fetched: Date.now(),
      hourly: (hourly.properties.periods ?? []).slice(0, 72).map((h: any) => ({
        start: h.startTime,
        temp: h.temperature,
        tempUnit: h.temperatureUnit,
        windMph: parseInt(String(h.windSpeed), 10) || 0,
        windDir: h.windDirection,
        windFromDeg: cardinalToDeg(h.windDirection ?? ''),
        precipPct: h.probabilityOfPrecipitation?.value ?? null,
        humidity: h.relativeHumidity?.value ?? null,
        short: h.shortForecast,
        isDay: h.isDaytime,
      })),
      daily: (daily.properties.periods ?? []).slice(0, 14).map((d: any) => ({
        name: d.name,
        temp: d.temperature,
        tempUnit: d.temperatureUnit,
        wind: `${d.windDirection} ${d.windSpeed}`,
        short: d.shortForecast,
        detailed: d.detailedForecast,
      })),
    };
    await kvSet(key, forecast);
    return { forecast, stale: false };
  } catch (e) {
    if (cached) return { forecast: cached.value, stale: true };
    throw e;
  }
}

/** The hourly period covering "now" (or the first one). */
export function currentPeriod(f: Forecast): HourlyPeriod | undefined {
  const now = Date.now();
  return f.hourly.find((h, i) => {
    const s = Date.parse(h.start);
    const e = f.hourly[i + 1] ? Date.parse(f.hourly[i + 1].start) : s + 3600e3;
    return now >= s && now < e;
  }) ?? f.hourly[0];
}
