/**
 * Hourly forecast from the National Weather Service (api.weather.gov — free,
 * public, no API key). The last forecast for each area is cached in SQLite so
 * wind direction and the scent cone still work after you lose signal.
 */
import { kvGet, kvSet, kvTrimPrefix } from './db';
import { cardinalToDeg } from './geo';
import { getJson, HttpError } from './platform/http';
import { USER_AGENT } from './sources';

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
  /** start: when the period begins (ISO); missing in copies saved by older versions. */
  daily: { name: string; start?: string; temp: number; tempUnit: string; wind: string; short: string; detailed: string }[];
};

const UA = { 'User-Agent': USER_AGENT, Accept: 'application/geo+json' };

async function getWx(url: string) {
  try {
    return await getJson(url, { headers: UA, timeoutMs: 20000 });
  } catch (e) {
    if (e instanceof HttpError) throw new Error(`Weather service HTTP ${e.status}`);
    throw e;
  }
}

const CACHE_PREFIX = 'wx:';
/** Areas whose last forecast is kept for offline use; the oldest go first. */
export const MAX_SAVED_AREAS = 10;
/** A saved forecast newer than this is used as is, without asking again. */
const FRESH_MS = 30 * 60 * 1000;

const cacheKey = (lat: number, lon: number) => `${CACHE_PREFIX}${lat.toFixed(1)},${lon.toFixed(1)}`;

/**
 * The forecast for an area: a saved copy under 30 minutes old, else a fresh one (saved for offline use), else the
 * last saved copy marked stale (no signal, a timeout, the weather service down). Throws only with nothing saved.
 * - preferCache: use any saved copy without asking (the map's scent cone).
 * - force: ask now even if the saved copy is recent (pull to refresh, signal back).
 */
export async function getForecast(
  lat: number,
  lon: number,
  preferCache = false,
  force = false,
): Promise<{ forecast: Forecast; stale: boolean; fetched: number } | null> {
  const key = cacheKey(lat, lon);
  const cached = await kvGet<Forecast>(key);
  const fresh = !!cached && Date.now() - cached.updated < FRESH_MS;
  if (cached && !force && (fresh || preferCache)) return { forecast: cached.value, stale: !fresh, fetched: cached.value.fetched ?? cached.updated };
  try {
    const pt = await getWx(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`);
    const p = pt.properties;
    const [hourly, daily] = await Promise.all([getWx(p.forecastHourly), getWx(p.forecast)]);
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
        start: typeof d.startTime === 'string' ? d.startTime : undefined,
        temp: d.temperature,
        tempUnit: d.temperatureUnit,
        wind: `${d.windDirection} ${d.windSpeed}`,
        short: d.shortForecast,
        detailed: d.detailedForecast,
      })),
    };
    await kvSet(key, forecast);
    await kvTrimPrefix(CACHE_PREFIX, MAX_SAVED_AREAS);
    return { forecast, stale: false, fetched: forecast.fetched };
  } catch (e) {
    if (cached) return { forecast: cached.value, stale: true, fetched: cached.value.fetched ?? cached.updated };
    throw e;
  }
}

/**
 * The hourly period covering "now", or the first one when the forecast starts later. Undefined once every hour
 * has passed (an old saved copy): its wind isn't "now" anymore.
 */
export function currentPeriod(f: Forecast, now = Date.now()): HourlyPeriod | undefined {
  const hit = f.hourly.find((h, i) => {
    const s = Date.parse(h.start);
    const e = f.hourly[i + 1] ? Date.parse(f.hourly[i + 1].start) : s + 3600e3;
    return now >= s && now < e;
  });
  if (hit) return hit;
  const first = f.hourly[0];
  return first && now < Date.parse(first.start) ? first : undefined;
}

/** Whether an hourly period has fully passed. */
export const hourPassed = (h: HourlyPeriod, now = Date.now()) => Date.parse(h.start) + 3600e3 <= now;

const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

/**
 * The daily forecast for a date: by the period's own date, whatever it is called (today's are "Today", "This Afternoon"
 * or "Tonight", a holiday's "Christmas Day"), the day's before the night's. So an old saved copy's Tuesday never stands
 * in for next week's. Copies without dates: by weekday name, within the week after they were fetched.
 */
export function dailyFor(f: Forecast, date: Date): Forecast['daily'][number] | undefined {
  const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
  const fetchedDay = new Date(f.fetched);
  fetchedDay.setHours(0, 0, 0, 0);
  const daysAfter = (date.getTime() - fetchedDay.getTime()) / 86400e3;
  const those = f.daily.filter((x) => {
    if (x.start) return dayKey(new Date(x.start)) === dayKey(date);
    if (!x.name || daysAfter < 0 || daysAfter >= 7) return false;
    return x.name.replace(/ Night$/, '') === weekday || (daysAfter < 1 && /^(today|tonight|overnight|this )/i.test(x.name));
  });
  return those.find((x) => !/night/i.test(x.name ?? '')) ?? those[0];
}
