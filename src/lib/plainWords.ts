/**
 * The forecast in plain words, word for word the same as the CheapHunter Forecast web app
 * (src/chforecast/webapp/plain.js on the server: oddsWords, oddsLead, weatherWords, hourSpan, sitLink, perDay), so the app and the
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

/** Monday first, as the web app's plain.js DAYS. */
export const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/**
 * The link on a best-sit card, by the hour the sit starts (h, 0-23) and its day (days from today: 0 today, 1 tomorrow;
 * later days by their name, dayName): "See this morning ›" for a 7 AM sit today, "See tomorrow morning ›",
 * "See Saturday evening ›". Night sits get "See these hours ›", "See tomorrow ›", "See Saturday ›". The same rule as
 * the web app (plain.js sitLink).
 */
export function sitLink(h: number, days = 0, dayName = ''): string {
  const part = h >= 4 && h < 11 ? 'morning' : h >= 11 && h < 15 ? 'afternoon' : h >= 15 && h < 20 ? 'evening' : '';
  const day = !days ? '' : days === 1 ? 'tomorrow' : dayName || 'that day';
  return `See ${!day ? (part ? `this ${part}` : 'these hours') : day + (part ? ` ${part}` : '')} \u203a`;
}

/**
 * sitLink for a sit starting at `start` (the server's local time, "2026-12-26T07:00"), against today's date `today`
 * ("2026-12-25", the phone's local date, as the week grid uses).
 */
export function sitLinkAt(start: string, today: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}))?/.exec(start), t = /^(\d{4})-(\d{2})-(\d{2})/.exec(today);
  if (!m) return sitLink(0);
  const at = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const days = t ? Math.round((at - Date.UTC(+t[1], +t[2] - 1, +t[3])) / 864e5) : 0;
  return sitLink(+(m[4] ?? 0), Math.max(0, days), DAYS[(new Date(at).getUTCDay() + 6) % 7]);
}

/**
 * How often an animal comes, in one unit everywhere: visits a day, as the Season log counts visits. x: visits a day;
 * noun: what's counted ("visit", "deer visit"). 3 -> "3 visits a day", 2.6 -> "about 3 visits a day", 0.5 -> "about 1
 * visit every 2 days", 0.01 -> "less than 1 visit a month". Word for word the web app's plain.js perDay.
 */
export function perDay(x: number, noun = 'visit'): string {
  const many = `${noun}s`, v = Number(x) || 0;
  if (v <= 0) return `no ${many} yet`;
  if (v >= 0.95) {
    const n = Math.round(v), about = Math.abs(v - n) >= 0.05 ? 'about ' : '';
    return `${about}${n.toLocaleString('en-US')} ${n === 1 ? noun : many} a day`;
  }
  const k = Math.round(1 / v);
  return k > 31 ? `less than 1 ${noun} a month` : k < 2 ? `about 1 ${noun} a day` : `about 1 ${noun} every ${k} days`;
}
