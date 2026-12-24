/**
 * Linking a spot to a forecast-server camera: the admin-only location and facing, suggestions, the camera's
 * sightings, saving to the server, and the share sheet never carrying any of it. The fake server, keys, cameras and
 * places are made up (the demo area only).
 */
import { Preferences } from '@capacitor/preferences';
import {
  forecastServer, getCameraSightings, getProperties, cachedProperties, manualPairing, normalizeProperties, pair, resetLaunchStateForTests,
  saveCameraPlace, supportsFacing, supportsFov,
} from '../../src/lib/forecastServer';
import { draftWaypoint, type Waypoint } from '../../src/lib/markups';
import { shareChoices, shareText, shareWarning, type ShareItem } from '../../src/lib/spotShare';
import { camerasWithoutSpot, camerasWithPlace, linkedCameras, linkState, newSpotQuery, placeDiff, suggestLink } from '../../src/lib/spotLink';

const URL_ = 'https://forecast.example.com';
const LAT = 33.3;
const LON = -108.45;
/** ~20 m north of the demo point. */
const NEAR = LAT + 0.00018;
const RAW = [
  {
    property_id: 1, name: 'Demo tract', lat: LAT, lon: LON, note: 'owner note',
    cameras: [
      { camera: 'cam-a', name: 'Creek cam', lat: NEAR, lon: LON, facing: 45, fov: 70 },
      { camera: 'cam-b', name: 'Ridge cam', lat: LAT + 0.01, lon: LON, facing: null, fov: null },
      { camera: 'cam-c', name: 'No place', lat: null, lon: null, facing: null, fov: null },
    ],
  },
];

describe('normalizeProperties', () => {
  test('the admin keeps cameras’ location and facing; a share key never does, whatever the server sends', () => {
    const admin = normalizeProperties(RAW, 'admin')!;
    expect(admin[0].cameras[0]).toEqual({ camera: 'cam-a', name: 'Creek cam', lat: NEAR, lon: LON, facing: 45, fov: 70 });
    expect(admin[0]).not.toHaveProperty('note');
    const share = normalizeProperties(RAW, 'share')!;
    expect(share[0].cameras.map((c) => Object.keys(c).sort())).toEqual([['camera', 'name'], ['camera', 'name'], ['camera', 'name']]);
    expect(JSON.stringify(share)).not.toMatch(/lat|lon|facing|fov|owner note/);
  });

  test('an older server without the facing field: no facing kept, and supportsFacing is false', () => {
    const old = RAW.map((p) => ({ ...p, cameras: p.cameras.map(({ facing: _f, fov: _v, ...c }) => c) }));
    const props = normalizeProperties(old, 'admin')!;
    expect(props[0].cameras[0]).not.toHaveProperty('facing');
    expect(props[0].cameras[0]).not.toHaveProperty('fov');
    expect(supportsFacing(props)).toBe(false);
    expect(supportsFov(props)).toBe(false);
    // a server with facing but not yet fov
    const noFov = normalizeProperties(RAW.map((p) => ({ ...p, cameras: p.cameras.map(({ fov: _v, ...c }) => c) })), 'admin');
    expect([supportsFacing(noFov), supportsFov(noFov)]).toEqual([true, false]);
    expect(supportsFov(normalizeProperties(RAW, 'admin'))).toBe(true);
    expect(supportsFacing(normalizeProperties(RAW, 'admin'))).toBe(true);
    expect(supportsFacing(normalizeProperties(RAW, 'share'))).toBe(false);
  });

  test('bad coordinates and junk are dropped', () => {
    const props = normalizeProperties([{ property_id: 1, name: 'x', cameras: [{ camera: 'a', lat: 95, lon: 1, facing: 'NE', fov: 0 }, null, { name: 'no id' }] }, 'junk'], 'admin')!;
    expect(props).toEqual([{ property_id: 1, name: 'x', cameras: [{ camera: 'a', name: 'a', lat: null, lon: null, facing: null, fov: null }] }]);
    expect(normalizeProperties({}, 'admin')).toBeNull();
  });
});

