/**
 * GPS track recording. Uses @capacitor-community/background-geolocation, which runs
 * a foreground service (with a notification) so recording keeps going with the
 * screen off or the app in the background.
 */
import type { BackgroundGeolocationPlugin, Location } from '@capacitor-community/background-geolocation';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { reactive } from 'vue';
import { colorOrNull, dateOrNull, latOrNull, lonOrNull, numberOrNull } from './backupClean';
import { getDb, kvGet, kvSet, uid } from './db';
import { distanceM } from './geo';
import { ensureLocationPermission, watchFix } from './platform/location';

const BackgroundGeolocation = registerPlugin<BackgroundGeolocationPlugin>('BackgroundGeolocation');
/** App-local plugin (android/.../NotificationPermissionPlugin.java): shows the recording notification on Android 13+. */
const NotificationPermission = registerPlugin<{ request(): Promise<{ granted: boolean }> }>('NotificationPermission');

const ACTIVE_KEY = 'activeTrack';

type Active = { id: string; last?: [number, number] };

export type TrackFix = { lon: number; lat: number; accuracy: number | null; altitude: number | null; time: number };

/** Store new fixes for the active track, skipping junk (>50 m accuracy) and GPS jitter (<3 m). */
export async function appendPoints(fixes: TrackFix[]) {
  const active = (await kvGet<Active | null>(ACTIVE_KEY))?.value;
  if (!active) return;
  const db = await getDb();
  let last = active.last;
  let added = 0;
  for (const l of fixes) {
    const p: [number, number] = [l.lon, l.lat];
    if (l.accuracy && l.accuracy > 50) continue; // skip junk fixes
    if (last) {
      const d = distanceM(last, p);
      if (d < 3) continue;
      added += d;
    }
    await db.run(
      'INSERT INTO track_points (track_id, t, lat, lon, alt, acc) VALUES (?, ?, ?, ?, ?, ?)',
      active.id, l.time, p[1], p[0], l.altitude ?? null, l.accuracy ?? null,
    );
    last = p;
  }
  if (added) await db.run('UPDATE tracks SET distance = distance + ? WHERE id = ?', added, active.id);
  await kvSet(ACTIVE_KEY, { ...active, last });
  tracking.version++;
}

let watcherId: string | null = null;
/** Web app (iPhone home screen): no background service, so record while the app is open. */
let webStop: (() => void) | null = null;

async function startWatcher() {
  if (watcherId || webStop) return;
  if (!Capacitor.isNativePlatform()) {
    if (!(await ensureLocationPermission())) throw new Error('Location is not available in this browser.');
    webStop = watchFix(
      (f) => {
        tracking.error = null;
        void appendPoints([{ lon: f.lon, lat: f.lat, accuracy: f.accuracy, altitude: f.altitude, time: f.time }]);
      },
      (e: any) => {
        if (e?.code === 1) tracking.error = 'Allow location for this site in Settings → Safari (or your browser) to record tracks.';
      },
    );
    return;
  }
  if (Capacitor.getPlatform() === 'android') await NotificationPermission.request().catch(() => null);
  watcherId = await BackgroundGeolocation.addWatcher(
    {
      backgroundTitle: 'Cheap Hunter is recording your track',
      backgroundMessage: 'Tap to return to the map',
      requestPermissions: true,
      stale: false,
      distanceFilter: 5,
    },
    (loc?: Location, err?: Error & { code?: string }) => {
      if (err) {
        tracking.error =
          err.code === 'NOT_AUTHORIZED'
            ? 'Cheap Hunter needs location permission ("Allow all the time" keeps recording with the screen off).'
            : String(err.message ?? err);
        // without permission nothing will ever be recorded: end the empty recording
        if (err.code === 'NOT_AUTHORIZED') void tracking.stop();
        return;
      }
      tracking.error = null;
      if (!loc) return;
      void appendPoints([{ lon: loc.longitude, lat: loc.latitude, accuracy: loc.accuracy, altitude: loc.altitude, time: loc.time ?? Date.now() }]);
    },
  );
}

async function stopWatcher() {
  webStop?.();
  webStop = null;
  if (!watcherId) return;
  const id = watcherId;
  watcherId = null;
  await BackgroundGeolocation.removeWatcher({ id }).catch(() => {});
}

