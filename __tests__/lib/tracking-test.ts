jest.mock('expo-sqlite', () => require('../helpers/fakeExpoSqlite'));

// The app registers its task at import time — before this file's consts exist — so stash it on globalThis.
jest.mock('expo-task-manager', () => ({
  defineTask: (_name: string, fn: unknown) => {
    (globalThis as any).__trackTask = fn;
  },
}));
const mockTask = {
  get fn() {
    return (globalThis as any).__trackTask as (arg: { data?: unknown; error?: unknown }) => Promise<void>;
  },
};
const mockLoc = {
  fg: 'granted',
  started: false,
  startOpts: null as any,
};
jest.mock('expo-location', () => ({
  Accuracy: { BestForNavigation: 6 },
  ActivityType: { Fitness: 3 },
  requestForegroundPermissionsAsync: async () => ({ status: mockLoc.fg }),
  requestBackgroundPermissionsAsync: async () => ({ status: 'granted' }),
  startLocationUpdatesAsync: async (_n: string, opts: unknown) => {
    mockLoc.started = true;
    mockLoc.startOpts = opts;
  },
  stopLocationUpdatesAsync: async () => {
    mockLoc.started = false;
  },
  hasStartedLocationUpdatesAsync: async () => mockLoc.started,
}));

import { getDb } from '../../src/lib/db';
import { listTracks, trackCoords, TRACK_TASK, useTracking, visibleTracksGeoJSON } from '../../src/lib/tracking';

const fix = (lat: number, lon: number, t: number, accuracy = 5, altitude: number | null = 300) => ({
  timestamp: t,
  coords: { latitude: lat, longitude: lon, accuracy, altitude },
});
const feed = (locations: unknown[]) => mockTask.fn!({ data: { locations } });

beforeEach(async () => {
  const db = await getDb();
  for (const t of ['tracks', 'track_points', 'kv']) await db.runAsync(`DELETE FROM ${t}`);
  mockLoc.fg = 'granted';
  mockLoc.started = false;
  useTracking.setState({ activeId: null, version: 0 });
});

test('registers the background location task at import', () => {
  expect(TRACK_TASK).toBe('cheaphunter-track');
  expect(typeof mockTask.fn).toBe('function');
});

test('start requires location permission', async () => {
  mockLoc.fg = 'denied';
  await expect(useTracking.getState().start()).rejects.toThrow(/permission/);
  expect(mockLoc.started).toBe(false);
});

test('start creates a track and a foreground service with a notification', async () => {
  await useTracking.getState().start();
  const id = useTracking.getState().activeId!;
  expect(id).toBeTruthy();
  expect(mockLoc.started).toBe(true);
  expect(mockLoc.startOpts).toMatchObject({ distanceInterval: 5, foregroundService: { notificationTitle: expect.stringMatching(/recording/) } });
  const [t] = await listTracks();
  expect(t).toMatchObject({ id, distance: 0, ended: null, visible: 1 });
});

test('the background task stores good fixes, skips inaccurate and jittery ones, and sums distance', async () => {
  await useTracking.getState().start();
  const id = useTracking.getState().activeId!;
  await feed([
    fix(35.9, -85.3, 1000),
    fix(35.90001, -85.3, 2000), // ~1 m: jitter, skipped
    fix(35.901, -85.3, 3000), // ~111 m
    fix(35.95, -85.3, 3500, 120), // 120 m accuracy: junk, skipped
  ]);
  await feed([fix(35.902, -85.3, 4000, 5, null)]); // second batch continues from the last kept point
  const pts = await trackCoords(id);
  expect(pts.map((p) => p.t)).toEqual([1000, 3000, 4000]);
  expect(pts[2].alt).toBeNull();
  const [t] = await listTracks();
  expect(t.distance).toBeGreaterThan(215);
  expect(t.distance).toBeLessThan(230);
  expect(useTracking.getState().version).toBeGreaterThan(0); // map refresh signal
});

test('task errors and fixes with no active track are ignored', async () => {
  await mockTask.fn!({ error: new Error('gps off') });
  await feed([fix(35.9, -85.3, 1000)]);
  const db = await getDb();
  expect((await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) n FROM track_points'))!.n).toBe(0);
});

test('stop ends the track and stops the service; init restores an active recording', async () => {
  await useTracking.getState().start();
  const id = useTracking.getState().activeId!;
  useTracking.setState({ activeId: null });
  await useTracking.getState().init(); // app relaunched while still recording
  expect(useTracking.getState().activeId).toBe(id);
  await useTracking.getState().stop();
  expect(mockLoc.started).toBe(false);
  expect(useTracking.getState().activeId).toBeNull();
  expect((await listTracks())[0].ended).toEqual(expect.any(Number));
  await useTracking.getState().init();
  expect(useTracking.getState().activeId).toBeNull();
});

test('visibleTracksGeoJSON only draws visible tracks with at least two points', async () => {
  const db = await getDb();
  await db.runAsync(`INSERT INTO tracks (id, name, color, started, visible) VALUES ('a','A','#f00',0,1), ('b','B','#0f0',0,0), ('c','C','#00f',0,1)`);
  await db.runAsync(`INSERT INTO track_points (track_id, t, lat, lon) VALUES ('a',1,1,2), ('a',2,3,4), ('b',1,0,0), ('b',2,1,1), ('c',1,5,5)`);
  const fc = await visibleTracksGeoJSON();
  expect(fc.features).toHaveLength(1);
  expect(fc.features[0]).toMatchObject({ id: 'a', properties: { color: '#f00' }, geometry: { type: 'LineString', coordinates: [[2, 1], [4, 3]] } });
});
