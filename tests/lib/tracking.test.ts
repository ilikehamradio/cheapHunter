// Fake @capacitor-community/background-geolocation (registered through registerPlugin).
const mockBg = {
  started: false,
  opts: null as any,
  cb: null as null | ((loc?: unknown, err?: unknown) => void),
  deny: false,
};
const webFix = vi.hoisted(() => ({ native: true, cb: null as null | ((f: unknown) => void), stopped: false }));
vi.mock('@capacitor/core', async (orig) => {
  const real = await orig<typeof import('@capacitor/core')>();
  return {
  ...real,
  // the Android app (background service); the web app's foreground watch is tested at the end
  Capacitor: { ...real.Capacitor, isNativePlatform: () => webFix.native, getPlatform: () => (webFix.native ? 'android' : 'web') },
  registerPlugin: () => ({
    addWatcher: async (opts: unknown, cb: (loc?: unknown, err?: unknown) => void) => {
      mockBg.started = true;
      mockBg.opts = opts;
      mockBg.cb = cb;
      if (mockBg.deny) setTimeout(() => cb(undefined, Object.assign(new Error('Permission denied.'), { code: 'NOT_AUTHORIZED' })), 0);
      return 'w1';
    },
    removeWatcher: async () => {
      mockBg.started = false;
    },
    openSettings: async () => {},
    request: async () => ({ granted: true }), // NotificationPermission (Android 13+)
  }),
  };
});
vi.mock('../../src/lib/platform/location', () => ({
  ensureLocationPermission: async () => true,
  watchFix: (cb: (f: unknown) => void) => {
    webFix.cb = cb;
    webFix.stopped = false;
    return () => (webFix.stopped = true);
  },
}));

import { getDb } from '../../src/lib/db';
import { appendPoints, listTracks, trackCoords, tracking, visibleTracksGeoJSON } from '../../src/lib/tracking';

const fix = (lat: number, lon: number, t: number, accuracy = 5, altitude: number | null = 300) => ({ lat, lon, time: t, accuracy, altitude });
const feed = (fixes: ReturnType<typeof fix>[]) => appendPoints(fixes);

beforeEach(async () => {
  await tracking.stop(); // drop any watcher a previous test left running
  const db = await getDb();
  for (const t of ['tracks', 'track_points', 'kv']) await db.run(`DELETE FROM ${t}`);
  mockBg.started = false;
  mockBg.deny = false;
  mockBg.cb = null;
  webFix.native = true;
  webFix.cb = null;
  Object.assign(tracking, { activeId: null, version: 0, error: null });
});

test('start creates a track and a background watcher with a notification', async () => {
  await tracking.start();
  const id = tracking.activeId!;
  expect(id).toBeTruthy();
  expect(mockBg.started).toBe(true);
  expect(mockBg.opts).toMatchObject({ distanceFilter: 5, requestPermissions: true, backgroundTitle: expect.stringMatching(/recording/) });
  const [t] = await listTracks();
  expect(t).toMatchObject({ id, distance: 0, ended: null, visible: 1 });
});

test('fixes from the watcher are stored on the active track', async () => {
  await tracking.start();
  mockBg.cb!({ latitude: 39.9, longitude: -89.7, accuracy: 5, altitude: 300, time: 1000 });
  await vi.waitFor(async () => expect(await trackCoords(tracking.activeId!)).toHaveLength(1));
});

test('a permission refusal is reported to the user', async () => {
  mockBg.deny = true;
  await tracking.start();
  await vi.waitFor(() => expect(tracking.error).toMatch(/location permission/));
  await vi.waitFor(() => expect(tracking.activeId).toBeNull()); // the empty recording is ended
});

