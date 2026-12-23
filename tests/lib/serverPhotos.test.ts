// The Season log's data and photos: who sees photos, what's kept of the server's answer, the wording, and how photos
// are fetched (the key in a header, never in an address; in memory only; no caching for share keys). Made-up data.
import { Preferences } from '@capacitor/preferences';

const native = vi.hoisted(() => ({ on: false, request: vi.fn() }));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return {
    ...real,
    Capacitor: { ...real.Capacitor, isNativePlatform: () => native.on },
    CapacitorHttp: { request: native.request },
  };
});

import { forecastServer, manualPairing, pair, resetLaunchStateForTests, webBase } from '../../src/lib/forecastServer';
import { getImage } from '../../src/lib/platform/http';
import {
  badge, canSeePhotos, canSeeSeason, cardTime, dayCaption, dayCards, fetchPhoto, getSeason, normalizeSeason, PhotoUnavailable, PhotoUrls, spottedOn, visitDays, WEB_PHOTOS_NOTE,
} from '../../src/lib/serverPhotos';
import { kvKeys } from '../../src/lib/db';

const URL_ = 'https://forecast.example.com';
const RAW = {
  tz: 'America/Chicago',
  cameras: [{ camera: 'cam-a', name: 'Water hole', property_id: 1, note: 'secret note', lat: 1, lon: 2 }],
  groups: ['deer_all', 'buck', 'doe', 'turkey'],
  names: { any: 'Any animal', deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey' },
  log: {
    deer_all: [['2026-11-14T06:40:00', '2026-11-14T06:52:00', 1, 'cam-a', 11, 0.91, 'model', 40]],
    buck: [['2026-11-14T06:40:00', '2026-11-14T06:52:00', 1, 'cam-a', 11, 0.91, 'model', 40]],
    doe: [
      ['2026-11-14T17:10:00', '2026-11-14T17:10:00', 3, 'cam-a', 12, 0.5, 'checked', 41],
      ['2026-11-15T07:00:00', '2026-11-15T07:05:00', 2, 'cam-a,cam-b', null, 0.8, 'model', null],
    ],
    turkey: [['2026-11-14T09:00:00', '2026-11-14T09:30:00', 4, 'cam-a', 13, 0.35, 'zero-shot', 45]],
  },
  people: ['2026-11-14T12:00:00'],
  feeder: { times: ['07:00'] },
  days: { '2026-11-14': [24, 50, 30] },
};

const reply = (status: number, body: any, headers: Record<string, string> = {}) => ({
  ok: status < 400,
  status,
  headers: new Headers({ 'content-type': 'image/jpeg', ...headers }),
  json: async () => body,
  blob: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }),
});

let calls: { url: string; init: any }[] = [];
const WHO: Record<string, any> = {
  'test-token': { role: 'admin' },
  'chs_photos': { role: 'share', scopes: ['activity', 'forecast', 'photos'], properties: null, cameras: null },
  'chs_text': { role: 'share', scopes: ['activity', 'forecast'], properties: null, cameras: null },
  'chs_forecast': { role: 'share', scopes: ['forecast'], properties: null, cameras: null },
};

beforeEach(async () => {
  await Preferences.clear();
  native.on = false;
  native.request.mockReset();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  calls = [];
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    calls.push({ url, init });
    const u = new URL(url);
    if (u.pathname === '/api/v1/health') return reply(200, { ok: true, api_version: 1 });
    const who = WHO[(init.headers?.Authorization ?? '').replace('Bearer ', '')];
    if (!who) return reply(401, { detail: 'invalid or revoked token' });
    if (u.pathname === '/api/v1/whoami') return reply(200, who);
    if (u.pathname === '/web/api/season') return reply(200, RAW);
    if (u.pathname === '/web/api/photos/13/thumb') return reply(200, null, { 'X-CHF-Photo': 'unavailable' });
    if (u.pathname.startsWith('/web/api/photos/')) return who.role === 'admin' || who.scopes.includes('photos') ? reply(200, null) : reply(403, { detail: "this share key doesn't include 'photos'" });
    return reply(404, {});
  });
  let n = 0;
  (URL as any).createObjectURL = vi.fn(() => `blob:test/${++n}`);
  (URL as any).revokeObjectURL = vi.fn();
});

describe('who sees what', () => {
  test('admin, a share key with photos, one with activity only, one with the forecast only', () => {
    const p = (role: 'admin' | 'share', scopes?: string[]) => ({ url: URL_, token: 'x', role, scopes, pairedAt: 0 });
    expect([canSeePhotos(p('admin')), canSeeSeason(p('admin'))]).toEqual([true, true]);
    expect([canSeePhotos(p('share', ['activity', 'photos'])), canSeeSeason(p('share', ['activity', 'photos']))]).toEqual([true, true]);
    expect([canSeePhotos(p('share', ['activity'])), canSeeSeason(p('share', ['activity']))]).toEqual([false, true]);
    expect([canSeePhotos(p('share', ['forecast'])), canSeeSeason(p('share', ['forecast']))]).toEqual([false, false]);
    // photos without activity makes no sense (the server refuses it): no photos then
    expect(canSeePhotos(p('share', ['photos']))).toBe(false);
    expect(canSeePhotos(null)).toBe(false);
  });
});

