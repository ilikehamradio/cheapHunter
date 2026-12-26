/**
 * The device's position for the on-map "you are here" indicator and follow mode,
 * plus the compass heading. One shared GPS watch for the whole app.
 */
import { onScopeDispose, ref, shallowRef } from 'vue';
import { ensureLocationPermission, lastKnownFix, watchFix } from '../lib/platform/location';

/**
 * `course`: direction of travel from GPS (degrees), only while actually moving. The rest, for the GPS page
 * (src/views/GpsPage.vue), when the device gives them: `altitude` and `altitudeAccuracy` (m) and the raw `heading`.
 */
export type MyLocation = {
  coord: [number, number];
  accuracy: number | null;
  timestamp: number;
  course: number | null;
  speed: number | null;
  altitude?: number | null;
  altitudeAccuracy?: number | null;
  heading?: number | null;
};
export type MyLocationStatus = 'pending' | 'denied' | 'ok' | 'unavailable';
/** One point of the GPS page's accuracy sparkline: when the fix was taken and its accuracy (m, or null). */
export type AccuracySample = { t: number; accuracy: number | null };

/** How much accuracy history the GPS page's sparkline keeps (in memory only, never saved). */
export const HISTORY_MS = 5 * 60e3;

const location = shallowRef<MyLocation | null>(null);
const status = ref<MyLocationStatus>('pending');
/** True while the shared GPS watch runs (some screen asked for the location). */
const watching = ref(false);
/** The last HISTORY_MS of fixes' accuracy, while the watch runs. Memory only. */
const history = shallowRef<AccuracySample[]>([]);
let users = 0;
let stop: (() => void) | null = null;

function record(t: number, accuracy: number | null) {
  const from = t - HISTORY_MS;
  const kept = history.value.filter((s) => s.t >= from && s.t < t);
  kept.push({ t, accuracy });
  history.value = kept;
}

async function startWatch() {
  if (!(await ensureLocationPermission())) {
    status.value = 'denied';
    return;
  }
  if (!users || stop) return;
  const last = await lastKnownFix(10 * 60e3);
  // left (or another start won the race) while waiting: start nothing, or one watch would never be stopped
  if (!users || stop) return;
  if (last && !location.value) {
    location.value = {
      coord: [last.lon, last.lat],
      accuracy: last.accuracy,
      timestamp: last.time,
      course: null,
      speed: null,
      altitude: last.altitude,
      altitudeAccuracy: last.altitudeAccuracy ?? null,
      heading: null,
    };
    status.value = 'ok';
  }
  watching.value = true;
  stop = watchFix(
    (f) => {
      const moving = f.speed !== null && f.speed > 0.7 && f.heading !== null && Number.isFinite(f.heading);
      location.value = {
        coord: [f.lon, f.lat],
        accuracy: f.accuracy,
        timestamp: f.time,
        course: moving ? f.heading : null,
        speed: f.speed,
        altitude: f.altitude,
        altitudeAccuracy: f.altitudeAccuracy ?? null,
        heading: f.heading,
      };
      status.value = 'ok';
      record(f.time, f.accuracy);
    },
    (e) => {
      // refused (the web app: the browser's own prompt, or Safari's settings): say so, with how to allow it, rather
      // than "waiting for a GPS fix" forever; this watch is done, a tap asks again (retryLocation)
      if (isPermissionDenied(e)) {
        stop?.();
        stop = null;
        watching.value = false;
        status.value = 'denied';
      } else if (status.value !== 'ok') status.value = 'unavailable';
    },
  );
}

/** A location error that means permission was refused: the browser's PERMISSION_DENIED (code 1), or the plugin's words. */
export function isPermissionDenied(e: unknown): boolean {
  const err = e as { code?: unknown; message?: unknown } | null;
  if (err && err.code === 1) return true;
  return typeof err?.message === 'string' && /permission|denied/i.test(err.message);
}

/**
 * Location was refused: ask again (from a tap). Android shows its prompt again unless the user refused it for good,
 * and then answers at once. True when location may be read now (the watch is started).
 */
export async function retryLocation(): Promise<boolean> {
  if (status.value !== 'denied') return true;
  status.value = 'pending';
  await startWatch();
  return (status.value as MyLocationStatus) !== 'denied'; // startWatch may have changed it
}

/**
 * Keep the shared GPS watch on until the returned function is called (once; more calls do nothing). Counted with
 * every other user, so releasing never stops a watch the map or a track still needs.
 */
export function holdMyLocation(): () => void {
  if (users++ === 0) void startWatch();
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--users === 0) {
      stop?.();
      stop = null;
      watching.value = false;
    }
  };
}

/** Tests: act as a fresh app launch (the location state lives for the whole app, so it outlived each test). */
export function resetMyLocationForTests() {
  stop?.();
  stop = null;
  users = 0;
  location.value = null;
  status.value = 'pending';
  watching.value = false;
  history.value = [];
}

export function useMyLocation() {
  onScopeDispose(holdMyLocation());
  return { location, status };
}

/**
 * The shared location and whether the GPS watch is on, read only: unlike useMyLocation() this never starts the
 * GPS, so a screen can show how good the fix is without costing battery.
 */
export function peekMyLocation() {
  return { location, status, watching, history };
}

/**
 * Compass heading in degrees from true/magnetic north, or null without a compass.
 * Android WebView: `deviceorientationabsolute` (alpha counts counter-clockwise).
 * iOS: `webkitCompassHeading`.
 */
let compassAsked = false;
/**
 * iOS only lets a page read the compass after the user allows "Motion & Orientation" access,
 * and the prompt has to come from a tap. Call this from tap handlers; elsewhere it's a no-op.
 */
export function requestCompassPermission() {
  const D = (globalThis as { DeviceOrientationEvent?: { requestPermission?: () => Promise<string> } }).DeviceOrientationEvent;
  if (compassAsked || typeof D?.requestPermission !== 'function') return;
  compassAsked = true;
  D.requestPermission().catch(() => {
    compassAsked = false;
  });
}

/** How long the compass smoothing takes to follow a turn (ms). Longer = steadier but laggier. */
const HEADING_SMOOTH_MS = 220;

export function useHeading() {
  const heading = ref<number | null>(null);
  // Compass readings jitter by a few degrees at sensor rate (~60/s). Average them as a direction
  // (sine / cosine, so 359° and 1° average to 0°, not 180°), weighted by time.
  let sx = 0;
  let sy = 0;
  let lastAt = 0;
  let lastSet = 0;
  const onOrient = (e: DeviceOrientationEvent & { webkitCompassHeading?: number }) => {
    let h: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && e.alpha !== null) h = (360 - e.alpha) % 360;
    if (h === null || !Number.isFinite(h)) return;
    // adjust for screen rotation
    const angle = screen.orientation?.angle ?? 0;
    const rad = (((h + angle) % 360) * Math.PI) / 180;
    const now = performance.now();
    if (!lastAt || now - lastAt > 2000) {
      sx = Math.sin(rad);
      sy = Math.cos(rad);
    } else {
      const k = 1 - Math.exp(-(now - lastAt) / HEADING_SMOOTH_MS);
      sx += (Math.sin(rad) - sx) * k;
      sy += (Math.cos(rad) - sy) * k;
    }
    lastAt = now;
    if (now - lastSet < 33) return; // ~30 updates a second is plenty for the screen
    lastSet = now;
    heading.value = ((Math.atan2(sx, sy) * 180) / Math.PI + 360) % 360;
  };
  const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  window.addEventListener(evt, onOrient as EventListener);
  onScopeDispose(() => window.removeEventListener(evt, onOrient as EventListener));
  return heading;
}
