/**
 * The no-location message matches what is on the screen and names what is missing (M1), on released servers too
 * (L3); a junk range is never shown as it came (L1); an error with no words is never a lone "." (L2).
 * Made-up server answers only.
 */
import { explainError, locationBanner, locationMissing, locationRow, noPctLabel, normalizeForecast, pctNote, sitRange } from '../../src/lib/forecastServer';
import { HttpError } from '../../src/lib/platform/http';

const BAD_WORDS = /\bNaN\b|Invalid Date|\bundefined\b|\[object Object\]|\bInfinity\b|\bnull\b/;
const prop = (property_id: number, name: unknown, location_set?: unknown) => ({ property_id, name, location_set, cameras: [] }) as any;
const MIXED = { location_missing: true, properties: [prop(1, 'West Fork', false), prop(2, 'Home place', true), prop(3, 'North ridge', false)] };
const NONE = { location_missing: true, properties: [prop(1, 'Home place', false)] };

describe('M1: the banner says only what is true of the screen under it', () => {
  test('some properties have a location: the ones without are named, and nobody is told there is no forecast above a list of sits', () => {
    const owner = locationBanner(MIXED, { admin: true, sits: 5 })!;
    expect(owner).toBe('No location set for West Fork and North ridge: no sunrise, sunset, weather or week forecast there. Set them in Server settings → Location & time. The forecast below is for Home place.');
    expect(owner).not.toContain('Until then there’s no forecast for the coming week');
    const buddy = locationBanner(MIXED, { admin: false, sits: 5 })!;
    expect(buddy).toBe('The server’s owner hasn’t set the location for West Fork and North ridge yet, so there are no sunrise, sunset or weather times and no forecast for the coming week there. The forecast below is for Home place.');
    expect(buddy).not.toContain('Server settings');
  });

  test('one property without, one with: "it", not "them"', () => {
    const fc = { location_missing: true, properties: [prop(1, 'West Fork', false), prop(2, 'Home place', true)] };
    expect(locationBanner(fc, { admin: true, sits: 3 })).toContain('No location set for West Fork: no sunrise, sunset, weather or week forecast there. Set it in');
  });

  test('some properties have a location but no sits are left this week: still names them, and says who the forecast is for', () => {
    expect(locationBanner(MIXED, { admin: true, sits: 0 })).toContain('The forecast is only for Home place.');
  });

  test('no property has a location and there are no sits: no forecast for the coming week (true here)', () => {
    expect(locationBanner(NONE, { admin: true, sits: 0 })).toBe('No location set: set your cameras’ location in Server settings → Location & time for sunrise, sunset and weather. Until then there’s no forecast for the coming week.');
    expect(locationBanner(NONE, { admin: false, sits: 0 })).toBe('The server’s owner hasn’t set the cameras’ location yet, so there are no sunrise, sunset or weather times and no forecast for the coming week.');
  });

  test('no property has a location but sits are shown (a released server): it does not say there is no forecast', () => {
    const owner = locationBanner(NONE, { admin: true, sits: 4 })!;
    expect(owner).toBe('No location set: set your cameras’ location in Server settings → Location & time for sunrise, sunset and weather. Until then the sits below go without them.');
    expect(locationBanner(NONE, { admin: false, sits: 4 })).toBe('The server’s owner hasn’t set the cameras’ location yet, so there are no sunrise, sunset or weather times. The sits below go without them.');
  });

  test('several properties, none with a location: they are named', () => {
    const fc = { location_missing: true, properties: [prop(1, 'West Fork', false), prop(2, 'North ridge', false)] };
    expect(locationBanner(fc, { admin: true, sits: 0 })).toContain('No location set for West Fork and North ridge: set your cameras’ location');
  });

  test('many properties: a short list, not a banner full of names', () => {
    const fc = { location_missing: true, properties: [prop(9, 'Home place', true), ...['A', 'B', 'C', 'D', 'E'].map((n, i) => prop(i, `Lease ${n}`, false))] };
    expect(locationBanner(fc, { admin: true, sits: 2 })).toContain('No location set for Lease A, Lease B and 3 more:');
    const three = { location_missing: true, properties: [prop(9, 'Home place', true), prop(1, 'A', false), prop(2, 'B', false), prop(3, 'C', false)] };
    expect(locationBanner(three, { admin: true, sits: 2 })).toContain('No location set for A, B and C:');
  });

  test.each([
    ['nothing missing', { location_missing: false, properties: [prop(1, 'Home place', true)] }],
    ['an older server that says nothing', { properties: [prop(1, 'Home place')] }],
    ['no properties at all', {}],
    ['no forecast', null],
    ['no forecast (undefined)', undefined],
  ])('no banner: %s', (_what, fc) => {
    expect(locationBanner(fc as any, { admin: true, sits: 3 })).toBeNull();
  });

  test.each([
    ['the server says missing but lists no properties', { location_missing: true }],
    ['properties that are not a list', { location_missing: true, properties: 'x' }],
    ['properties with junk in them', { location_missing: true, properties: [null, 5, 'x', {}] }],
    ['names that are not text', { location_missing: true, properties: [prop(1, 5, false), prop(2, null, false), prop(3, {}, true)] }],
    ['blank names', { location_missing: true, properties: [prop(1, '', false), prop(2, '   ', true)] }],
    ['location_set that is not yes or no', { location_missing: true, properties: [prop(1, 'A', 'no'), prop(2, 'B', 1)] }],
  ])('junk in the answer still gives plain words and no junk on screen: %s', (_what, raw) => {
    const fc = normalizeForecast({ status: 'ok', animals: {}, ...raw });
    for (const admin of [true, false]) for (const sits of [0, 3]) {
      const s = locationBanner(fc, { admin, sits })!;
      expect(s, JSON.stringify(raw)).toMatch(/location/);
      expect(s).not.toMatch(BAD_WORDS);
      expect(s).not.toMatch(/for\s*(:|yet|\.)| and\s*(:|\.)|,\s*,/);
    }
  });

  test('location_missing that is not yes or no is ignored: each property speaks for itself', () => {
    expect(locationMissing(normalizeForecast({ animals: {}, location_missing: 'yes', properties: [prop(1, 'A', true)] }))).toBe(false);
    expect(locationMissing(normalizeForecast({ animals: {}, location_missing: 'no', properties: [prop(1, 'A', false)] }))).toBe(true);
    expect(locationMissing(normalizeForecast({ animals: {}, location_missing: 1 }))).toBe(false);
  });
});

