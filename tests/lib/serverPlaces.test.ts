// Cameras & properties in the server shell (src/server/places.ts): junk, gaps and out-of-range values end as "not
// set" or are dropped; dates and locations are checked in plain words. Names and coordinates are made up.
import { cameraPatch, createPlacesClient, daysIn, mdText, normalizeCameras, normalizePlaces, normalizeTrips, parseMd, parseSpot, PLACES_ROUTES, propertyPatch, propertyValue, toMd, type Property } from '../../src/server/places';
import { SERVER_SECTIONS } from '../../src/server/nav';
import { routes } from '../../src/server/router';

const JUNK = [undefined, null, '', 'abc', 0, -1, NaN, {}, { x: 1 }, true, [null, 5, 'x', {}, { property_id: 'a' }, { refill_id: 0 }, { camera: 7 }]];
const prop = (o: object = {}) => ({
  property_id: 1, name: 'River farm', note: 'North gate', lat: 36.07, lon: -84.87, default: true, delete_blocked: 'the first property can’t be deleted', cameras: [{ camera: 'A' }, { camera: 'B' }],
  rut: { peak: '11-15', source: 'preset', preset: '11-15', label: 'typical for Tennessee, estimate', advice: 'Fine-tune it if you know better.', fallback: '' }, ...o,
});
const P = (o: object = {}): Property => normalizePlaces([prop(o)])[0];

describe('month and day', () => {
  test.each(['02-30', '13-01', '00-10', '11-00', '11-31', '1-5', 'Nov 15', '', null, 1115, '11-15x'])('%j is not a date', (v) => {
    expect(parseMd(v)).toBeNull();
    expect(mdText(v)).toBe('');
  });
  test('real dates, leap day included', () => {
    expect(parseMd('02-29')).toEqual({ month: 2, day: 29 });
    expect(mdText('11-05')).toBe('Nov 5');
    expect(toMd(1, 9)).toBe('01-09');
    expect([1, 2, 4, 12, 0, 13, 1.5, NaN].map(daysIn)).toEqual([31, 29, 30, 31, 0, 0, 0, 0]);
  });
});

describe('location', () => {
  test.each([['36.07, -84.87', 36.07, -84.87], ['36.07 -84.87', 36.07, -84.87], ['(33.3,-108.45)', 33.3, -108.45], [' -45.123456789 ; 170 ', -45.12346, 170]])('%j is a spot', (v, lat, lon) => {
    expect(parseSpot(v as string)).toEqual({ spot: { lat, lon } });
  });
  test.each(['abc', '36.07', '36,07, -84', '200, 10', '10, 200', '0, 0', '36.07N 84.87W', '1e5, 2', 'NaN, NaN'])('%j: a plain problem', (v) => {
    const r = parseSpot(v);
    expect('problem' in r && r.problem.length > 10).toBe(true);
  });
  test('nothing entered is its own answer', () => {
    expect(parseSpot('   ')).toEqual({ empty: true });
    expect(parseSpot(undefined as any)).toEqual({ empty: true });
  });
});

