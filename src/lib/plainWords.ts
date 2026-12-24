/**
 * The forecast in plain words, word for word the same as the CheapHunter Forecast web app
 * (src/chforecast/webapp/plain.js on the server: oddsWords, oddsLead, weatherWords, hourSpan, sitLink), so the app and the
 * server's own pages say the same thing. No "×2.6" and no air pressure.
 */

/** Odds compared with a usual stretch of shooting light (2.6 = 2.6 times as likely): a whole number of times from 1.75 up, plain words below that. */
export function oddsWords(r: number): string {
  if (!(r > 0)) return 'much worse than usual';
  if (r >= 1.75) return `${Math.round(r)} times better than usual`;
  if (r >= 1.15) return 'better than usual';
  if (r > 0.87) return 'about usual';
  if (r >= 0.6) return 'a bit worse than usual';
  if (r >= 0.35) return 'about half as good as usual';
  return 'much worse than usual';
}

/** First letter upper case: "Better than usual". */
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A color band (1 slow .. 5 best) as a lead-in: "Best time: 3 times better than usual". */
export function oddsLead(q: number, r: number): string {
  const w = oddsWords(r);
  if (q >= 5) return `Best time: ${w}`;
  if (q === 4) return `Good time: ${w}`;
  if (q <= 2) return `Slow: ${w}`;
  return cap(w);
}

/** The web app's color band for a ratio (app.js qOfRatio): 1 slow .. 5 best. */
export const qOfRatio = (r: number) => (r < 0.6 ? 1 : r < 0.87 ? 2 : r < 1.15 ? 3 : r < 2 ? 4 : 5);

export type WeatherHour = { temp_f?: number | null; cloud_pct?: number | null; precip_in?: number | null; wind_mph?: number | null };

/** One hour's weather as short pieces: ["27°F", "cloudy", "light wind"]. No air pressure: the forecast model doesn't use it. */
export function weatherWords(fh: WeatherHour | null | undefined): string[] {
  if (!fh || fh.temp_f == null) return [];
  const out = [`${Math.round(fh.temp_f)}°F`];
  if (fh.precip_in != null && fh.precip_in >= 0.01) out.push(fh.temp_f <= 32 ? 'snow' : 'rain');
  else if (fh.cloud_pct != null) out.push(fh.cloud_pct >= 70 ? 'cloudy' : fh.cloud_pct >= 30 ? 'partly cloudy' : 'clear');
  if (fh.wind_mph != null) out.push(fh.wind_mph < 4 ? 'calm' : fh.wind_mph < 12 ? 'light wind' : fh.wind_mph < 20 ? 'breezy' : 'windy');
  return out;
}

/** "7–8 AM", "11 AM–12 PM": the clock hour h (0-23) to the next one. */
export function hourSpan(h: number): string {
  const n = (h + 1) % 24;
  const ap = (x: number) => (x < 12 ? 'AM' : 'PM');
  const c = (x: number) => x % 12 || 12;
  return ap(h) === ap(n) ? `${c(h)}–${c(n)} ${ap(n)}` : `${c(h)} ${ap(h)}–${c(n)} ${ap(n)}`;
}

/**
 * The link on a best-sit card, by the hour the sit starts (h, 0-23): "See this morning ›" for a 7 AM sit, "See this
 * evening ›" for one at 4 PM; night sits get "See these hours ›".
 */
export function sitLink(h: number): string {
  const part = h >= 4 && h < 11 ? 'this morning' : h >= 11 && h < 15 ? 'this afternoon' : h >= 15 && h < 20 ? 'this evening' : 'these hours';
  return `See ${part} \u203a`;
}
