/** Foreground GPS via @capacitor/geolocation (the browser's geolocation on web). */
import { Capacitor } from '@capacitor/core';
import { Geolocation, type Position } from '@capacitor/geolocation';

export type Fix = {
  lon: number;
  lat: number;
  accuracy: number | null;
  altitude: number | null;
  /** Accuracy of the altitude in meters, when the device gives one (optional: fakes and older callers leave it out). */
  altitudeAccuracy?: number | null;
  heading: number | null;
  speed: number | null;
  time: number;
};

const toFix = (p: Position): Fix => ({
  lon: p.coords.longitude,
  lat: p.coords.latitude,
  accuracy: p.coords.accuracy ?? null,
  altitude: p.coords.altitude ?? null,
  altitudeAccuracy: p.coords.altitudeAccuracy ?? null,
  heading: p.coords.heading ?? null,
  speed: p.coords.speed ?? null,
  time: p.timestamp,
});

/** Ask for location permission if needed. True when we may read the location. */
export async function ensureLocationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) {
    if (!('geolocation' in navigator)) return false;
    // refused before (Safari, Chrome): no prompt will come, so don't wait for a fix that never does
    try {
      const st = await navigator.permissions?.query({ name: 'geolocation' as PermissionName });
      if (st?.state === 'denied') return false;
    } catch {
      // no Permissions API for geolocation (older Safari): the watch's error says it instead
    }
    return true;
  }
  try {
    let st = await Geolocation.checkPermissions();
    if (st.location !== 'granted' && st.coarseLocation !== 'granted') st = await Geolocation.requestPermissions();
    return st.location === 'granted' || st.coarseLocation === 'granted';
  } catch {
    return false;
  }
}

/** A cached fix no older than `maxAgeMs`, if the phone has one (instant, works offline). */
export async function lastKnownFix(maxAgeMs: number): Promise<Fix | null> {
  try {
    return toFix(await Geolocation.getCurrentPosition({ enableHighAccuracy: false, maximumAge: maxAgeMs, timeout: 1500 }));
  } catch {
    return null;
  }
}

export async function currentFix(highAccuracy = false, timeoutMs = 15000): Promise<Fix | null> {
  try {
    return toFix(await Geolocation.getCurrentPosition({ enableHighAccuracy: highAccuracy, maximumAge: 0, timeout: timeoutMs }));
  } catch {
    return null;
  }
}

/** Live position updates. Returns a function that stops them. */
export function watchFix(onFix: (f: Fix) => void, onError?: (e: unknown) => void): () => void {
  let id: string | null = null;
  let stopped = false;
  // Android: without `interval` the plugin asks for a fix only every `timeout` (30 s), and caps it at
  // one per 5 s; the map then jumped tens of meters at a time while walking. Once a second, like a GPS.
  Geolocation.watchPosition({ enableHighAccuracy: true, maximumAge: 2000, timeout: 30000, interval: 1000, minimumUpdateInterval: 1000 }, (p, err) => {
    if (err) onError?.(err);
    else if (p) onFix(toFix(p));
  }).then((wid) => {
    if (stopped) void Geolocation.clearWatch({ id: wid });
    else id = wid;
  }, onError);
  return () => {
    stopped = true;
    if (id) void Geolocation.clearWatch({ id });
  };
}
