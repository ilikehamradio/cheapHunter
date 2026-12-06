/**
 * GPS track recording. Uses a background location task so recording keeps
 * going with the screen off.
 */
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { create } from 'zustand';
import { getDb, kvGet, kvSet, uid } from './db';
import { distanceM } from './geo';

export const TRACK_TASK = 'cheaphunter-track';
const ACTIVE_KEY = 'activeTrack';

type Active = { id: string; last?: [number, number] };

async function appendPoints(locations: Location.LocationObject[]) {
  const active = (await kvGet<Active>(ACTIVE_KEY))?.value;
  if (!active) return;
  const db = await getDb();
  let last = active.last;
  let added = 0;
  for (const l of locations) {
    const p: [number, number] = [l.coords.longitude, l.coords.latitude];
    if (l.coords.accuracy && l.coords.accuracy > 50) continue; // skip junk fixes
    if (last) {
      const d = distanceM(last, p);
      if (d < 3) continue;
      added += d;
    }
    await db.runAsync(
      'INSERT INTO track_points (track_id, t, lat, lon, alt, acc) VALUES (?, ?, ?, ?, ?, ?)',
      active.id, l.timestamp, p[1], p[0], l.coords.altitude ?? null, l.coords.accuracy ?? null,
    );
    last = p;
  }
  if (added) await db.runAsync('UPDATE tracks SET distance = distance + ? WHERE id = ?', added, active.id);
  await kvSet(ACTIVE_KEY, { ...active, last });
  useTracking.getState().bump();
}

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(TRACK_TASK, async ({ data, error }) => {
  if (error || !data) return;
  await appendPoints(data.locations);
});

type TrackingState = {
  activeId: string | null;
  version: number;
  bump: () => void;
  init: () => Promise<void>;
  start: () => Promise<void>;
  stop: () => Promise<void>;
};

export const useTracking = create<TrackingState>((set, get) => ({
  activeId: null,
  version: 0,
  bump: () => set((s) => ({ version: s.version + 1 })),
  init: async () => {
    const a = (await kvGet<Active | null>(ACTIVE_KEY))?.value;
    if (a && (await Location.hasStartedLocationUpdatesAsync(TRACK_TASK).catch(() => false))) set({ activeId: a.id });
  },
  start: async () => {
    const fg = await Location.requestForegroundPermissionsAsync();
    if (fg.status !== 'granted') throw new Error('Location permission is required to record a track.');
    const bg = await Location.requestBackgroundPermissionsAsync().catch(() => null);
    const db = await getDb();
    const id = uid();
    const name = `Track ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    await db.runAsync('INSERT INTO tracks (id, name, color, started) VALUES (?, ?, ?, ?)', id, name, '#ff3b30', Date.now());
    await kvSet(ACTIVE_KEY, { id });
    await Location.startLocationUpdatesAsync(TRACK_TASK, {
      accuracy: Location.Accuracy.BestForNavigation,
      distanceInterval: 5,
      timeInterval: 5000,
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.Fitness,
      showsBackgroundLocationIndicator: true,
      foregroundService: {
        notificationTitle: 'Cheap Hunter is recording your track',
        notificationBody: bg?.status === 'granted' ? 'Tap to return to the map' : 'Keep the app open to record',
        notificationColor: '#2f5d3a',
      },
    });
    set({ activeId: id });
  },
  stop: async () => {
    const id = get().activeId;
    await Location.stopLocationUpdatesAsync(TRACK_TASK).catch(() => {});
    if (id) {
      const db = await getDb();
      await db.runAsync('UPDATE tracks SET ended = ? WHERE id = ?', Date.now(), id);
    }
    await kvSet(ACTIVE_KEY, null);
    set({ activeId: null, version: get().version + 1 });
  },
}));

export type TrackRow = { id: string; name: string; color: string; started: number; ended: number | null; distance: number; visible: number };

export async function listTracks() {
  const db = await getDb();
  return db.getAllAsync<TrackRow>('SELECT * FROM tracks ORDER BY started DESC');
}

export async function trackCoords(id: string): Promise<{ t: number; lat: number; lon: number; alt: number | null }[]> {
  const db = await getDb();
  return db.getAllAsync('SELECT t, lat, lon, alt FROM track_points WHERE track_id = ? ORDER BY t', id);
}

export async function visibleTracksGeoJSON(): Promise<GeoJSON.FeatureCollection> {
  const db = await getDb();
  const tracks = await db.getAllAsync<TrackRow>('SELECT * FROM tracks WHERE visible = 1');
  const features: GeoJSON.Feature[] = [];
  for (const t of tracks) {
    const pts = await db.getAllAsync<{ lat: number; lon: number }>(
      'SELECT lat, lon FROM track_points WHERE track_id = ? ORDER BY t', t.id,
    );
    if (pts.length < 2) continue;
    features.push({
      type: 'Feature',
      id: t.id,
      properties: { id: t.id, color: t.color, name: t.name },
      geometry: { type: 'LineString', coordinates: pts.map((p) => [p.lon, p.lat]) },
    });
  }
  return { type: 'FeatureCollection', features };
}
