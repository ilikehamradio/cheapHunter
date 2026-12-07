/**
 * The device's position for the on-map "you are here" indicator and follow mode,
 * plus the compass heading. One shared GPS watch for the whole app.
 */
import { onScopeDispose, ref, shallowRef } from 'vue';
import { ensureLocationPermission, lastKnownFix, watchFix } from '../lib/platform/location';

/** `course`: direction of travel from GPS (degrees), only while actually moving. */
export type MyLocation = { coord: [number, number]; accuracy: number | null; timestamp: number; course: number | null };
export type MyLocationStatus = 'pending' | 'denied' | 'ok' | 'unavailable';

const location = shallowRef<MyLocation | null>(null);
const status = ref<MyLocationStatus>('pending');
let users = 0;
let stop: (() => void) | null = null;

async function startWatch() {
  if (!(await ensureLocationPermission())) {
    status.value = 'denied';
    return;
  }
  if (!users) return;
  const last = await lastKnownFix(10 * 60e3);
  if (last && !location.value) {
    location.value = { coord: [last.lon, last.lat], accuracy: last.accuracy, timestamp: last.time, course: null };
    status.value = 'ok';
  }
  stop = watchFix(
    (f) => {
      const moving = f.speed !== null && f.speed > 0.7 && f.heading !== null && Number.isFinite(f.heading);
      location.value = { coord: [f.lon, f.lat], accuracy: f.accuracy, timestamp: f.time, course: moving ? f.heading : null };
      status.value = 'ok';
    },
    () => {
      if (status.value !== 'ok') status.value = 'unavailable';
    },
  );
}

export function useMyLocation() {
  if (users++ === 0) void startWatch();
  onScopeDispose(() => {
    if (--users === 0) {
      stop?.();
      stop = null;
    }
  });
  return { location, status };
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

export function useHeading() {
  const heading = ref<number | null>(null);
  let lastSet = 0;
  const onOrient = (e: DeviceOrientationEvent & { webkitCompassHeading?: number }) => {
    let h: number | null = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && e.alpha !== null) h = (360 - e.alpha) % 360;
    if (h === null) return;
    // adjust for screen rotation
    const angle = screen.orientation?.angle ?? 0;
    h = (h + angle + 360) % 360;
    const now = Date.now();
    if (now - lastSet < 150) return; // throttle
    lastSet = now;
    heading.value = h;
  };
  const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
  window.addEventListener(evt, onOrient as EventListener);
  onScopeDispose(() => window.removeEventListener(evt, onOrient as EventListener));
  return heading;
}
