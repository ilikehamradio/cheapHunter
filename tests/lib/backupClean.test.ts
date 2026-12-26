/**
 * A damaged, hand-edited or other-version backup: every item is checked before anything is written, the restore is
 * all or nothing, what was left out is said in plain words, and the screens survive rows that are already damaged.
 * Made-up data only (demo places).
 */
import { strToU8, zipSync } from 'fflate';
import {
  describeRestored, describeSkipped, readBackup, restoreBackup, RESTORE_STOPPED, skippedWarning,
} from '../../src/lib/backup';
import { BACKUP_COLUMNS, cleanRow, colorOrNull, dateOrNull, latOrNull, lonOrNull, numberOrNull, outlineOrNull, type CheckedTable } from '../../src/lib/backupClean';
import { getDb } from '../../src/lib/db';
import { getWaypoint, listShapes, listWaypoints, NO_NAME, shortDate, spotListLine } from '../../src/lib/markups';
import { settings } from '../../src/lib/settings';
import { listTracks, trackCoords, visibleTracksGeoJSON } from '../../src/lib/tracking';

const zipOf = (manifest: unknown) => zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify(manifest)) });
const BASE = { format: 'cheap-hunter-backup', version: 1, created: 1 };
const BAD_WORDS = /\bNaN\b|Invalid Date|\bundefined\b|\[object Object\]|\bInfinity\b|\bnull\b/;
const SPOT = { id: 'w1', name: 'Good stand', icon: 'stand', color: '#8d5524', lat: 33.3, lon: -108.45, created: 1000 };
const count = async (table: string) => (await (await getDb()).first<{ n: number }>(`SELECT COUNT(*) n FROM ${table}`))!.n;

describe('the checks know every column the database has', () => {
  test.each(Object.keys(BACKUP_COLUMNS) as CheckedTable[])('%s', async (table) => {
    const cols = (await (await getDb()).all<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name).sort();
    expect(Object.keys(BACKUP_COLUMNS[table]).sort()).toEqual(cols);
  });

  test('everything the database insists on is either needed by the check or given its usual value', async () => {
    for (const table of Object.keys(BACKUP_COLUMNS) as CheckedTable[]) {
      const info = await (await getDb()).all<{ name: string; notnull: number }>(`PRAGMA table_info(${table})`);
      for (const c of info.filter((i) => i.notnull)) {
        const [, need, usual] = BACKUP_COLUMNS[table][c.name];
        const filledByRestore = table === 'waypoints' && (c.name === 'icon' || c.name === 'color');
        expect(need === 'need' || usual !== undefined || filledByRestore, `${table}.${c.name}`).toBe(true);
      }
    }
  });
});

describe('single values', () => {
  test.each([
    [33.3, 33.3], ['33.3', 33.3], [' -108.45 ', -108.45], ['1e3', 1000], [0, 0],
    ['abc', null], ['', null], ['12abc', null], [NaN, null], [Infinity, null], [-Infinity, null], [null, null], [undefined, null],
    [true, null], [[], null], [{}, null], ['0x10', null], ['Infinity', null],
  ])('numberOrNull(%j) = %j', (v, want) => expect(numberOrNull(v)).toBe(want));

  test.each([
    [90, 90], [-90, -90], [90.0001, null], [200, null], ['abc', null], [null, null],
  ])('latOrNull(%j) = %j', (v, want) => expect(latOrNull(v)).toBe(want));
  test.each([
    [180, 180], [-180, -180], [180.5, null], [999, null], ['def', null],
  ])('lonOrNull(%j) = %j', (v, want) => expect(lonOrNull(v)).toBe(want));

  test.each([
    [0, 0], [1700000000000, 1700000000000], [1.6, 2], ['1700000000000', 1700000000000],
    [-1, null], [8.64e15 + 1, null], [1e300, null], ['yesterday', null], ['2026-11-14', null], [null, null], [NaN, null],
  ])('dateOrNull(%j) = %j', (v, want) => expect(dateOrNull(v)).toBe(want));

  test.each([
    ['#f00', '#f00'], ['#FF3B30', '#FF3B30'], ['#ff3b3080', '#ff3b3080'], [' #abc ', '#abc'],
    ['red', null], ['#ff', null], ['#gggggg', null], [5, null], ['', null], [null, null], ['url(x)', null],
  ])('colorOrNull(%j) = %j', (v, want) => expect(colorOrNull(v)).toBe(want));

  test.each([
    ['[[-108.45,33.3],[-108.46,33.3],[-108.46,33.31]]', 'polygon', 3],
    ['[[-108.45,33.3],[-108.46,33.3]]', 'line', 2],
    [[[-108.45, 33.3], [-108.46, 33.3]], 'line', 2],
  ])('an outline that can be drawn: %j (%s)', (coords, type, n) => expect(outlineOrNull(coords, type)).toHaveLength(n));
  test.each([
    ['not json', 'polygon'], ['', 'polygon'], ['[]', 'line'], ['{}', 'line'], ['null', 'line'], ['5', 'line'],
    ['[[-108.45,33.3],[-108.46,33.3]]', 'polygon'],            // an area needs three corners
    ['[[-108.45,33.3]]', 'line'],                               // a line needs two ends
    ['[["a","b"],["c","d"]]', 'line'],                          // text, not places
    ['[[-108.45,33.3],[999,200]]', 'line'],                     // off the planet
    ['[[-108.45],[-108.46]]', 'line'],                          // half a place
    ['[[-108.45,33.3],null]', 'line'],
    [null, 'line'], [undefined, 'line'], [5, 'line'],
  ])('an outline that cannot: %j (%s)', (coords, type) => expect(outlineOrNull(coords, type)).toBeNull());
});

