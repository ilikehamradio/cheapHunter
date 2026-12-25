/**
 * The scent cone's wind, kept fresh while the cone is on (see MapPage and docs/howto/show-your-scent-cone.md).
 *
 * - Turned on (or moved to another weather cell): a saved copy shows at once, so the cone draws with no wait; a copy
 *   that isn't fresh is then refreshed in the background while there's signal.
 * - Each hour (when the weather service's next hourly period begins), the next hour's wind is taken from the forecast
 *   already in hand, and the forecast is asked for again only if the saved copy is over 30 minutes old (lib/weather.ts).
 * - Back in the app, and when the connection comes back: refreshed the same way. Several triggers at once make one
 *   request (one at a time; a copy under 30 minutes old is used as is), so the weather service is asked about hourly.
 * - Wind from a saved copy that couldn't be refreshed (no signal, the weather service down) says so with its time:
 *   `asOf` is when that copy was fetched ("Wind as of 6:42 AM"). While a refresh is still on its way (with signal),
 *   the label waits a moment, so it doesn't blink on and off on every start.
 */
import { savedAtLabel } from './savedCopy';
import { currentPeriod, getForecast, type Forecast, type HourlyPeriod } from './weather';

export type ConeWind = {
  period: HourlyPeriod;
  /** When the saved copy this wind comes from was fetched, if it couldn't be refreshed; null when it's fresh. */
  asOf: number | null;
};

type ForecastResult = Awaited<ReturnType<typeof getForecast>>;

export type ConeWindDeps = {
  getForecast?: (lat: number, lon: number, preferCache?: boolean) => Promise<ForecastResult>;
  online?: () => boolean;
  now?: () => number;
};

/** How long a refresh (with signal) may take before the wind shown from a saved copy is labeled with its time. */
export const LABEL_GRACE_MS = 3000;
/** Past an hour boundary by this much, so the next hourly period has surely begun. */
export const HOUR_SLACK_MS = 2000;
/** No boundary ahead (the forecast ran out): look again after an hour. */
const NO_BOUNDARY_MS = 3600e3;

/** When the hourly period covering `now` ends (the next one begins), or null when the forecast has run out. */
export function nextBoundary(f: Forecast, now: number): number | null {
  const starts = f.hourly.map((h) => Date.parse(h.start)).filter((s) => Number.isFinite(s));
  if (!starts.length) return null;
  const ahead = [...starts, starts[starts.length - 1] + 3600e3].filter((s) => s > now);
  return ahead.length ? Math.min(...ahead) : null;
}

/** When the saved copy is from: "6:42 AM" today, "6:42 AM Tue" for an older copy. */
export function windAsOfTime(ms: number, now = Date.now()): string {
  const d = new Date(ms);
  const today = new Date(now);
  const sameDay = d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  return sameDay ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : savedAtLabel(ms, now);
}

/**
 * The label's words: "Wind as of 6:42 AM". On a narrow phone (360 px and below) the label shows just "as of 6:42 AM"
 * (MapPage hides the "Wind " word), so it stays on one line beside "From: …", clear of the map buttons' labels.
 */
export const windAsOfLabel = (ms: number, now = Date.now()) => `Wind as of ${windAsOfTime(ms, now)}`;

export type ConeWindController = {
  /** The cone starts in this weather cell (turned on, or moved to another cell). Keeps the wind shown until it's in. */
  start(lat: number, lon: number): Promise<void>;
  /** Back in the app, or the connection came back: refresh if the copy is old (one request for several triggers). */
  refresh(): Promise<void>;
  /** The cone was turned off. */
  stop(): void;
};

/**
 * - onWind: the wind to show (the cone is drawn from it, in place).
 * - onNone: nothing usable is saved for where the cone starts and none could be fetched, with no wind shown yet.
 */