describe('the season log', () => {
  test('keeps only what the screen shows: no notes, locations, people, weather or feeder times', () => {
    const s = normalizeSeason(RAW);
    expect(s.cameras).toEqual({ 'cam-a': 'Water hole' });
    expect(JSON.stringify(s)).not.toMatch(/secret note|people|feeder|lat|lon|12:00:00/);
    expect(s.log.turkey[0]).toEqual({ start: '2026-11-14T09:00:00', end: '2026-11-14T09:30:00', most: 4, cameras: ['cam-a'], photo: 13, confidence: 0.35, checked: false });
    expect(s.log.doe[0].checked).toBe(true);
    expect(s.log.doe[1].photo).toBeNull();
  });

  test('bad rows and bad shapes are dropped, not shown', () => {
    expect(() => normalizeSeason(null)).toThrow();
    const s = normalizeSeason({ groups: ['buck', 'ghost', 3], log: { buck: [['not a time'], 'x', ['2026-11-14T06:40:00', 7, 'x', 5, -1]] } });
    expect(s.groups).toEqual(['buck']);
    expect(s.log.buck).toHaveLength(1);
    expect(s.log.buck[0]).toMatchObject({ end: '2026-11-14T06:40:00', most: 1, cameras: [], photo: null });
  });

  test('days newest first, the animals spotted (no "All deer" sum), and the cards for All or one animal', () => {
    const s = normalizeSeason(RAW);
    expect(visitDays(s)).toEqual([{ day: '2026-11-15', visits: 1 }, { day: '2026-11-14', visits: 3 }]);
    expect(spottedOn(s, '2026-11-14')).toEqual([
      { group: 'buck', name: 'Buck', visits: 1 },
      { group: 'doe', name: 'Doe', visits: 1 },
      { group: 'turkey', name: 'Turkey', visits: 1 },
    ]);
    expect(dayCards(s, '2026-11-14', 'all').map((c) => c.group)).toEqual(['buck', 'turkey', 'doe']); // oldest first
    expect(dayCards(s, '2026-11-14', 'doe').map((c) => c.start)).toEqual(['2026-11-14T17:10:00']);
  });

  test("the web page's wording: Photos from, All, model guess", () => {
    const s = normalizeSeason(RAW);
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: true }).head).toBe('Photos from Sat, Nov 14 · 3 visits, all animals');
    expect(dayCaption({ day: '2026-11-14', all: false, name: 'Buck', n: 1, photos: true }).head).toBe('Photos from Sat, Nov 14 · Buck · 1 visit');
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: false })).toEqual({ head: 'Visits on Sat, Nov 14 · 3 visits, all animals', note: 'Photos aren’t shared with this key.' });
    expect(dayCaption({ day: '2026-11-14', all: true, name: '', n: 3, photos: false, needApp: true }).note).toBe(WEB_PHOTOS_NOTE);
    expect(WEB_PHOTOS_NOTE).toMatch(/Android app.*iPhone.*Safari/);
    expect(badge(s.log.turkey[0])).toBe('model guess 35%');
    expect(badge(s.log.doe[0])).toBe('checked');
    expect(cardTime(s.log.turkey[0])).toBe('9:00 am–9:30 am · ×4');
    expect(cardTime(s.log.doe[0])).toBe('5:10 pm · ×3');
  });

  test('fetched with the key in the Authorization header from /web/api/season, and never saved on the phone', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const before = await kvKeys('');
    await getSeason({ cameras: ['cam-a'] });
    const c = calls.find((x) => x.url.includes('/web/api/season'))!;
    expect(c.url).toBe(`${URL_}/web/api/season?cameras=cam-a`);
    expect(c.init.headers.Authorization).toBe('Bearer chs_photos');
    expect(calls.every((x) => !x.url.includes('chs_photos'))).toBe(true);
    expect(await kvKeys('')).toEqual(before);
  });

  test('webBase refuses addresses apiBase refuses', () => {
    expect(webBase(URL_)).toBe(`${URL_}/web/api`);
    expect(() => webBase('javascript:alert(1)')).toThrow();
  });
});

