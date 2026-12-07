/** Back up → wipe the phone → restore, with real SQL and in-memory files. */
import { strToU8, unzipSync, zipSync } from 'fflate';
import { createBackup, describeCounts, readBackup, restoreBackup } from '../../src/lib/backup';
import { getDb, resetDbForTests } from '../../src/lib/db';
import { settings, setSettings } from '../../src/lib/settings';
import { files, resetFakeFiles } from '../helpers/fakeFiles';
import { resetNodeDbs } from '../helpers/nodeSql';

async function seed() {
  const db = await getDb();
  await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, notes, photo, created) VALUES ('w1', 'Big oak stand', 'stand', '#f00', 35.9, -85.4, 'facing east', 'photos/w1-1.jpg', 1)`);
  await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES ('w2', 'Scrape', 'scrape', '#0f0', 35.91, -85.41, 2)`);
  files.set('photos/w1-1.jpg', new Uint8Array([1, 2, 3, 4]));
  await db.run(`INSERT INTO tracks (id, name, color, started, ended, distance, visible) VALUES ('t1', 'Morning walk', '#00f', 10, 20, 1234, 1)`);
  for (let i = 0; i < 2500; i++) await db.run('INSERT INTO track_points (track_id, t, lat, lon, alt, acc) VALUES (?, ?, ?, ?, ?, ?)', 't1', i, 35.9 + i / 1e5, -85.4, 300, 5);
  await db.run(`INSERT INTO shapes (id, name, type, color, coords, created) VALUES ('s1', 'Hunt area', 'polygon', '#ff0', '[[-85.4,35.9],[-85.41,35.9],[-85.41,35.91]]', 3)`);
  await db.run(
    `INSERT INTO features (key, kind, source_id, owner, acres, county, cls, geom, minx, miny, maxx, maxy, updated)
     VALUES ('tn:123', 'parcel', 'tn', 'SMITH JOHN', 42, 'White', 'private', '{}', -85.5, 35.8, -85.4, 35.9, 0)`,
  );
  await db.run(`INSERT INTO features (key, kind, source_id, owner, cls, geom, minx, miny, maxx, maxy, updated) VALUES ('tn:999', 'parcel', 'tn', 'NOT TRACKED', 'private', '{}', 0, 0, 1, 1, 0)`);
  await db.run(`INSERT INTO landowner_contacts (feature_key, owner, status, phone, notes, updated) VALUES ('tn:123', 'SMITH JOHN', 'granted', '555-0100', 'deer only', 5)`);
  await db.run(`INSERT INTO permission_docs (id, feature_key, uri, mime, name, created) VALUES ('d1', 'tn:123', 'permission/d1.pdf', 'application/pdf', 'slip.pdf', 6)`);
  files.set('permission/d1.pdf', new Uint8Array([37, 80, 68, 70]));
  await db.run(`INSERT INTO custom_sources (id, json) VALUES ('my-county', '{"id":"my-county"}')`);
  // downloaded map data: not part of a backup
  await db.run(`INSERT INTO regions (id, name, minx, miny, maxx, maxy, max_zoom, basemaps, status, created) VALUES ('r1', 'Home', 0, 0, 1, 1, 15, '[]', 'done', 0)`);
  files.set('tiles/topo/14/1/1.t', new Uint8Array(10));
}

/** A different, empty phone. */
function wipe() {
  resetNodeDbs();
  resetDbForTests();
  resetFakeFiles();
}

test('backup → empty phone → restore brings back everything the user made', async () => {
  await seed();
  setSettings({ units: 'metric', appearance: 'dark', coordFormat: 'mgrs', basemap: 'imagery' });
  const { bytes, filename, counts } = await createBackup();
  expect(filename).toMatch(/^cheap-hunter-backup-\d{4}-\d\d-\d\d\.zip$/);
  expect(counts).toEqual({ waypoints: 2, tracks: 1, shapes: 1, contacts: 1, documents: 1, photos: 1, sources: 1 });
  expect(Object.keys(unzipSync(bytes)).sort()).toEqual(['cheap-hunter-backup.json', 'permission/d1.pdf', 'photos/w1-1.jpg']);

  wipe();
  setSettings({ units: 'imperial', appearance: 'system', coordFormat: 'dd', basemap: 'topo' });
  await restoreBackup(bytes);
  const db = await getDb();
  expect((await db.all('SELECT id, name, notes, photo FROM waypoints ORDER BY id'))).toEqual([
    { id: 'w1', name: 'Big oak stand', notes: 'facing east', photo: 'photos/w1-1.jpg' },
    { id: 'w2', name: 'Scrape', notes: null, photo: null },
  ]);
  expect((await db.first('SELECT COUNT(*) n, MIN(t) a, MAX(t) z FROM track_points WHERE track_id = ?', 't1'))).toEqual({ n: 2500, a: 0, z: 2499 });
  expect((await db.first('SELECT name, distance FROM tracks'))).toEqual({ name: 'Morning walk', distance: 1234 });
  expect((await db.first('SELECT status, phone, notes FROM landowner_contacts'))).toEqual({ status: 'granted', phone: '555-0100', notes: 'deer only' });
  expect((await db.first('SELECT uri FROM permission_docs'))).toEqual({ uri: 'permission/d1.pdf' });
  expect((await db.first('SELECT COUNT(*) n FROM shapes'))).toEqual({ n: 1 });
  expect((await db.first('SELECT COUNT(*) n FROM custom_sources'))).toEqual({ n: 1 });
  // the parcel behind the contact comes along (owner/acres show without re-downloading); others don't
  expect((await db.all('SELECT key, acres FROM features'))).toEqual([{ key: 'tn:123', acres: 42 }]);
  expect((await db.first('SELECT COUNT(*) n FROM regions'))).toEqual({ n: 0 });
  expect([...files.keys()].sort()).toEqual(['permission/d1.pdf', 'photos/w1-1.jpg']);
  expect([...(files.get('photos/w1-1.jpg') as Uint8Array)]).toEqual([1, 2, 3, 4]);
  // user settings come along
  expect(settings).toMatchObject({ units: 'metric', appearance: 'dark', coordFormat: 'mgrs', basemap: 'imagery' });
});