describe('one item', () => {
  test('a good spot comes through as it is', () => {
    expect(cleanRow('waypoints', SPOT)).toEqual(SPOT);
  });

  test.each([
    ['no id', { id: undefined }], ['a number for an id', { id: 5 }], ['an empty id', { id: '' }], ['a blank id', { id: '  ' }],
    ['no name', { name: undefined }], ['an empty name', { name: '' }], ['a name of spaces', { name: '   ' }], ['a list for a name', { name: ['x'] }],
    ['text for a place', { lat: 'abc', lon: 'def' }], ['off the planet', { lat: 200, lon: 999 }], ['no place', { lat: undefined }],
    ['an empty place', { lat: null, lon: null }], ['no longitude', { lon: undefined }],
    ['a date in words', { created: 'yesterday' }], ['a date before time', { created: -5 }], ['a date past the last one', { created: 1e300 }],
    ['no date', { created: undefined }],
  ])('a spot with %s is left out', (_what, change) => {
    expect(cleanRow('waypoints', { ...SPOT, ...change })).toBeNull();
  });

  test('what a spot can do without is emptied when it is wrong, and the spot is kept', () => {
    const r = cleanRow('waypoints', {
      ...SPOT, notes: { evil: 1 }, photo: 7, photos: ['x'], game: {}, antler_points: 'many', weight: 'heavy', taken_at: 'noon',
      facing: 'north', fov: [], server_camera: {}, color: 5, icon: {}, future_column: 'kept as text', other_future: { a: 1 },
    })!;
    expect(r).toMatchObject({ id: 'w1', name: 'Good stand', lat: 33.3, lon: -108.45, created: 1000 });
    for (const k of ['notes', 'photos', 'game', 'antler_points', 'weight', 'taken_at', 'facing', 'fov', 'server_camera', 'color', 'icon', 'other_future']) {
      expect(r[k], k).toBeNull();
    }
    expect(r.photo).toBe('7');
    expect(r.future_column).toBe('kept as text');
  });

  test('a place or a date written as text that is only a number is read as the number', () => {
    expect(cleanRow('waypoints', { ...SPOT, lat: '33.3', lon: '-108.45', created: '1000' })).toMatchObject({ lat: 33.3, lon: -108.45, created: 1000 });
  });

  test.each([null, undefined, 5, 'x', [], true])('not an item at all: %j', (raw) => {
    expect(cleanRow('waypoints', raw)).toBeNull();
  });

  test('a track: the usual color, length and shown-on-map when those are missing or wrong', () => {
    expect(cleanRow('tracks', { id: 't1', name: 'Walk in', started: 10 })).toEqual({ id: 't1', name: 'Walk in', started: 10, color: '#ff3b30', distance: 0, visible: 1 });
    expect(cleanRow('tracks', { id: 't1', name: 'Walk in', started: 10, ended: 5, distance: -3, visible: 'yes', color: 'blue' }))
      .toEqual({ id: 't1', name: 'Walk in', started: 10, ended: 10, distance: 0, visible: 1, color: '#ff3b30' });
    expect(cleanRow('tracks', { id: 't1', name: 'Walk in', started: 10, visible: 0 })).toMatchObject({ visible: 0 });
    expect(cleanRow('tracks', { id: 't1', color: '#00f', started: 10 })).toBeNull(); // no name
    expect(cleanRow('tracks', { id: 't1', name: 'Walk in', started: 'dawn' })).toBeNull();
  });

  test('an area: only a kind the app draws, with an outline it can read', () => {
    const ok = { id: 's1', name: 'Hunt area', type: 'polygon', color: '#ff0', coords: '[[-108.45,33.3],[-108.46,33.3],[-108.46,33.31]]', created: 1 };
    expect(cleanRow('shapes', ok)).toEqual(ok);
    expect(cleanRow('shapes', { ...ok, type: 'circle' })).toBeNull();
    expect(cleanRow('shapes', { ...ok, coords: 'not json' })).toBeNull();
    expect(cleanRow('shapes', { ...ok, coords: '' })).toBeNull();
    expect(cleanRow('shapes', { ...ok, name: '' })).toBeNull();
    expect(cleanRow('shapes', { ...ok, color: 'banana' })).toMatchObject({ color: '#ffb300' });
  });

  test('a parcel outline: text that is not an outline, or corners the wrong way round, is left out', () => {
    const ok = { key: 'demo:1', kind: 'parcel', source_id: 'demo', geom: '{"type":"Polygon","coordinates":[]}', minx: -108.46, miny: 33.3, maxx: -108.45, maxy: 33.31, updated: 0 };
    expect(cleanRow('features', ok)).toMatchObject({ key: 'demo:1' });
    expect(cleanRow('features', { ...ok, geom: 'not json' })).toBeNull();
    expect(cleanRow('features', { ...ok, geom: '[]' })).toBeNull();
    expect(cleanRow('features', { ...ok, geom: '{"type":"Polygon"}' })).toBeNull();
    expect(cleanRow('features', { ...ok, minx: 'west' })).toBeNull();
    expect(cleanRow('features', { ...ok, minx: 10, maxx: -10 })).toBeNull();
    expect(cleanRow('features', { ...ok, attrs: 'not json' })).toMatchObject({ attrs: null });
    expect(cleanRow('features', { ...ok, attrs: '[1]' })).toMatchObject({ attrs: null });
    expect(cleanRow('features', { ...ok, acres: 'lots' })).toMatchObject({ acres: null });
  });
});