describe('photos', () => {
  test('admin: the key goes in a header, never the address; an object URL comes back', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const u = await fetchPhoto(11, 'thumb');
    expect(u).toMatch(/^blob:/);
    const c = calls.find((x) => x.url.includes('/photos/11'))!;
    expect(c.url).toBe(`${URL_}/web/api/photos/11/thumb`);
    expect(c.url).not.toMatch(/token|key=|test-token/);
    expect(c.init.headers.Authorization).toBe('Bearer test-token');
    expect(c.init.credentials).toBe('omit');
  });

  test('share key with photos: asked with no caching (no-store), the full photo from /photos/{id}', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    await fetchPhoto(12, 'full');
    const c = calls.find((x) => x.url.endsWith('/web/api/photos/12'))!;
    expect(c.init.cache).toBe('no-store');
    expect(c.init.headers['Cache-Control']).toBe('no-store');
    expect(c.url).not.toContain('chs_photos');
  });

  test('admin requests may use the normal cache', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    await fetchPhoto(12, 'full');
    expect(calls.find((x) => x.url.endsWith('/photos/12'))!.init.cache).toBeUndefined();
  });

  test("a share key without photos is refused by the server (403), and it's an error, not a picture", async () => {
    await pair(manualPairing(URL_, 'chs_text'));
    await expect(fetchPhoto(12, 'thumb')).rejects.toMatchObject({ status: 403 });
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  test("the server's own \"not available\" picture is PhotoUnavailable", async () => {
    await pair(manualPairing(URL_, 'test-token'));
    await expect(fetchPhoto(13, 'thumb')).rejects.toBeInstanceOf(PhotoUnavailable);
    await expect(fetchPhoto(0, 'thumb')).rejects.toBeInstanceOf(PhotoUnavailable);
  });

  test('photos are never written to the phone: no new database keys after fetching some', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const before = await kvKeys('');
    await fetchPhoto(11, 'thumb');
    await fetchPhoto(12, 'full');
    expect(await kvKeys('')).toEqual(before);
  });

  test('offline: a connection failure is thrown as is (the screen says photos need a connection)', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    (globalThis.fetch as any).mockImplementation(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(fetchPhoto(11, 'thumb')).rejects.toThrow('Failed to fetch');
  });
});

describe('phone (native HTTP)', () => {
  beforeEach(() => (native.on = true));

  test('the image comes back as base64 from CapacitorHttp, headers in the request, nothing in the address', async () => {
    native.request.mockResolvedValue({ status: 200, data: btoa('\xff\xd8\xff'), headers: { 'Content-Type': 'image/jpeg' } });
    const r = await getImage('https://forecast.example.com/web/api/photos/5', { headers: { Authorization: 'Bearer chs_x' }, noStore: true });
    expect(r.blob.size).toBe(3);
    expect(r.blob.type).toBe('image/jpeg');
    const req = native.request.mock.calls[0][0];
    expect(req).toMatchObject({ method: 'GET', url: 'https://forecast.example.com/web/api/photos/5', responseType: 'blob' });
    expect(req.headers).toMatchObject({ Authorization: 'Bearer chs_x', 'Cache-Control': 'no-store' });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('errors and the "not available" header come through', async () => {
    native.request.mockResolvedValue({ status: 403, data: { detail: 'no' }, headers: {} });
    await expect(getImage('https://forecast.example.com/web/api/photos/5', {})).rejects.toMatchObject({ status: 403, detail: 'no' });
    native.request.mockResolvedValue({ status: 200, data: btoa('x'), headers: { 'X-CHF-Photo': 'unavailable' } });
    expect((await getImage('https://forecast.example.com/web/api/photos/5', {})).headers['x-chf-photo']).toBe('unavailable');
  });

  test('a key is never sent over plain http without an agreement', async () => {
    await expect(getImage('http://forecast.example.com/web/api/photos/5', { headers: { Authorization: 'Bearer x' } })).rejects.toThrow(/unencrypted/);
    expect(native.request).not.toHaveBeenCalled();
  });
});

describe('PhotoUrls', () => {
  test('runs a few at a time, and clear() revokes every URL it made', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    let open = 0,
      most = 0;
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => {
      open++;
      most = Math.max(most, open);
      await new Promise((r) => setTimeout(r, 5));
      open--;
      return real(url, init);
    });
    const urls = new PhotoUrls(2);
    const got = await Promise.all([11, 12, 14, 15, 16].map((id) => urls.get(id, 'thumb')));
    expect(most).toBeLessThanOrEqual(2);
    expect(urls.size).toBe(5);
    urls.drop(got[0]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith(got[0]);
    urls.clear();
    expect(urls.size).toBe(0);
    for (const u of got) expect(URL.revokeObjectURL).toHaveBeenCalledWith(u);
  });

  test('a fetch still waiting when cleared is cancelled and leaves no URL behind', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const urls = new PhotoUrls(1);
    const a = urls.get(11, 'thumb');
    const b = urls.get(12, 'thumb');
    urls.clear();
    await expect(b).rejects.toThrow('Cancelled');
    await a.catch(() => {});
    expect(urls.size).toBe(0);
  });
});