test('the background task stores good fixes, skips inaccurate and jittery ones, and sums distance', async () => {
  await tracking.start();
  const id = tracking.activeId!;
  await feed([
    fix(39.9, -89.7, 1000),
    fix(39.90001, -89.7, 2000), // ~1 m: jitter, skipped
    fix(39.901, -89.7, 3000), // ~111 m
    fix(39.95, -89.7, 3500, 120), // 120 m accuracy: junk, skipped
  ]);
  await feed([fix(39.902, -89.7, 4000, 5, null)]); // second batch continues from the last kept point
  const pts = await trackCoords(id);
  expect(pts.map((p) => p.t)).toEqual([1000, 3000, 4000]);
  expect(pts[2].alt).toBeNull();
  const [t] = await listTracks();
  expect(t.distance).toBeGreaterThan(215);
  expect(t.distance).toBeLessThan(230);
  expect(tracking.version).toBeGreaterThan(0); // map refresh signal
});

test('fixes with no active track are ignored', async () => {
  await feed([fix(39.9, -89.7, 1000)]);
  const db = await getDb();
  expect((await db.first<{ n: number }>('SELECT COUNT(*) n FROM track_points'))!.n).toBe(0);
});

test('stop ends the track and stops the service; init restores an active recording', async () => {
  await tracking.start();
  const id = tracking.activeId!;
  tracking.activeId = null;
  await tracking.init(); // app relaunched while still recording
  expect(tracking.activeId).toBe(id);
  await feed([fix(39.9, -89.7, 1000), fix(39.901, -89.7, 2000)]);
  expect(await tracking.stop()).toMatchObject({ distance: expect.any(Number) });
  expect(mockBg.started).toBe(false);
  expect(tracking.activeId).toBeNull();
  expect((await listTracks())[0].ended).toEqual(expect.any(Number));
  await tracking.init();
  expect(tracking.activeId).toBeNull();
});

test('visibleTracksGeoJSON only draws visible tracks with at least two points', async () => {
  const db = await getDb();
  await db.run(`INSERT INTO tracks (id, name, color, started, visible) VALUES ('a','A','#f00',0,1), ('b','B','#0f0',0,0), ('c','C','#00f',0,1)`);
  await db.run(`INSERT INTO track_points (track_id, t, lat, lon) VALUES ('a',1,1,2), ('a',2,3,4), ('b',1,0,0), ('b',2,1,1), ('c',1,5,5)`);
  const fc = await visibleTracksGeoJSON();
  expect(fc.features).toHaveLength(1);
  expect(fc.features[0]).toMatchObject({ id: 'a', properties: { color: '#f00' }, geometry: { type: 'LineString', coordinates: [[2, 1], [4, 3]] } });
});

test('the web app (iPhone home screen) records with the foreground GPS watch', async () => {
  webFix.native = false;
  await tracking.start();
  expect(mockBg.started).toBe(false);
  webFix.cb!({ lon: -89.9, lat: 39.9, accuracy: 5, altitude: 300, heading: null, speed: null, time: 1 });
  webFix.cb!({ lon: -89.9, lat: 39.901, accuracy: 5, altitude: 300, heading: null, speed: null, time: 2 });
  await vi.waitFor(async () => expect((await trackCoords(tracking.activeId!)).length).toBe(2));
  await tracking.stop();
  expect(webFix.stopped).toBe(true);
});

test('stopped before two points were logged: nothing is kept (no empty "0 ft" track), and stop says so', async () => {
  await tracking.start();
  const id = tracking.activeId!;
  await feed([fix(39.9, -89.7, 1000)]); // one fix only
  expect(await tracking.stop()).toMatchObject({ empty: true, distance: 0 });
  expect((await listTracks()).some((t) => t.id === id)).toBe(false);
  const db = await getDb();
  expect((await db.first<{ n: number }>('SELECT COUNT(*) n FROM track_points WHERE track_id = ?', id))!.n).toBe(0);
  // no fix at all: the same
  await tracking.start();
  const id2 = tracking.activeId!;
  expect(await tracking.stop()).toMatchObject({ empty: true });
  expect((await listTracks()).some((t) => t.id === id2)).toBe(false);
});