export const tracking = reactive({
  activeId: null as string | null,
  /** Bumped when points are added, so views re-read the track. */
  version: 0,
  /** Last problem reported by the GPS (e.g. permission denied). */
  error: null as string | null,
  /** After a restart, pick a recording back up if one was running. */
  async init() {
    const a = (await kvGet<Active | null>(ACTIVE_KEY))?.value;
    if (!a) return;
    tracking.activeId = a.id;
    await startWatcher().catch(() => {});
  },
  async start() {
    const db = await getDb();
    const id = uid();
    const name = `Track ${new Date().toLocaleDateString()} ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
    await db.run('INSERT INTO tracks (id, name, color, started) VALUES (?, ?, ?, ?)', id, name, '#ff3b30', Date.now());
    await kvSet(ACTIVE_KEY, { id });
    try {
      await startWatcher();
    } catch (e: any) {
      await kvSet(ACTIVE_KEY, null);
      await db.run('DELETE FROM tracks WHERE id = ?', id);
      throw new Error(e?.code === 'NOT_AUTHORIZED' ? 'Location permission is required to record a track.' : String(e?.message ?? e));
    }
    tracking.activeId = id;
  },
  /**
   * Stop recording; the saved track (its name and length), `empty` when it had fewer than two points (then it's not
   * kept), or null when nothing was recording.
   */
  async stop(): Promise<{ name: string; distance: number; empty?: boolean } | null> {
    const id = tracking.activeId;
    await stopWatcher();
    let saved: { name: string; distance: number; empty?: boolean } | null = null;
    if (id) {
      const db = await getDb();
      await db.run('UPDATE tracks SET ended = ? WHERE id = ?', Date.now(), id);
      saved = (await db.first<{ name: string; distance: number }>('SELECT name, distance FROM tracks WHERE id = ?', id)) ?? null;
      // fewer than two points is no line to draw (stopped before the GPS moved, or no fix at all): not kept, so the
      // Tracks list doesn't fill up with empty "0 ft" tracks
      const n = (await db.first<{ n: number }>('SELECT COUNT(*) n FROM track_points WHERE track_id = ?', id))?.n ?? 0;
      if (n < 2) {
        await db.run('DELETE FROM track_points WHERE track_id = ?', id);
        await db.run('DELETE FROM tracks WHERE id = ?', id);
        saved = { name: saved?.name ?? '', distance: 0, empty: true };
      }
    }
    await kvSet(ACTIVE_KEY, null);
    tracking.activeId = null;
    tracking.version++;
    return saved;
  },
  openSettings() {
    if (!Capacitor.isNativePlatform()) return Promise.resolve();
    return BackgroundGeolocation.openSettings();
  },
});

export type TrackRow = { id: string; name: string; color: string; started: number; ended: number | null; distance: number; visible: number };

export async function listTracks() {
  const db = await getDb();
  return cleanTracks(await db.all<TrackRow>('SELECT * FROM tracks ORDER BY started DESC'));
}

/**
 * Saved tracks as the screens use them. A damaged one (no id, or a start that isn't a date) is left off; a length,
 * color, name or end that is wrong is set right, so the list never shows "NaN mi" or "Invalid Date".
 */
function cleanTracks(rows: TrackRow[]): TrackRow[] {
  const out: TrackRow[] = [];
  for (const r of rows) {
    const started = dateOrNull(r.started);
    if (typeof r.id !== 'string' || started === null) continue;
    const ended = dateOrNull(r.ended);
    out.push({
      id: r.id,
      name: typeof r.name === 'string' && r.name.trim() !== '' ? r.name : '(no name)',
      color: colorOrNull(r.color) ?? '#ff3b30',
      started,
      ended: ended !== null && ended >= started ? ended : r.ended == null ? null : started,
      distance: Math.max(0, numberOrNull(r.distance) ?? 0),
      visible: r.visible === 0 ? 0 : 1,
    });
  }
  return out;
}

/** Only the points with a place on the planet (a damaged point would break the line on the map). */
const goodPoints = <T extends { lat: unknown; lon: unknown }>(pts: T[]): T[] =>
  pts.filter((p) => typeof p.lat === 'number' && typeof p.lon === 'number' && latOrNull(p.lat) !== null && lonOrNull(p.lon) !== null);

export async function trackCoords(id: string): Promise<{ t: number; lat: number; lon: number; alt: number | null }[]> {
  const db = await getDb();
  const pts = await db.all<{ t: number; lat: number; lon: number; alt: number | null }>('SELECT t, lat, lon, alt FROM track_points WHERE track_id = ? ORDER BY t', id);
  return goodPoints(pts)
    .filter((p) => dateOrNull(p.t) !== null)
    .map((p) => ({ ...p, alt: typeof p.alt === 'number' && Number.isFinite(p.alt) ? p.alt : null }));
}

export async function visibleTracksGeoJSON(): Promise<GeoJSON.FeatureCollection> {
  const db = await getDb();
  const tracks = cleanTracks(await db.all<TrackRow>('SELECT * FROM tracks WHERE visible = 1'));
  const features: GeoJSON.Feature[] = [];
  for (const t of tracks) {
    const pts = goodPoints(await db.all<{ lat: number; lon: number }>(
      'SELECT lat, lon FROM track_points WHERE track_id = ? ORDER BY t', t.id,
    ));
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