test('restoring twice does not duplicate anything, and keeps what was made since', async () => {
  await seed();
  const { bytes } = await createBackup();
  const db = await getDb();
  await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES ('new', 'Made after the backup', 'pin', '#000', 1, 1, 9)`);
  await db.run(`UPDATE waypoints SET name = 'Renamed' WHERE id = 'w2'`);
  await restoreBackup(bytes);
  await restoreBackup(bytes);
  expect((await db.all('SELECT id, name FROM waypoints ORDER BY id'))).toEqual([
    { id: 'new', name: 'Made after the backup' },
    { id: 'w1', name: 'Big oak stand' },
    { id: 'w2', name: 'Scrape' }, // the backup's copy wins for the same item
  ]);
  expect((await db.first('SELECT COUNT(*) n FROM track_points'))).toEqual({ n: 2500 });
  expect((await db.first('SELECT COUNT(*) n FROM permission_docs'))).toEqual({ n: 1 });
});

test('a parcel downloaded on this phone is not overwritten by the backup copy', async () => {
  await seed();
  const { bytes } = await createBackup();
  const db = await getDb();
  await db.run(`UPDATE features SET acres = 50 WHERE key = 'tn:123'`);
  await restoreBackup(bytes);
  expect((await db.first(`SELECT acres FROM features WHERE key = 'tn:123'`))).toEqual({ acres: 50 });
});

test('the disclaimer still has to be accepted on a new phone', async () => {
  setSettings({ acceptedDisclaimerVersion: 1 });
  const { bytes } = await createBackup();
  expect(JSON.parse(new TextDecoder().decode(unzipSync(bytes)['cheap-hunter-backup.json'])).settings).not.toHaveProperty('acceptedDisclaimerVersion');
  wipe();
  setSettings({ acceptedDisclaimerVersion: 0 });
  await restoreBackup(bytes);
  expect(settings.acceptedDisclaimerVersion).toBe(0);
});

const zipWith = (manifest: unknown, extra: Record<string, Uint8Array> = {}) =>
  zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify(manifest)), ...extra });

test('rejects files that are not backups', () => {
  expect(() => readBackup(strToU8('hello'))).toThrow(/isn't a Cheap Hunter backup/);
  expect(() => readBackup(zipSync({ 'a.txt': strToU8('x') }))).toThrow(/isn't a Cheap Hunter backup/);
  expect(() => readBackup(zipWith({ format: 'something-else', tables: {} }))).toThrow(/isn't a Cheap Hunter backup/);
  expect(() => readBackup(zipWith({ format: 'cheap-hunter-backup', version: 99, tables: {} }))).toThrow(/newer version/);
});

test('only app photo/document files are restored (no path tricks)', async () => {
  const bytes = zipWith(
    { format: 'cheap-hunter-backup', version: 1, created: 0, tables: {} },
    { '../evil.js': strToU8('x'), 'tiles/a.t': strToU8('x'), 'photos/../x': strToU8('x'), 'photos/ok.jpg': strToU8('x') },
  );
  await restoreBackup(bytes);
  expect([...files.keys()]).toEqual(['photos/ok.jpg']);
});

test('unknown columns from another app version are ignored', async () => {
  const bytes = zipWith({
    format: 'cheap-hunter-backup', version: 1, created: 0,
    tables: { waypoints: [{ id: 'x', name: 'From the future', icon: 'pin', color: '#000', lat: 1, lon: 2, created: 3, future_field: 'hi' }] },
  });
  await restoreBackup(bytes);
  expect((await (await getDb()).first('SELECT name FROM waypoints'))).toEqual({ name: 'From the future' });
});

test('describeCounts', () => {
  expect(describeCounts({ waypoints: 1, tracks: 2, shapes: 0, contacts: 0, documents: 0, photos: 0, sources: 0 })).toBe('1 waypoint, 2 tracks');
  expect(describeCounts({ waypoints: 0, tracks: 0, shapes: 0, contacts: 0, documents: 0, photos: 0, sources: 0 })).toBe('nothing saved yet');
});
