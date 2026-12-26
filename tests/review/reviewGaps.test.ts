// Independent review (qa-r3): gaps the branch authors' tests don't cover. Each test here FAILS on the merged tree and
// shows a real problem. Made-up data only.
import { strToU8, zipSync } from 'fflate';
import { restoreBackup } from '../../src/lib/backup';
import { explainError, noPctLabel, normalizeForecast, pctNote, sitRange } from '../../src/lib/forecastServer';
import { getDb, resetDbForTests } from '../../src/lib/db';
import { listShapes, listWaypoints } from '../../src/lib/markups';
import { HttpError } from '../../src/lib/platform/http';
import { resetFakeFiles } from '../helpers/fakeFiles';
import { resetNodeDbs } from '../helpers/nodeSql';

const zipOf = (manifest: unknown) => zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify(manifest)) });
const BASE = { format: 'cheap-hunter-backup', version: 1, created: 1 };
const BAD_WORDS = /\bNaN\b|Invalid Date|\bundefined\b|\[object Object\]|\bInfinity\b/;

describe('fix/location-missing', () => {
  // The released servers (v0.1.39 to v0.1.42) never send pct_reason "no_location" or location_missing: with no
  // location they say pct_reason "not_reliable" and properties[].location_set false. That is the user's real setup.
  const older = normalizeForecast({
    status: 'ok',
    properties: [{ property_id: 1, name: 'Home place', location_set: false, cameras: [] }],
    animals: { deer_all: { name: 'Any deer', show_pct: false, pct_reason: 'not_reliable',
      pct_note: 'Not reliable enough yet on your photos: when the forecast was checked against them, its percentages for this animal were further off than it allows.',
      windows: [{ start: '2026-12-26T06:00:00', end: '2026-12-26T08:00:00', p: null, pct: null, ratio: 1.9 }], hours: [] } },
  });
  test('a released server with no location: the card says "Location needed", not "Not reliable yet"', () => {
    expect(noPctLabel(older, older.animals.deer_all)).toBe('Location needed');
  });
  test('a released server with no location: no "Not reliable enough yet on your photos" note beside the no-location banner', () => {
    expect(pctNote(older.animals.deer_all)).toBeNull();
  });
});

describe('fix/heldout-range', () => {
  test.each([
    [{ pct_low: 43, pct_high: 15 }],       // the wrong way round
    [{ pct_low: -5, pct_high: 150 }],      // out of 1..99
    [{ pct_low: 15.3333, pct_high: 43.5 }],// not whole numbers
    [{ pct_low: 20, pct_high: 20 }],       // not a range
  ])('a junk range is never shown as it came: %j', (w) => {
    const s = sitRange(w as any);
    if (s === null) return;
    expect(s).not.toMatch(BAD_WORDS);
    const m = /^about (\d+)–(\d+)%$/.exec(s);
    expect(m).not.toBeNull();
    expect(+m![1]).toBeGreaterThanOrEqual(1);
    expect(+m![2]).toBeLessThanOrEqual(99);
    expect(+m![1]).toBeLessThan(+m![2]);
  });
});

describe('ux/app-walk + test/bad-data: explainError', () => {
  test('a 4xx whose detail is only spaces never shows a lone "."', () => {
    const m = explainError(new HttpError(400, '   '));
    expect(m.trim().length).toBeGreaterThan(10);
  });
});

describe('test/bad-data: restore', () => {
  beforeEach(() => {
    resetNodeDbs();
    resetDbForTests();
    resetFakeFiles();
  });

  test('a spot whose place is not a number (or off the planet) is skipped, not restored as a spot nobody can open', async () => {
    await restoreBackup(zipOf({ ...BASE, tables: { waypoints: [
      { id: 'w1', name: 'Good stand', icon: 'stand', color: '#f00', lat: 33.3, lon: -108.45, created: 1 },
      { id: 'w2', name: 'Text place', icon: 'stand', color: '#f00', lat: 'abc', lon: 'def', created: 2 },
      { id: 'w3', name: 'Off the planet', icon: 'stand', color: '#f00', lat: 200, lon: 999, created: 3 },
      { id: 'w4', name: 'Bad date', icon: 'stand', color: '#f00', lat: 33.31, lon: -108.46, created: 'yesterday' },
    ] } }));
    for (const w of await listWaypoints()) {
      expect(typeof w.lat === 'number' && Math.abs(w.lat) <= 90, `${w.id} lat ${w.lat}`).toBe(true);
      expect(typeof w.lon === 'number' && Math.abs(w.lon) <= 180, `${w.id} lon ${w.lon}`).toBe(true);
      expect(typeof w.created === 'number', `${w.id} created ${w.created}`).toBe(true);
    }
  });

  test('one area whose outline is damaged does not break the list of every area', async () => {
    await restoreBackup(zipOf({ ...BASE, tables: { shapes: [
      { id: 's1', name: 'Hunt area', type: 'polygon', color: '#ff0', coords: '[[-108.45,33.3],[-108.46,33.3],[-108.46,33.31]]', created: 1 },
      { id: 's2', name: 'Damaged', type: 'polygon', color: '#ff0', coords: 'not json', created: 2 },
      { id: 's3', name: 'Empty', type: 'polygon', color: '#ff0', coords: '', created: 3 },
    ] } }));
    const shapes = await listShapes();   // throws: every area and line is gone from the map and the list
    expect(shapes.map((s) => s.id)).toContain('s1');
  });

  test('a walk that was skipped as damaged leaves none of its points behind', async () => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables: {
      tracks: [{ id: 't1', color: '#00f', started: 10 }],                       // no name: skipped
      track_points: [{ track_id: 't1', t: 1, lat: 33.3, lon: -108.45 }, { track_id: 't1', t: 2, lat: 33.31, lon: -108.45 }],
    } }));
    expect(counts.tracks).toBe(0);
    const left = await (await getDb()).all<{ n: number }>('SELECT COUNT(*) AS n FROM track_points');
    expect(left[0].n).toBe(0);
  });
});