describe('restoring a damaged backup', () => {
  test('H1: a walk with no name is left out with all of its points; the rest restores, and the words say what was left out', async () => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables: {
      waypoints: [SPOT],
      tracks: [{ id: 'tx', color: '#00f', started: 10 }],
      track_points: [{ track_id: 'tx', t: 1, lat: 36.07, lon: -84.87 }, { track_id: 'tx', t: 2, lat: 36.0701, lon: -84.87 }],
    } }));
    expect(counts).toMatchObject({ waypoints: 1, tracks: 0, skipped: { tracks: 1, points: 0 } });
    expect(await count('tracks')).toBe(0);
    expect(await count('track_points')).toBe(0);
    expect(await count('waypoints')).toBe(1);
    expect(describeRestored(counts)).toBe("Restored 1 spot. Left out because the backup's copy was damaged: 1 track. Everything else in the backup was restored.");
  });

  test('points whose track is not in the backup at all, and points that are themselves damaged, are left out and counted', async () => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables: {
      tracks: [{ id: 't1', name: 'Good walk', color: '#00f', started: 10 }],
      track_points: [
        { track_id: 't1', t: 1, lat: 36.07, lon: -84.87 }, { track_id: 't1', t: 2, lat: 36.0701, lon: -84.87 },
        { track_id: 't1', t: 3, lat: 'abc', lon: -84.87 }, { track_id: 't1', t: 'soon', lat: 36.07, lon: -84.87 }, { track_id: 't1', t: 4, lat: 36.07, lon: 500 },
        { track_id: 'gone', t: 1, lat: 36.07, lon: -84.87 }, null, 'x', { t: 1, lat: 36.07, lon: -84.87 },
      ],
    } }));
    expect(counts).toMatchObject({ tracks: 1, skipped: { points: 7 } });
    expect(await count('track_points')).toBe(2);
    expect(describeRestored(counts)).toContain('7 track points');
  });

  test('H2: wrong-type and off-the-planet spots, a damaged outline and a bad date are left out, counted, and never reach a screen', async () => {
    const bytes = zipOf({ ...BASE, created: 'last week', tables: {
      waypoints: [SPOT, null, 5, 'x',
        { ...SPOT, id: 'b1', name: 'Text place', lat: 'abc', lon: 'def' },
        { ...SPOT, id: 'b2', name: 'Off the planet', lat: 200, lon: 999 },
        { ...SPOT, id: 'b3', name: 'Bad date', icon: 'nonsense', color: 5, created: 'yesterday' },
        { ...SPOT, id: 'b4', name: undefined },
        { ...SPOT, id: 'b5', name: '', icon: '', color: '' },
        { ...SPOT, id: 'g2', name: 'Odd type and color', icon: 'nonsense', color: 5 }],
      shapes: [
        { id: 's1', name: 'Hunt area', type: 'polygon', color: '#ffb300', coords: '[[-84.87,36.07],[-84.868,36.07],[-84.868,36.072]]', created: 5 },
        { id: 's2', name: 'Damaged outline', type: 'polygon', color: '#ffb300', coords: 'not json', created: 5 },
        { id: 's3', name: 'Empty outline', type: 'polygon', color: '#ffb300', coords: '', created: 5 }],
      landowner_contacts: [
        { feature_key: 'demo:1', owner: null, status: 'granted', updated: 5 },
        { feature_key: 'demo:2', status: 'made-up status', updated: 6 },
        { feature_key: 'demo:3', status: 'granted', updated: 'never' }],
      permission_docs: [{ id: 'd1', feature_key: 'demo:1', uri: 'permission/d1.pdf', mime: 'application/pdf', created: 5 }, { id: 'd2', feature_key: 'demo:1', mime: 'application/pdf', created: 5 }],
    } });

    // before anything is changed, the question already says what will be left out
    const read = readBackup(bytes);
    expect(read.backup.created).toBe(0);
    expect(read.counts).toMatchObject({ waypoints: 2, shapes: 1, contacts: 2, documents: 1 });
    expect(skippedWarning(read.counts)).toBe('Damaged in this backup and will be left out: 8 spots, 2 areas or lines, 1 landowner contact, 1 permission document.');
    expect(await count('waypoints')).toBe(0);

    const counts = await restoreBackup(bytes);
    expect(counts).toMatchObject({ waypoints: 2, shapes: 1, contacts: 2, documents: 1, skipped: { spots: 8, areas: 2, contacts: 1, documents: 1 } });
    const said = describeRestored(counts);
    expect(said).toBe("Restored 2 spots, 1 drawn shape, 2 landowner contacts, 1 permission document. Left out because the backup's copy was damaged: 8 spots, 2 areas or lines, 1 landowner contact, 1 permission document. Everything else in the backup was restored.");
    expect(said).not.toMatch(BAD_WORDS);

    const spots = await listWaypoints();
    expect(spots.map((w) => w.id).sort()).toEqual(['g2', 'w1']);
    // the type and color that made no sense became a Pin in the Pin's color
    expect(spots.find((w) => w.id === 'g2')).toMatchObject({ icon: 'pin', color: '#e53935' });
    for (const w of spots) expect(spotListLine(w, '0.6 mi NE')).not.toMatch(BAD_WORDS);
    expect((await listShapes()).map((s) => s.id)).toEqual(['s1']);
    const db = await getDb();
    expect(await db.all('SELECT feature_key, status FROM landowner_contacts ORDER BY feature_key')).toEqual([
      { feature_key: 'demo:1', status: 'granted' }, { feature_key: 'demo:2', status: 'none' },
    ]);
  });

  test('every item damaged: nothing is restored, and the words say so instead of "Restored nothing saved yet"', async () => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables: { waypoints: [{ ...SPOT, lat: 'abc' }], shapes: [{ id: 's', name: 'x', type: 'polygon', color: '#ff0', coords: 'nope', created: 1 }] } }));
    expect(describeRestored(counts)).toBe("Nothing was restored. Left out because the backup's copy was damaged: 1 spot, 1 area or line.");
    expect(await count('waypoints')).toBe(0);
  });

  test.each([
    ['no tables of items at all', {}],
    ['empty tables', { waypoints: [], tracks: [], track_points: [], shapes: [] }],
    ['tables that are not lists', { waypoints: 'x', tracks: 5, track_points: { a: 1 }, shapes: null }],
  ])('an empty backup (%s) restores with plain words and no error', async (_what, tables) => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables }));
    expect(describeRestored(counts)).toBe('This backup had nothing in it to restore.');
    expect(describeSkipped(counts.skipped)).toBe('');
    expect(skippedWarning(counts)).toBe('');
  });

  test('a good backup says nothing about damage', async () => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables: { waypoints: [SPOT] } }));
    expect(counts.skipped).toBeUndefined();
    expect(describeRestored(counts)).toBe('Restored 1 spot.');
  });

  test('keeping mine with a damaged backup: my copy stays, the damaged items are still left out', async () => {
    const db = await getDb();
    await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES ('w1', 'My name for it', 'stand', '#8d5524', 33.3, -108.45, 1000)`);
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t1', 'Mine', '#00f', 10)`);
    await db.run(`INSERT INTO track_points (track_id, t, lat, lon) VALUES ('t1', 1, 33.3, -108.45)`);
    const counts = await restoreBackup(zipOf({ ...BASE, tables: {
      waypoints: [SPOT, { ...SPOT, id: 'w2', lat: 'abc' }],
      tracks: [{ id: 't1', name: 'Backup copy', color: '#00f', started: 10 }, { id: 't2', started: 10 }],
      track_points: [{ track_id: 't1', t: 5, lat: 33.31, lon: -108.45 }, { track_id: 't2', t: 5, lat: 33.31, lon: -108.45 }],
    } }), '', { keepMine: true });
    expect(counts.skipped).toMatchObject({ spots: 1, tracks: 1, points: 0 });
    expect(await db.first(`SELECT name FROM waypoints WHERE id = 'w1'`)).toEqual({ name: 'My name for it' });
    expect(await db.all('SELECT track_id, t FROM track_points')).toEqual([{ track_id: 't1', t: 1 }]);
  });

  test('the same id twice in one backup does not stop the restore', async () => {
    const counts = await restoreBackup(zipOf({ ...BASE, tables: {
      waypoints: [SPOT, { ...SPOT, name: 'Second copy' }],
      tracks: [{ id: 't1', name: 'Walk', color: '#00f', started: 10 }, { id: 't1', name: 'Walk again', color: '#00f', started: 10 }],
      track_points: [{ track_id: 't1', t: 1, lat: 33.3, lon: -108.45 }],
    } }));
    expect(counts.tracks).toBe(2);
    expect(await count('waypoints')).toBe(1);
    expect(await count('track_points')).toBe(1);
  });
});