describe('properties', () => {
  test.each(JUNK)('junk %j: an empty list', (raw) => expect(normalizePlaces(raw)).toEqual([]));

  test('a property with gaps: no location is flagged, bad rut dates dropped, never NaN', () => {
    const p = normalizePlaces([{ property_id: 2, name: '', lat: 200, lon: 'x', rut: { peak: '02-30', preset: 'soon', fallback: '11-10', source: 'manual' }, cameras: 'none' }, prop(), prop({ name: 'Twice' })]);
    expect(p.map((x) => x.id)).toEqual([2, 1]);
    expect(p[0]).toMatchObject({ name: 'Property 2', spot: null, cameras: 0, keep: '', first: false, rut: { peak: '', own: false, typical: '', fallback: '11-10' } });
    expect(propertyValue(p[0])).toEqual({ text: 'Needs a location', warn: true });
    // the server's own location is used for it: said, not flagged
    expect(propertyValue(p[0], 'server')).toEqual({ text: 'Uses the server’s location', warn: false });
    expect(propertyValue(p[0], 'cameras')).toEqual({ text: 'Uses your cameras’ spots', warn: false });
    expect(propertyValue(p[1], 'server')).toEqual({ text: 'Rut Nov 15', warn: false });
    expect(propertyValue(p[1])).toEqual({ text: 'Rut Nov 15', warn: false });
    expect(propertyValue(P({ rut: {} }))).toEqual({ text: 'No rut date', warn: false });
    expect(normalizePlaces([prop({ lat: 0, lon: 0 })])[0].spot).toBeNull();
    expect(JSON.stringify(p)).not.toContain('NaN');
  });

  test('saving sends only what changed', () => {
    const p = P();
    const same = { name: 'River farm', note: 'North gate', spot: '36.07, -84.87', rut: '11-15' };
    expect(propertyPatch(p, same)).toEqual({ body: {} });
    expect(propertyPatch(p, { ...same, name: ' Creek bottom ' })).toEqual({ body: { name: 'Creek bottom' } });
    expect(propertyPatch(p, { ...same, spot: '33.3, -108.45' })).toEqual({ body: { lat: 33.3, lon: -108.45 } });
    expect(propertyPatch(p, { ...same, rut: '11-20' })).toEqual({ body: { rut_peak: '11-20' } });
    expect(propertyPatch(p, { ...same, rut: '' })).toEqual({ body: { rut_reset: true } });
    // back to the typical date from the owner's own: a reset, so it follows the location again
    expect(propertyPatch(P({ rut: { peak: '11-20', source: 'manual', preset: '11-15' } }), { ...same, rut: '11-15' })).toEqual({ body: { rut_reset: true } });
  });

  test.each([
    [{ name: '  ' }, /name/],
    [{ name: 'x'.repeat(81) }, /too long/],
    [{ spot: '' }, /needs its location/],
    [{ spot: 'somewhere' }, /two numbers/],
    [{ spot: '95, 10' }, /latitude/],
    [{ spot: '0,0' }, /ocean/],
    [{ rut: '?' }, /month and the day/],
    [{ rut: '02-30' }, /month and the day/],
  ])('a form with %j is stopped with plain words', (change, words) => {
    const r = propertyPatch(P(), { name: 'River farm', note: '', spot: '36.07, -84.87', rut: '11-15', ...change });
    expect('problem' in r && r.problem).toMatch(words);
  });

  test('a property with no location yet must get one', () => {
    const r = propertyPatch(P({ lat: null, lon: null }), { name: 'River farm', note: 'North gate', spot: '', rut: '11-15' });
    expect('problem' in r && r.problem).toMatch(/^Add the location/);
  });
});