describe('link helpers', () => {
  const p = { url: URL_, token: 't', role: 'admin' as const, pairedAt: 0 };
  const cams = camerasWithPlace(normalizeProperties(RAW, 'admin'));
  const spot = (over: Partial<Waypoint> = {}): Waypoint => ({ ...draftWaypoint(LON, LAT, 'camera', 'My cam'), ...over });

  test('linkState: nothing without a server or on other types; another server says so', () => {
    expect(linkState(spot(), null)).toBe('none');
    expect(linkState(spot({ icon: 'stand' }), p)).toBe('none');
    expect(linkState(spot(), p)).toBe('unlinked');
    expect(linkState(spot({ serverCamera: 'cam-a', serverId: 'forecast.example.com' }), p)).toBe('linked');
    expect(linkState(spot({ serverCamera: 'cam-a', serverId: 'other.example.org' }), p)).toBe('other-server');
    expect(linkState(spot({ serverCamera: 'cam-a', serverId: 'other.example.org' }), null)).toBe('other-server');
  });

  test('suggests the one camera clearly within 50 m, not one linked elsewhere, nor a tie', () => {
    const s = suggestLink(spot(), cams)!;
    expect(s.camera.camera).toBe('cam-a');
    expect(s.meters).toBeGreaterThan(15);
    expect(s.meters).toBeLessThan(25);
    expect(suggestLink(spot(), cams, new Set(['cam-a']))).toBeNull();
    expect(suggestLink(spot({ lat: LAT + 0.005 }), cams)).toBeNull(); // nothing within 50 m
    const twin = [...cams, { ...cams[0], camera: 'cam-z', lat: NEAR + 0.00002 }];
    expect(suggestLink(spot(), twin)).toBeNull();
    // a share key's list has no locations: never a suggestion
    expect(suggestLink(spot(), camerasWithPlace(normalizeProperties(RAW, 'share')))).toBeNull();
  });

  test('cameras without a spot, the new-spot address and the place comparison', () => {
    const linked = linkedCameras([spot({ id: 's1', serverCamera: 'cam-a', serverId: 'forecast.example.com' })], p);
    expect([...linked]).toEqual(['cam-a']);
    expect(camerasWithoutSpot(cams, linked).map((c) => c.camera)).toEqual(['cam-b']);
    // an unlinked camera spot right at cam-b: offered the link there, not "add a spot"
    expect(camerasWithoutSpot(cams, linked, [spot({ lat: LAT + 0.01 })]).map((c) => c.camera)).toEqual([]);
    expect(camerasWithoutSpot(cams, linked, [spot({ icon: 'stand', lat: LAT + 0.01 })]).map((c) => c.camera)).toEqual(['cam-b']);
    expect(newSpotQuery(camerasWithoutSpot(cams, new Set())[0])).toEqual({ lon: String(LON), lat: String(NEAR), name: 'Creek cam', type: 'camera', camera: 'cam-a', facing: '45', fov: '70' });
    expect(placeDiff(spot({ facing: 45 }), cams[0])).toMatchObject({ moved: true, facingDiffers: false, facingKnown: true, fovDiffers: true, fovKnown: true });
    expect(placeDiff(spot({ facing: 45, fov: 70 }), cams[0])).toMatchObject({ fovDiffers: false });
    expect(placeDiff(spot({ lat: NEAR, facing: 90 }), cams[0])).toMatchObject({ moved: false, facingDiffers: true });
    expect(placeDiff(spot(), cams[2])).toMatchObject({ serverHasNoPlace: true });
  });
});

