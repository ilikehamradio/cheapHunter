// Camera picker helpers and recent activity (GET /visits, /sightings): scope gating, the server's camera limits,
// and no image fields ever kept. All addresses, keys and data are made up.
import { Preferences } from '@capacitor/preferences';
import {
  ACTIVITY_NOTICE, camerasIn, canSeeActivity, forecastServer, getActivity, labelCounts, manualPairing, normalizeVisit, pair,
  resetLaunchStateForTests, selectionFor, visitSummary, type ServerPairing, type ServerProperty,
} from '../../src/lib/forecastServer';
import { HttpError } from '../../src/lib/platform/http';

const kvWrites = vi.hoisted(() => [] as string[]);
vi.mock('../../src/lib/db', async (orig) => {
  const real: any = await orig();
  return { ...real, kvSet: async (k: string, v: unknown) => (kvWrites.push(k), real.kvSet(k, v)) };
});

const URL_ = 'https://forecast.example.com';
const props: ServerProperty[] = [
  { property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Water hole' }, { camera: 'cam-b', name: 'Trail' }] },
  { property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Meadow' }] },
];

describe('camera picker', () => {
  test('cameras of one property, or of every property', () => {
    expect(camerasIn(props, 1).map((c) => c.camera)).toEqual(['cam-a', 'cam-b']);
    expect(camerasIn(props, 2).map((c) => c.camera)).toEqual(['cam-c']);
    expect(camerasIn(props).map((c) => c.camera)).toEqual(['cam-a', 'cam-b', 'cam-c']);
    expect(camerasIn(null)).toEqual([]);
  });

  test('only the cameras the server listed for this key (a camera-limited share key)', () => {
    const limited: ServerProperty[] = [{ property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Meadow' }] }];
    expect(camerasIn(limited).map((c) => c.camera)).toEqual(['cam-c']);
    expect(camerasIn(limited, 1)).toEqual([]);
  });

  test('a camera wins over its property; nothing chosen asks for everything', () => {
    expect(selectionFor(1, 'cam-b')).toEqual({ cameras: ['cam-b'] });
    expect(selectionFor(1)).toEqual({ properties: [1] });
    expect(selectionFor()).toBeUndefined();
  });
});

describe('activity scope', () => {
  const base: ServerPairing = { url: URL_, token: 't', role: 'share', pairedAt: 0 };
  test('admins and keys with the activity scope only', () => {
    expect(canSeeActivity({ ...base, role: 'admin' })).toBe(true);
    expect(canSeeActivity({ ...base, scopes: ['forecast', 'activity'] })).toBe(true);
    expect(canSeeActivity({ ...base, scopes: ['forecast'] })).toBe(false);
    expect(canSeeActivity({ ...base })).toBe(false);
    expect(canSeeActivity(null)).toBe(false);
  });

  test("the notice is the server's own wording", () => {
    expect(ACTIVITY_NOTICE).toContain("You're responsible for following your state's laws.");
    expect(ACTIVITY_NOTICE).toContain('Some states restrict sharing recent game sightings or trail-camera data during hunting season.');
  });
});

describe('visits and sightings', () => {
  test('only text and count fields are kept; photo fields are dropped', () => {
    const v = normalizeVisit({
      visit_id: 7, property_id: 1, start_ts: '2026-12-20T07:10:00', end_ts: '2026-12-20T07:20:00', photos: 4,
      animals_max: { doe: 2, buck: 1, ghost: 0 }, bucks: 1, does: 2, cameras: ['cam-a', 5],
      photo_url: 'https://forecast.example.com/photo.jpg', thumbnail: 'data:image/jpeg;base64,AAAA', path: '/photos/x.jpg',
    })!;
    expect(v).toEqual({ visit_id: 7, property_id: 1, start_ts: '2026-12-20T07:10:00', end_ts: '2026-12-20T07:20:00', photos: 4, animals: { doe: 2, buck: 1 }, bucks: 1, does: 2, cameras: ['cam-a'] });
    expect(JSON.stringify(v)).not.toMatch(/jpg|image|photo_url|thumbnail|path/);
    expect(normalizeVisit(null)).toBeNull();
    expect(normalizeVisit({ visit_id: 1 })).toBeNull();
  });

  test('sightings become a count per label, most first', () => {
    expect(labelCounts([{ label: 'doe' }, { label: 'buck' }, { label: 'doe' }, { nope: 1 }, null])).toEqual([
      { label: 'doe', sightings: 2 },
      { label: 'buck', sightings: 1 },
    ]);
    expect(labelCounts({})).toEqual([]);
  });

  test('summaries: labels, plus buck and doe counts only when the labels lack them', () => {
    const v = (animals: Record<string, number>, bucks = 0, does = 0) => normalizeVisit({ visit_id: 1, start_ts: '2026-12-20T07:00:00', animals_max: animals, bucks, does, cameras: [] })!;
    expect(visitSummary(v({ doe: 2, buck: 1 }, 1, 2))).toBe('2 doe, 1 buck');
    expect(visitSummary(v({ deer: 3 }, 2, 1))).toBe('3 deer (2 bucks, 1 doe)');
    expect(visitSummary(v({ turkey: 1 }))).toBe('1 turkey');
  });
});

describe('getActivity', () => {
  let calls: string[] = [];
  let scopes = ['forecast', 'activity'];
  beforeEach(async () => {
    await Preferences.clear();
    forecastServer.loaded = false;
    forecastServer.pairing = null;
    forecastServer.blocked = null;
    resetLaunchStateForTests();
    calls = [];
    scopes = ['forecast', 'activity'];
    (globalThis as any).fetch = vi.fn(async (url: string) => {
      const u = new URL(url);
      calls.push(u.pathname + u.search);
      const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
      if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
      if (u.pathname === '/api/v1/whoami') return res(200, { role: 'share', scopes, cameras: ['cam-c'], properties: null });
      if (!scopes.includes('activity')) return res(403, { detail: 'this key has no activity scope' });
      if (u.pathname === '/api/v1/visits') return res(200, [{ visit_id: 3, property_id: 2, start_ts: '2026-12-19T17:00:00', end_ts: '2026-12-19T17:05:00', animals_max: { doe: 1 }, cameras: ['cam-c'], photo: 'x.jpg' }]);
      if (u.pathname === '/api/v1/sightings') return res(200, [{ label: 'doe', camera: 'cam-c', path: 'x.jpg' }, { label: 'doe', camera: 'cam-c' }]);
      return res(404, {});
    });
    await pair(manualPairing(URL_, 'chs_test-share-token'));
  });

  test('asks for the selection and the last two weeks, and keeps nothing on the phone', async () => {
    kvWrites.length = 0;
    const a = await getActivity({ cameras: ['cam-c'] }, 14, new Date(2026, 11, 20, 13, 0));
    expect(calls.filter((c) => /visits|sightings/.test(c))).toEqual([
      '/api/v1/visits?cameras=cam-c&from=2026-12-06T00%3A00%3A00&limit=100',
      '/api/v1/sightings?cameras=cam-c&from=2026-12-06T00%3A00%3A00&limit=5000',
    ]);
    expect(a.visits.map((v) => v.visit_id)).toEqual([3]);
    expect(a.labels).toEqual([{ label: 'doe', sightings: 2 }]);
    expect(JSON.stringify(a)).not.toContain('jpg');
    expect(kvWrites).toEqual([]); // not saved: activity is only on screen while it's open
  });

  test('a key without the activity scope gets the server\'s 403', async () => {
    scopes = ['forecast'];
    await expect(getActivity()).rejects.toBeInstanceOf(HttpError);
    await expect(getActivity()).rejects.toMatchObject({ status: 403 });
  });
});