describe('all or nothing', () => {
  const backup = () => zipOf({ ...BASE, tables: {
    waypoints: [SPOT, { ...SPOT, id: 'w2' }],
    tracks: [{ id: 't1', name: 'Walk', color: '#00f', started: 10 }],
    track_points: [{ track_id: 't1', t: 1, lat: 33.3, lon: -108.45 }, { track_id: 't1', t: 2, lat: 33.31, lon: -108.45 }],
    shapes: [{ id: 's1', name: 'Hunt area', type: 'polygon', color: '#ff0', coords: '[[-108.45,33.3],[-108.46,33.3],[-108.46,33.31]]', created: 1 }],
  }, settings: { units: settings.units === 'metric' ? 'imperial' : 'metric' } });

  test('the database refusing one row near the end leaves the phone exactly as it was, with plain words and a next step', async () => {
    const db = await getDb();
    await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES ('mine', 'Already here', 'pin', '#e53935', 36.07, -84.87, 5)`);
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t1', 'My walk', '#00f', 10)`);
    await db.run(`INSERT INTO track_points (track_id, t, lat, lon) VALUES ('t1', 99, 36.07, -84.87)`);
    // stands in for anything the checks didn't foresee: the last table refuses its row
    await db.exec(`CREATE TRIGGER refuse BEFORE INSERT ON shapes BEGIN SELECT RAISE(ABORT, 'FOREIGN KEY constraint failed'); END;`);
    const units = settings.units;

    const err = await restoreBackup(backup()).then(() => null, (e: Error) => e);
    expect(err?.message).toBe(RESTORE_STOPPED);
    expect(err?.message).not.toMatch(/constraint|ExecuteSet|FOREIGN KEY|SQL/i);
    expect(err?.message).toMatch(/Nothing on this phone was changed/);
    expect(await db.all('SELECT id, name FROM waypoints')).toEqual([{ id: 'mine', name: 'Already here' }]);
    expect(await db.all('SELECT id, name FROM tracks')).toEqual([{ id: 't1', name: 'My walk' }]);
    expect(await db.all('SELECT track_id, t FROM track_points')).toEqual([{ track_id: 't1', t: 99 }]); // not deleted for the replace either
    expect(await count('shapes')).toBe(0);
    expect(settings.units).toBe(units); // settings wait for the rows

    // the same backup once the cause is gone: all of it
    await db.exec('DROP TRIGGER refuse');
    const counts = await restoreBackup(backup());
    expect(counts).toMatchObject({ waypoints: 2, tracks: 1, shapes: 1 });
    expect(await count('track_points')).toBe(2);
  });

  test('every row is written in one go (one transaction), not table by table', async () => {
    const db = await getDb();
    const batch = vi.spyOn(db, 'batch');
    const run = vi.spyOn(db, 'run');
    await restoreBackup(backup());
    const rowWrites = batch.mock.calls.filter(([stmts]) => stmts.some(([sql]) => /INTO (waypoints|tracks|track_points|shapes)\b/.test(sql)));
    expect(rowWrites).toHaveLength(1);
    expect(run.mock.calls.filter(([sql]) => /(INTO|FROM) (waypoints|tracks|track_points|shapes)\b/.test(sql))).toHaveLength(0);
    batch.mockRestore();
    run.mockRestore();
  });
});