describe('legal rule 7: the share sheet never carries the server link or its data', () => {
  const linked = (): Waypoint => ({
    ...draftWaypoint(LON, LAT, 'camera', 'My cam'),
    notes: 'swap card',
    facing: 90,
    serverCamera: 'cam-a',
    serverId: 'forecast.example.com',
  });
  const ALL: ShareItem[] = ['name', 'type', 'game', 'harvest', 'coords', 'facing', 'notes', 'date', 'photos'];

  test('the checklist offers only the spot’s own fields', () => {
    const values = shareChoices(linked()).map((c) => c.value);
    expect(values).toEqual(['name', 'type', 'coords', 'facing', 'notes', 'date']);
    expect(JSON.stringify(shareChoices(linked()))).not.toMatch(/cam-a|forecast\.example|server/i);
  });

  test('with everything checked, the text has no camera id, server, odds, sightings or photos from the server', () => {
    const text = shareText(linked(), ALL, 'dd');
    expect(text).toContain('Facing E · 90° · 50° view (from true north)');
    expect(text).not.toMatch(/cam-a|forecast\.example\.com|Creek cam|%|sighting/i);
  });

  test('the trail-camera warning stays, and says the link is never shared', () => {
    const msg = shareWarning({ ...linked(), photos: ['photos/a.jpg'] });
    expect(msg).toMatch(/trail-camera images/);
    expect(msg).toMatch(/camera link are never shared/);
    expect(msg).toMatch(/Check your state's regulations/);
  });
});

describe('server calls (fake server)', () => {
  const KEYS: Record<string, any> = { admin: { role: 'admin' }, share: { role: 'share', scopes: ['forecast', 'activity'], cameras: ['cam-a'], properties: null } };
  let calls: { method: string; path: string; body?: any }[] = [];
  beforeEach(async () => {
    await Preferences.clear();
    Object.assign(forecastServer, { loaded: false, pairing: null, blocked: null });
    resetLaunchStateForTests();
    calls = [];
    (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
      const u = new URL(url);
      const method = init.method ?? 'GET';
      calls.push({ method, path: u.pathname + u.search, body: init.body ? JSON.parse(init.body) : undefined });
      const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: new Headers() });
      if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
      const who = KEYS[(init.headers?.Authorization ?? '').replace('Bearer ', '')];
      if (!who) return res(401, {});
      if (u.pathname === '/api/v1/whoami') return res(200, who);
      // a sloppy server that sends locations to a share key too: the app must drop them
      if (u.pathname === '/api/v1/properties') return res(200, RAW);
      if (u.pathname === '/api/v1/sightings') {
        const today = new Date();
        const d = (n: number) => {
          const x = new Date(today.getFullYear(), today.getMonth(), today.getDate() - n, 7);
          return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}T07:10:00`;
        };
        return res(200, [
          { ts: d(0), camera: 'cam-a', label: 'doe' },
          { ts: d(0), camera: 'cam-a', label: 'doe' },
          { ts: d(3), camera: 'cam-a', label: 'buck' },
          { ts: d(30), camera: 'cam-a', label: 'buck' }, // older than 14 days: not counted by day
        ]);
      }
      if (u.pathname.startsWith('/api/v1/cameras/') && method === 'PATCH') {
        if (who.role !== 'admin') return res(403, { detail: 'admin only' });
        return res(200, { camera: 'cam-a', name: 'Creek cam', ...JSON.parse(init.body) });
      }
      return res(404, {});
    });
  });

  test('a share key’s saved camera list holds no location or facing', async () => {
    await pair(manualPairing(URL_, 'share'));
    const props = await getProperties();
    expect(JSON.stringify(props)).not.toMatch(/lat|lon|facing|fov/);
    expect(JSON.stringify(await cachedProperties())).not.toMatch(/lat|lon|facing|fov/);
  });

  test('the admin’s list keeps them', async () => {
    await pair(manualPairing(URL_, 'admin'));
    expect((await getProperties())![0].cameras[0]).toMatchObject({ lat: NEAR, facing: 45, fov: 70 });
  });

  test('sightings come from the sightings feed for that one camera, counted by day', async () => {
    await pair(manualPairing(URL_, 'share'));
    const s = await getCameraSightings('cam-a', 14);
    expect(calls.find((c) => c.path.startsWith('/api/v1/sightings'))!.path).toMatch(/^\/api\/v1\/sightings\?cameras=cam-a&from=\d{4}-\d\d-\d\dT00%3A00%3A00&limit=5000$/);
    expect(calls.some((c) => c.path.startsWith('/api/v1/visits'))).toBe(false);
    expect(s.days).toHaveLength(14);
    expect(s.days.at(-1)!.sightings).toBe(2);
    expect(s.days.reduce((a, d) => a + d.sightings, 0)).toBe(3);
    expect(s.labels).toEqual([{ label: 'buck', sightings: 2 }, { label: 'doe', sightings: 2 }]);
  });

  test('saving the place: PATCH /cameras/{camera} with lat, lon and facing; without facing when not given', async () => {
    await pair(manualPairing(URL_, 'admin'));
    const cam = await saveCameraPlace('cam-a', { lat: LAT, lon: LON, facing: 370, fov: 65 });
    expect(calls.at(-1)).toEqual({ method: 'PATCH', path: '/api/v1/cameras/cam-a', body: { lat: LAT, lon: LON, facing: 10, fov: 65 } });
    expect(cam).toMatchObject({ camera: 'cam-a', lat: LAT, lon: LON, facing: 10, fov: 65 });
    await saveCameraPlace('cam-a', { lat: LAT, lon: LON });
    expect(calls.at(-1)!.body).toEqual({ lat: LAT, lon: LON });
  });

  test('a share key never sends it', async () => {
    await pair(manualPairing(URL_, 'share'));
    await expect(saveCameraPlace('cam-a', { lat: LAT, lon: LON })).rejects.toThrow(/admin access key/);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
});