describe('M1: the Server screen row', () => {
  test('some properties have a location: names the ones without, and does not say the whole week has no forecast', () => {
    expect(locationRow({ location_set: false }, MIXED)).toEqual({
      label: 'No location set for West Fork and North ridge',
      sub: 'No sunrise, sunset, weather or week forecast there. Tap to set them in Server settings → Location & time.',
    });
  });
  test('none has one, or the forecast could not be read: the plain row', () => {
    const plain = { label: 'No location set: no sunrise, sunset, weather or week forecast', sub: 'Tap to set your cameras’ location in Server settings → Location & time.' };
    expect(locationRow({ location_set: false }, NONE)).toEqual(plain);
    expect(locationRow({ location_set: false }, null)).toEqual(plain);
    expect(locationRow({ location_set: false })).toEqual(plain);
    expect(locationRow({ location_set: false }, { properties: 'x' } as any)).toEqual(plain);
  });
  test.each([[{ location_set: true }], [{}], [null], [undefined], [{ location_set: 'no' }], [{ location_set: 0 }]])('no row: %j', (status) => {
    expect(locationRow(status as any, MIXED)).toBeNull();
  });
});

describe('L3: a released server (v0.1.39 to v0.1.42) with no location', () => {
  const answer = (over: Record<string, unknown> = {}, animal: Record<string, unknown> = {}) => normalizeForecast({
    status: 'ok',
    properties: [{ property_id: 1, name: 'Home place', location_set: false, cameras: [] }],
    animals: { deer_all: { name: 'Any deer', show_pct: false, pct_reason: 'not_reliable',
      pct_note: 'Not reliable enough yet on your photos: when the forecast was checked against them, its percentages for this animal were further off than it allows.',
      windows: [{ start: '2026-12-26T06:00:00', end: '2026-12-26T08:00:00', p: null, pct: null, ratio: 1.9 }], hours: [], ...animal } },
    ...over,
  });

  test('the card says "Location needed", and the "not reliable on your photos" note is not shown beside the banner', () => {
    const fc = answer();
    expect(noPctLabel(fc, fc.animals.deer_all)).toBe('Location needed');
    expect(pctNote(fc.animals.deer_all)).toBeNull();
    expect(locationBanner(fc, { admin: true, sits: 1 })).toContain('Until then the sits below go without them.');
  });

  test('an animal that does show a percentage keeps it and its notes', () => {
    const fc = answer({}, { show_pct: true, pct_reason: null, pct_note: null });
    expect(fc.animals.deer_all.pct_reason).toBeNull();
  });

  test('still checking: "Checking…" stays (it may yet pass)', () => {
    const fc = answer({}, { pct_reason: 'checking', pct_note: 'Checking the forecast against your photos…' });
    expect(fc.animals.deer_all.pct_reason).toBe('checking');
  });

  test('only some properties lack a location on a released server: the server\'s own reason is kept (the cause is not known)', () => {
    const fc = answer({ properties: [{ property_id: 1, name: 'Home place', location_set: false }, { property_id: 2, name: 'Lease', location_set: true }] });
    expect(noPctLabel(fc, fc.animals.deer_all)).toBe('Not reliable yet');
    expect(pctNote(fc.animals.deer_all)).toContain('Not reliable enough yet');
  });

  test('a newer server speaks for itself: its own reason is never overwritten', () => {
    const fc = answer({ location_missing: true });
    expect(fc.animals.deer_all.pct_reason).toBe('not_reliable');
    const ok = answer({ location_missing: false });
    expect(ok.animals.deer_all.pct_reason).toBe('not_reliable');
  });

  test('a location set, or a server too old to say: nothing is changed', () => {
    expect(answer({ properties: [{ property_id: 1, name: 'Home place', location_set: true }] }).animals.deer_all.pct_reason).toBe('not_reliable');
    expect(answer({ properties: [{ property_id: 1, name: 'Home place' }] }).animals.deer_all.pct_reason).toBe('not_reliable');
    expect(answer({ properties: undefined }).animals.deer_all.pct_reason).toBe('not_reliable');
    expect(answer({ properties: [] }).animals.deer_all.pct_reason).toBe('not_reliable');
  });
});

