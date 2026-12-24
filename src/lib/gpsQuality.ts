/**
 * How much to trust the coordinates the GPS gives right now, in plain words, for the GPS pill
 * (src/components/GpsMeter.vue).
 *
 * Phones (Android, iPhone, browsers) don't tell an app how many satellites they see or how strong the signal is;
 * they give an accuracy radius in meters with each fix (Android: the circle the true position is inside about 68%
 * of the time) and the time of the fix. The rating is built from those two only.
 *
 * - Good, up to 10 m (about 33 ft): what a phone gets under open sky or light cover (typically 3 to 8 m). Close
 *   enough to walk back to a stand, a tree or a blood spot.
 * - Fair, up to 30 m (about 100 ft): usual under heavy leaves, in a hollow or beside a bluff. Fine for finding your
 *   way, but a spot you mark may be a few trees off.
 * - Poor, over 30 m: the phone is guessing (bounced signals, or Wi-Fi or cell towers instead of satellites). Over
 *   50 m, track recording already skips the point (src/lib/tracking.ts).
 * - No fix: no position yet, or none for STALE_MS. Fixes come about once a second while the GPS is on, so 15 s
 *   with none means the signal is lost, and the last position may be old. Browsers (the web app) may send a new
 *   fix only when you move, so there it takes STALE_WEB_MS: a hunter sitting still in a stand isn't told "No fix".
 */

import type { Units } from './geo';

export type GpsLevel = 'good' | 'fair' | 'poor' | 'none' | 'off';

export const GOOD_M = 10;
export const FAIR_M = 30;
export const STALE_MS = 15_000;
export const STALE_WEB_MS = 120_000;

export type GpsReading = {
  /** Accuracy radius of the last fix in meters (null: the phone didn't say). */
  accuracy: number | null;
  /** When the last fix was taken (ms since 1970), or null with no fix yet. */
  timestamp: number | null;
  /** Location refused for the app (or not available in this browser). */
  denied?: boolean;
};

export type GpsQuality = {
  level: GpsLevel;
  /** Short word for the pill. */
  label: string;
  /** Accuracy in meters, rounded, or null (no fix, or the phone didn't say). */
  accuracyM: number | null;
  /** Age of the last fix in ms (never negative), or null with none. */
  ageMs: number | null;
  /** One plain sentence on what to do, shown on the GPS page. */
  tip: string;
};

const TIPS: Record<GpsLevel, string> = {
  good: 'GPS is close. A good time to mark a spot.',
  fair: 'Under heavy cover GPS can drift. Stand still for a moment or step into an opening.',
  poor: 'GPS is guessing. Stand still for a moment, hold the phone up, or step into an opening.',
  none: 'No GPS fix. Make sure location is on, then stand still in an opening for a minute.',
  off: 'Location is off for Cheap Hunter. Tap My location to allow it.',
};
const LABELS: Record<GpsLevel, string> = { good: 'Good', fair: 'Fair', poor: 'Poor', none: 'No fix', off: 'GPS off' };

export function gpsQuality(r: GpsReading, now: number, staleMs = STALE_MS): GpsQuality {
  const ageMs = r.timestamp === null ? null : Math.max(0, now - r.timestamp);
  const acc = r.accuracy !== null && Number.isFinite(r.accuracy) && r.accuracy >= 0 ? Math.round(r.accuracy) : null;
  let level: GpsLevel;
  if (r.denied && r.timestamp === null) level = 'off';
  else if (ageMs === null || ageMs > staleMs) level = 'none';
  // a fix without an accuracy can't be trusted to be close
  else if (acc === null || acc > FAIR_M) level = 'poor';
  else level = acc > GOOD_M ? 'fair' : 'good';
  const fresh = level !== 'none' && level !== 'off';
  return { level, label: LABELS[level], accuracyM: fresh ? acc : null, ageMs, tip: TIPS[level] };
}

/** The pill's word for each rating: it says "GPS" so nobody reads it as phone signal ("weak", not "poor"). */
const PILL_WORDS: Record<GpsLevel, string> = { good: 'GPS good', fair: 'GPS fair', poor: 'GPS weak', none: 'No GPS fix', off: 'GPS off' };

/**
 * The map's GPS pill, in plain words: "GPS good · within 16 ft", "GPS weak · within 90 ft, wait a moment",
 * "No GPS fix", "GPS off". `distance` formats meters in the user's units (lib/geo formatDistance).
 */
export function gpsPillText(q: Pick<GpsQuality, 'level' | 'accuracyM'>, distance: (m: number) => string): string {
  const word = PILL_WORDS[q.level];
  if (q.level === 'none' || q.level === 'off') return word;
  const within = q.accuracyM === null ? '' : ` · within ${distance(q.accuracyM)}`;
  if (q.level !== 'poor') return `${word}${within}`;
  return within ? `${word}${within}, wait a moment` : `${word} · wait a moment`;
}

/** "2 s ago", "3 min ago". */
export function formatAge(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s ago`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`;
}

/** Plain ways to get a better fix under heavy cover, for the GPS page (src/views/GpsPage.vue). */
export const COVER_TIPS: readonly string[] = [
  'Stand still for half a minute. The phone settles on a better fix when you stop moving.',
  'Step into an opening, a clearing or onto a ridge, away from bluffs and steep hollows.',
  'Hold the phone up, screen to the sky, away from your body and your pack.',
  'Wet leaves and thick evergreens block more than bare trees, so expect less in the rain.',
  'Before you mark a spot you need to find again, wait for Good.',
];

/** Altitude or its accuracy, in feet or meters. */
export function formatAltitude(m: number, units: Units): string {
  return units === 'metric' ? `${Math.round(m)} m` : `${Math.round(m * 3.28084)} ft`;
}

/** Speed from m/s, in mph or km/h. */
export function formatSpeed(mps: number, units: Units): string {
  const v = units === 'metric' ? mps * 3.6 : mps * 2.236936;
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units === 'metric' ? 'km/h' : 'mph'}`;
}

/** A device value that may be missing (null, undefined or NaN): the number, or null. */
export function known(v: number | null | undefined): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