describe('rows that are already damaged on the phone do not break a screen', () => {
  /** Rows as an older build could have left them: the database takes text in a number column as it is. */
  async function damage() {
    const db = await getDb();
    const spot = `INSERT INTO waypoints (id, name, icon, color, lat, lon, notes, photos, antler_points, taken_at, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
    await db.run(spot, 'ok', 'Good stand', 'stand', '#8d5524', 36.08, -84.864, null, '[]', null, null, 1700000000000);
    await db.run(spot, 'b1', 'Text place', 'stand', '#f00', 'abc', 'def', null, null, null, null, 1700000000000);
    await db.run(spot, 'b2', 'Off the planet', 'stand', '#f00', 200, 999, null, null, null, null, 1700000000000);
    await db.run(spot, 'b3', 'Bad date', 'nonsense', 'banana', 36.081, -84.86, 'a note', 'not json', 'many', 'noon', 'yesterday');
    await db.run(spot, 'b5', '', '', '', 36.082, -84.861, null, null, null, null, 1700000000000);
    const shape = `INSERT INTO shapes (id, name, type, color, coords, created) VALUES (?, ?, ?, ?, ?, ?)`;
    await db.run(shape, 's1', 'Hunt area', 'polygon', '#ffb300', '[[-84.87,36.07],[-84.868,36.07],[-84.868,36.072]]', 1700000000000);
    await db.run(shape, 's2', 'Damaged outline', 'polygon', '#ffb300', 'not json', 1700000000000);
    await db.run(shape, 's3', 'Empty outline', 'polygon', '#ffb300', '', 1700000000000);
    await db.run(shape, 's4', 'Odd kind', 'circle', '#ffb300', '[[-84.87,36.07],[-84.868,36.07]]', 1700000000000);
    await db.run(shape, 's5', '', 'line', 'banana', '[[-84.87,36.07],[-84.868,36.07]]', 'yesterday');
    const track = `INSERT INTO tracks (id, name, color, started, ended, distance, visible) VALUES (?, ?, ?, ?, ?, ?, ?)`;
    await db.run(track, 't1', 'Good walk', '#00f', 1700000000000, 1700000060000, 100, 1);
    await db.run(track, 't2', 'Junk numbers', 'banana', 1700000000000, 'later', 'far', 1);
    await db.run(track, 't3', 'No start', '#00f', 'dawn', null, 0, 1);
    const point = `INSERT INTO track_points (track_id, t, lat, lon, alt) VALUES (?, ?, ?, ?, ?)`;
    await db.run(point, 't1', 1, 36.07, -84.87, 300);
    await db.run(point, 't1', 2, 'abc', -84.87, 300);
    await db.run(point, 't1', 3, 36.0701, -84.87, 'high');
    await db.run(point, 't1', 4, 200, 999, null);
    await db.run(point, 't2', 1, 36.07, -84.87, null);
    await db.run(point, 't2', 2, 36.0702, -84.87, null);
  }

  test('Spots: a spot with no usable place is left off; the others show with no "NaN", "undefined" or "Invalid Date"', async () => {
    await damage();
    const spots = await listWaypoints();
    expect(spots.map((w) => w.id).sort()).toEqual(['b3', 'b5', 'ok']);
    for (const w of spots) {
      expect(Number.isFinite(w.lat) && Number.isFinite(w.lon) && Number.isFinite(w.created), w.id).toBe(true);
      expect(w.lat.toFixed(5)).not.toMatch(BAD_WORDS);
      expect(`${w.name} ${spotListLine(w, '0.6 mi NE')}`).not.toMatch(BAD_WORDS);
      expect(w.name.trim()).not.toBe('');
    }
    expect(spots.find((w) => w.id === 'b3')).toMatchObject({ icon: 'pin', color: '#e53935', created: 0, antlerPoints: null, takenAt: null, photos: [] });
    expect(spotListLine(spots.find((w) => w.id === 'b3')!, '0.6 mi NE')).toBe('Pin · 0.6 mi NE'); // no date rather than a wrong one
    expect(spots.find((w) => w.id === 'b5')!.name).toBe(NO_NAME);
    expect(await getWaypoint('b1')).toBeNull();
    expect(await getWaypoint('b2')).toBeNull();
    expect(await getWaypoint('nope')).toBeNull();
  });

  test('Areas and the map: one outline that cannot be read does not take every other area with it', async () => {
    await damage();
    const shapes = await listShapes();
    expect(shapes.map((s) => s.id).sort()).toEqual(['s1', 's5']);
    expect(shapes.find((s) => s.id === 's5')).toMatchObject({ name: NO_NAME, color: '#ffb300', created: 0 });
    expect(shortDate(shapes.find((s) => s.id === 's5')!.created)).toBe('');
  });

  test('Tracks and the map: no "NaN mi", a track with no start is left off, damaged points are left off the line', async () => {
    await damage();
    const tracks = await listTracks();
    expect(tracks.map((t) => t.id).sort()).toEqual(['t1', 't2']);
    expect(tracks.find((t) => t.id === 't2')).toMatchObject({ color: '#ff3b30', distance: 0, ended: 1700000000000 });
    const pts = await trackCoords('t1');
    expect(pts.map((p) => p.t)).toEqual([1, 3]);
    expect(pts[1].alt).toBeNull();
    const fc = await visibleTracksGeoJSON();
    expect(fc.features.map((f) => f.id).sort()).toEqual(['t1', 't2']);
    for (const f of fc.features) for (const c of (f.geometry as GeoJSON.LineString).coordinates) expect(c.every((n) => typeof n === 'number' && Number.isFinite(n))).toBe(true);
    expect(JSON.stringify(fc)).not.toMatch(/banana|abc/);
  });

  test.each([[0, ''], [-1, ''], ['yesterday', ''], [null, ''], [undefined, ''], [NaN, ''], [1e300, '']])('shortDate(%j) is empty, never "Invalid Date"', (v, want) => {
    expect(shortDate(v)).toBe(want);
  });
  test('shortDate of a real date is that date', () => {
    expect(shortDate(1700000000000)).toBe(new Date(1700000000000).toLocaleDateString());
  });
});
