/**
 * The device's position for the on-map "you are here" indicator and follow mode.
 * Uses expo-location directly (MapLibre's own location layer never reports a fix in
 * this setup), starting from the last known fix so the dot appears immediately.
 */
import * as Location from 'expo-location';
import { useEffect, useState } from 'react';

export type MyLocation = { coord: [number, number]; accuracy: number | null; timestamp: number };
export type MyLocationStatus = 'pending' | 'denied' | 'ok' | 'unavailable';

export function useMyLocation() {
  const [location, setLocation] = useState<MyLocation | null>(null);
  const [status, setStatus] = useState<MyLocationStatus>('pending');

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    const accept = (p: Location.LocationObject) => {
      if (cancelled) return;
      setLocation({ coord: [p.coords.longitude, p.coords.latitude], accuracy: p.coords.accuracy ?? null, timestamp: p.timestamp });
      setStatus('ok');
    };
    (async () => {
      const perm = await Location.requestForegroundPermissionsAsync().catch(() => null);
      if (cancelled) return;
      if (perm?.status !== 'granted') {
        setStatus('denied');
        return;
      }
      const last = await Location.getLastKnownPositionAsync().catch(() => null);
      if (last) accept(last);
      try {
        sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, distanceInterval: 2, timeInterval: 2000 },
          accept,
          () => !cancelled && setStatus((s) => (s === 'ok' ? s : 'unavailable')),
        );
        if (cancelled) sub.remove();
      } catch {
        if (!cancelled) setStatus((s) => (s === 'ok' ? s : 'unavailable'));
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);

  return { location, status };
}

/** Compass heading in degrees (true north when available), or null if the device has no compass. */
export function useHeading(enabled: boolean) {
  const [heading, setHeading] = useState<number | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    let lastSet = 0;
    Location.watchHeadingAsync((h) => {
      const v = h.trueHeading >= 0 ? h.trueHeading : h.magHeading;
      const now = Date.now();
      if (v < 0 || h.accuracy === 0 || now - lastSet < 150) return; // throttle; ignore uncalibrated
      lastSet = now;
      if (!cancelled) setHeading(v);
    })
      .then((s) => (cancelled ? s.remove() : (sub = s)))
      .catch(() => {});
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [enabled]);
  return heading;
}