describe('cameras and trips', () => {
  test.each(JUNK)('junk %j: empty lists', (raw) => {
    expect(normalizeCameras(raw)).toEqual([]);
    expect(normalizeTrips(raw)).toEqual([]);
  });

  test('cameras: a missing name is its id, an unknown clock is the usual one, sorted by name', () => {
    const c = normalizeCameras([{ camera: 'CAM10', name: 'Ridge 10', clock: 'moon', property_id: 'x' }, { camera: 'CAM2', name: 'Ridge 2', clock: 'always_std', property_id: 3, lat: 36, lon: -84 }, { camera: 'X' }, { camera: 'X' }, { camera: '' }]);
    expect(c.map((x) => x.name)).toEqual(['Ridge 2', 'Ridge 10', 'X']);
    expect(c[1]).toMatchObject({ clock: 'local', propertyId: null, placed: false });
    expect(c[0]).toMatchObject({ clock: 'always_std', propertyId: 3, placed: true });
    expect(cameraPatch(c[0], { name: 'Ridge 2', note: '', clock: 'always_std', propertyId: 3 })).toEqual({ body: {} });
    expect(cameraPatch(c[0], { name: 'Ridge two', note: 'By the oak', clock: 'local', propertyId: 4 })).toEqual({ body: { name: 'Ridge two', note: 'By the oak', clock: 'local', property_id: 4 } });
    expect(cameraPatch(c[0], { name: 'Ridge 2', note: '', clock: 'made up', propertyId: null })).toEqual({ body: {} });
    expect('problem' in cameraPatch(c[0], { name: ' ', note: '', clock: 'local', propertyId: 3 })).toBe(true);
  });

  test('trips: bad dates and ids dropped, unknown kinds blank, newest first', () => {
    const t = normalizeTrips([
      { refill_id: 1, ts: '2026-12-01T08:00:00', kind: 'card', camera: 'A', property_id: 1, note: ' swapped ' },
      { refill_id: 2, ts: '2026-12-20T17:30:00', kind: 'party' },
      { refill_id: 3, ts: 'Feb 30' },
      { refill_id: 4, ts: '2026-13-45T00:00:00' },
      { refill_id: 2, ts: '2026-12-21T00:00:00' },
      { refill_id: -1, ts: '2026-12-21T00:00:00' },
    ]);
    expect(t.map((x) => x.id)).toEqual([2, 1]);
    expect(t[0]).toMatchObject({ kind: '', camera: null, propertyId: null, note: '' });
    expect(t[1]).toMatchObject({ kind: 'card', camera: 'A', note: 'swapped' });
  });
});

describe('the calls', () => {
  test('owner routes on this server, the shell header, never a key; odd camera ids are escaped', async () => {
    const calls: any[] = [];
    const rec = (m: string) => vi.fn(async (url: string, a?: any, b?: any) => (calls.push({ m, url, body: b ? a : undefined, o: b ?? a }), m === 'PATCH' ? { camera: 'a b/c', name: 'Gate' } : []));
    const c = createPlacesClient('https://forecast.example.com/', { getJson: rec('GET'), postJson: rec('POST'), patchJson: rec('PATCH'), deleteJson: rec('DELETE') } as any);
    await c.properties();
    await c.saveCamera('a b/c', { name: 'Gate' });
    await c.deleteTrip(7);
    await c.addTrip({ ts: '2026-12-25T07:00:00', note: '', kind: '' });
    expect(calls.map((x) => `${x.m} ${x.url}`)).toEqual([
      'GET https://forecast.example.com/api/v1/properties',
      'PATCH https://forecast.example.com/api/v1/cameras/a%20b%2Fc',
      'DELETE https://forecast.example.com/api/v1/refills/7',
      'POST https://forecast.example.com/api/v1/refills',
    ]);
    expect(calls[3].body).toEqual({ ts: '2026-12-25T07:00:00', note: '' });
    for (const x of calls) expect(x.o.headers).toEqual({ Accept: 'application/json', 'X-CheapHunter-Shell': '1' });
  });

  test('a save the server answers with junk says so instead of showing a broken row', async () => {
    const c = createPlacesClient('', { getJson: vi.fn(), postJson: vi.fn(async () => ({})), patchJson: vi.fn(async () => null), deleteJson: vi.fn() } as any);
    await expect(c.addProperty('X', { lat: 1, lon: 2 })).rejects.toThrow(/didn’t send the property back/);
    await expect(c.saveProperty(1, { name: 'Y' })).rejects.toThrow(/Reload this page/);
  });

  test('the screen is in the new pages, owner-only; no route listed twice', () => {
    const s = SERVER_SECTIONS.find((x) => x.id === 'cameras');
    expect(s?.to).toBe('/settings/cameras');
    expect(routes.find((r) => r.path === s?.to)?.meta).toEqual({ admin: true });
    expect(new Set(PLACES_ROUTES).size).toBe(PLACES_ROUTES.length);
  });
});