export function createConeWind(onWind: (w: ConeWind) => void, onNone: () => void, deps: ConeWindDeps = {}): ConeWindController {
  const get = deps.getForecast ?? getForecast;
  const online = deps.online ?? (() => typeof navigator === 'undefined' || navigator.onLine !== false);
  const now = deps.now ?? Date.now;
  let at: { lat: number; lon: number } | null = null;
  let seq = 0;
  let last: { forecast: Forecast; asOf: number | null } | null = null;
  let shown: ConeWind | null = null;
  let hourTimer: ReturnType<typeof setTimeout> | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let inflight: Promise<void> | null = null;

  const clearGrace = () => {
    if (graceTimer) clearTimeout(graceTimer);
    graceTimer = null;
  };
  const emit = (w: ConeWind) => {
    shown = w;
    onWind(w);
  };
  /** Show the hour's wind from the forecast in hand; false when it has none for now. */
  function show(holdLabel: boolean): boolean {
    if (!last) return false;
    const p = currentPeriod(last.forecast, now());
    if (!p || p.windFromDeg == null) {
      // the copy ran out of hours: keep what's shown, now labeled as the saved copy it is
      if (shown && last.asOf != null && shown.asOf == null) emit({ ...shown, asOf: last.asOf });
      return false;
    }
    clearGrace();
    const asOf = last.asOf;
    if (asOf != null && holdLabel) {
      // a refresh is on its way: the label waits a moment (then shows, if the refresh is slow or fails)
      emit({ period: p, asOf: shown?.asOf ?? null });
      const mine = seq;
      graceTimer = setTimeout(() => {
        graceTimer = null;
        if (mine === seq && shown && last?.asOf === asOf) emit({ ...shown, asOf });
      }, LABEL_GRACE_MS);
    } else emit({ period: p, asOf });
    return true;
  }
  function scheduleHour() {
    if (hourTimer) clearTimeout(hourTimer);
    hourTimer = null;
    if (!at || !last) return;
    const t = now();
    const next = nextBoundary(last.forecast, t);
    const wait = next === null ? NO_BOUNDARY_MS : Math.max(0, next - t) + HOUR_SLACK_MS;
    hourTimer = setTimeout(() => {
      hourTimer = null;
      show(false); // the next hour's wind at once, from the copy in hand
      scheduleHour();
      void refresh();
    }, wait);
  }
  const take = (res: ForecastResult) => {
    if (!res) return;
    last = { forecast: res.forecast, asOf: res.stale ? res.fetched : null };
  };

  async function start(lat: number, lon: number) {
    const mine = ++seq;
    at = { lat, lon };
    inflight = null;
    let res: ForecastResult;
    try {
      res = await get(lat, lon, true);
    } catch {
      res = null;
    }
    if (mine !== seq) return;
    take(res);
    // a copy that isn't fresh: shown now, refreshed in the background while there's signal
    const willRefresh = !!res && res.stale && online();
    const ok = !!res && show(willRefresh);
    scheduleHour(); // (also when nothing showed: the next hour may have wind, and a return to the app tries again)
    if (willRefresh) return refresh();
    // nothing usable for where the cone starts: a wind already shown (another cell, a few miles off) stays as a guide
    if (!ok && !shown) onNone();
  }

  function refresh(): Promise<void> {
    if (!at) return Promise.resolve();
    if (inflight) return inflight;
    const mine = seq;
    const { lat, lon } = at;
    const run = (async () => {
      let res: ForecastResult = null;
      try {
        res = await get(lat, lon, false);
      } catch {
        // nothing saved and no signal: keep what's shown
      }
      if (mine !== seq) return;
      if (res) take(res);
      if (!show(false) && !shown) onNone();
      scheduleHour();
    })();
    inflight = run;
    void run.finally(() => {
      if (inflight === run) inflight = null;
    });
    return run;
  }

  function stop() {
    seq++;
    at = null;
    last = null;
    shown = null;
    inflight = null;
    clearGrace();
    if (hourTimer) clearTimeout(hourTimer);
    hourTimer = null;
  }

  return { start, refresh, stop };
}