describe('L1: a range is shown only as whole numbers from 1 to 99, low first', () => {
  test.each([
    [{ pct_low: 15, pct_high: 43 }, 'about 15–43%'],
    [{ pct_low: 1, pct_high: 99 }, 'about 1–99%'],
    [{ pct_low: 43, pct_high: 15 }, 'about 15–43%'],         // the wrong way round
    [{ pct_low: -5, pct_high: 150 }, null],                  // no percentages at all (round 2, N3): left out, never an empty "about 1–99%"
    [{ pct_low: 15, pct_high: 150 }, null],
    [{ pct_low: -1, pct_high: 40 }, null],
    [{ pct_low: 0, pct_high: 100 }, 'about 1–99%'],          // real percentages at the very ends still read 1 to 99
    [{ pct_low: 15.3333, pct_high: 43.5 }, 'about 15–44%'],  // not whole numbers
    [{ pct_low: 0, pct_high: 12 }, 'about 1–12%'],
    [{ pct_low: 20, pct_high: 20 }, null],                    // not a range
    [{ pct_low: 20.2, pct_high: 19.8 }, null],                // the same once rounded
    [{ pct_low: 150, pct_high: 200 }, null],                  // both past the top: the same once kept in 1..99
    [{ pct_low: '15', pct_high: '43' }, null],                // text
    [{ pct_low: NaN, pct_high: 43 }, null],
    [{ pct_low: 15, pct_high: Infinity }, null],
    [{ pct_low: null, pct_high: 43 }, null],
    [{ pct_low: 15 }, null],
    [{ pct_high: 43 }, null],
    [{}, null],
    [{ pct_low: {}, pct_high: [] }, null],
  ])('%j -> %j', (w, want) => {
    const s = sitRange(w as any);
    expect(s).toBe(want);
    if (s) expect(s).not.toMatch(BAD_WORDS);
  });
});

describe('L2: an error with no words in it', () => {
  test.each(['   ', '.', ' . ', '...', '!', '\n\t', '—'])('a 4xx whose detail is %j never shows it alone', (detail) => {
    const m = explainError(new HttpError(400, detail));
    expect(m.trim().length).toBeGreaterThan(10);
    expect(m).toMatch(/[a-z]{3}/i);
  });
  test.each([
    [403, '   ', "This key isn't allowed to do that."],
    [403, 'photos are off for this key', 'Not allowed: photos are off for this key.'],
    [403, 'Photos are off for this key.', 'Not allowed: Photos are off for this key.'],
    [404, ' ', 'The server has no such page. Is this a CheapHunter Forecast server?'],
    [404, 'No such camera', 'No such camera'],
    [422, ' . ', 'The server said HTTP 422.'],
    [400, 'That pairing code has expired', 'That pairing code has expired.'],
    [400, 'That pairing code has expired.', 'That pairing code has expired.'],
    [409, '  Already there  ', 'Already there.'],
  ])('HTTP %i with detail %j -> %j', (status, detail, want) => {
    expect(explainError(new HttpError(status, detail))).toBe(want);
  });
});
