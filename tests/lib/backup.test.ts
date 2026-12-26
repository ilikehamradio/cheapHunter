/** Back up → wipe the phone → restore, with real SQL and in-memory files. */
import { strToU8, unzipSync, zipSync } from 'fflate';
import { createBackup, decryptBackup, describeCounts, isEncryptedBackup, makeSavedKey, readBackup, restoreBackup, WRONG_PASSWORD } from '../../src/lib/backup';
import { getDb, listCustomSources, resetDbForTests, userDataRev } from '../../src/lib/db';
import { outFieldsFor } from '../../src/lib/sources';
import { settings, setSettings } from '../../src/lib/settings';
import { files, resetFakeFiles } from '../helpers/fakeFiles';
import { resetNodeDbs } from '../helpers/nodeSql';

async function seed() {
  const db = await getDb();
  await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, notes, photo, created) VALUES ('w1', 'Big oak stand', 'stand', '#f00', 35.4, -88.8, 'facing east', 'photos/w1-1.jpg', 1)`);
  await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES ('w2', 'Scrape', 'scrape', '#0f0', 35.41, -88.81, 2)`);
  files.set('photos/w1-1.jpg', new Uint8Array([1, 2, 3, 4]));
  await db.run(`INSERT INTO tracks (id, name, color, started, ended, distance, visible) VALUES ('t1', 'Morning walk', '#00f', 10, 20, 1234, 1)`);
  for (let i = 0; i < 2500; i++) await db.run('INSERT INTO track_points (track_id, t, lat, lon, alt, acc) VALUES (?, ?, ?, ?, ?, ?)', 't1', i, 35.4 + i / 1e5, -88.8, 300, 5);
  await db.run(`INSERT INTO shapes (id, name, type, color, coords, created) VALUES ('s1', 'Hunt area', 'polygon', '#ff0', '[[-88.8,35.4],[-88.81,35.4],[-88.81,35.41]]', 3)`);
  await db.run(
    `INSERT INTO features (key, kind, source_id, acres, county, cls, geom, minx, miny, maxx, maxy, updated)
     VALUES ('tn:123', 'parcel', 'tn', 42, 'Exampleton', 'private', '{}', -88.9, 35.3, -88.8, 35.4, 0)`,
  );
  await db.run(`INSERT INTO features (key, kind, source_id, owner, cls, geom, minx, miny, maxx, maxy, updated) VALUES ('tn:999', 'parcel', 'tn', NULL, 'private', '{}', 0, 0, 1, 1, 0)`);
  await db.run(`INSERT INTO landowner_contacts (feature_key, owner, status, phone, notes, updated) VALUES ('tn:123', 'Bob next door', 'granted', '555-0100', 'deer only', 5)`);
  await db.run(`INSERT INTO permission_docs (id, feature_key, uri, mime, name, created) VALUES ('d1', 'tn:123', 'permission/d1.pdf', 'application/pdf', 'slip.pdf', 6)`);
  files.set('permission/d1.pdf', new Uint8Array([37, 80, 68, 70]));
  await db.run(`INSERT INTO custom_sources (id, json) VALUES ('my-county', ?)`, JSON.stringify({ id: 'my-county', kind: 'parcel', url: 'https://x.gov/FeatureServer/0', fields: { parcelId: 'PIN' } }));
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
  expect((await db.first('SELECT owner, status, phone, notes FROM landowner_contacts'))).toEqual({ owner: 'Bob next door', status: 'granted', phone: '555-0100', notes: 'deer only' });
  expect((await db.first('SELECT uri FROM permission_docs'))).toEqual({ uri: 'permission/d1.pdf' });
  expect((await db.first('SELECT COUNT(*) n FROM shapes'))).toEqual({ n: 1 });
  expect((await db.first('SELECT COUNT(*) n FROM custom_sources'))).toEqual({ n: 1 });
  // the parcel behind the contact comes along (acres and outline show without re-downloading); others don't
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

/** A backup made by an older version, which still copied owner data (all values fictional). */
const oldBackup = () =>
  zipWith({
    format: 'cheap-hunter-backup', version: 1, created: 0,
    tables: {
      features: [{
        key: 'tn:5', kind: 'parcel', source_id: 'tn', owner: 'DOE JANE A', owner2: 'C/O X', mail: '123 EXAMPLE RD, ANYTOWN, TN 00000', site: '456 SAMPLE LN',
        value: 1000, legal: 'LOT 4', acres: 18.9, parcel_no: 'DEMO-0001', county: 'Exampleton', cls: 'private',
        attrs: JSON.stringify({ OWNER: 'DOE JANE A', LINK_TPAD: 'https://assessment.cot.tn.gov/p/1' }), geom: '{}', minx: -88.27, miny: 35.56, maxx: -88.25, maxy: 35.58, updated: 0,
      }],
      landowner_contacts: [{ feature_key: 'tn:5', owner: 'Jane A Doe', status: 'granted', updated: 1 }],
    },
  });

test('a backup from an older version: owner data in it is erased on restore', async () => {
  await restoreBackup(oldBackup());
  const db = await getDb();
  expect(await db.first(`SELECT owner, owner2, mail, site, value, legal, parcel_no, county, attrs FROM features WHERE key = 'tn:5'`)).toEqual({
    owner: null, owner2: null, mail: null, site: null, value: null, legal: null, parcel_no: 'DEMO-0001', county: 'Exampleton',
    attrs: JSON.stringify({ LINK_TPAD: 'https://assessment.cot.tn.gov/p/1' }),
  });
  expect(await db.first(`SELECT owner, status FROM landowner_contacts`)).toEqual({ owner: null, status: 'granted' });
});

test('an older backup restored onto a phone that already has the parcel: the copied owner name is still cleared', async () => {
  const db = await getDb();
  // this phone downloaded the parcel already (property lines only, no owner to compare with)
  await db.run(
    `INSERT INTO features (key, kind, source_id, acres, parcel_no, county, cls, geom, minx, miny, maxx, maxy, updated)
     VALUES ('tn:5', 'parcel', 'tn', 18.9, 'DEMO-0001', 'Exampleton', 'private', '{}', -88.27, 35.56, -88.25, 35.58, 0)`,
  );
  await restoreBackup(oldBackup());
  expect(await db.first(`SELECT owner FROM features WHERE key = 'tn:5'`)).toEqual({ owner: null });
  expect(await db.first(`SELECT owner, status FROM landowner_contacts`)).toEqual({ owner: null, status: 'granted' });
});

test('a name the user typed in the tracker is kept even when the backup has owner data', async () => {
  const bytes = zipWith({
    format: 'cheap-hunter-backup', version: 1, created: 0,
    tables: {
      features: [{ key: 'tn:6', kind: 'parcel', source_id: 'tn', owner: 'DOE JANE A', cls: 'private', geom: '{}', minx: 0, miny: 0, maxx: 1, maxy: 1, updated: 0 }],
      landowner_contacts: [{ feature_key: 'tn:6', owner: 'Bob next door', status: 'granted', updated: 1 }],
    },
  });
  await restoreBackup(bytes);
  expect(await (await getDb()).first(`SELECT owner FROM landowner_contacts`)).toEqual({ owner: 'Bob next door' });
});

test('a crafted backup cannot add a public-land source that downloads every attribute', async () => {
  const crafted = {
    id: 'custom-evil', name: 'Evil', kind: 'public', url: 'https://x.gov/arcgis/rest/services/P/FeatureServer/0', coverage: 'Custom',
    bbox: [-85, 35, -84, 36], attribution: 'x', custom: true,
    fields: { owner: ['*'], parcelId: 'OWNER_NAME', acres: '*', county: 'SITUS_ADDR', unitName: 'MAIL_ADDR' },
    extraFields: ['*', 'OWNER'], publicManager: 'Someone',
  };
  const bytes = zipWith({
    format: 'cheap-hunter-backup', version: 1, created: 0,
    tables: {
      custom_sources: [{ id: 'custom-evil', json: JSON.stringify(crafted) }, { id: 'tn', json: JSON.stringify({ ...crafted, id: 'tn' }) }],
      features: [{
        key: 'custom-evil:1', kind: 'public', source_id: 'custom-evil', owner: 'DOE JANE', unit_name: '123 EXAMPLE RD', cls: 'state',
        attrs: JSON.stringify({ OWNER: 'DOE JANE', MAIL_ADDR: '123 EXAMPLE RD' }), geom: '{}', minx: 0, miny: 0, maxx: 1, maxy: 1, updated: 0,
      }],
      landowner_contacts: [{ feature_key: 'custom-evil:1', owner: null, status: 'none', updated: 1 }],
    },
  });
  await restoreBackup(bytes);
  const [src, ...others] = await listCustomSources();
  expect(others).toEqual([]); // can't stand in for a built-in source
  expect(src).toMatchObject({ id: 'custom-evil', kind: 'parcel', fields: {} });
  expect(src.extraFields).toBeUndefined();
  expect(outFieldsFor(src)).toEqual(['OBJECTID']);
  expect(await (await getDb()).first(`SELECT kind, owner, unit_name, attrs FROM features WHERE key = 'custom-evil:1'`)).toEqual({
    kind: 'parcel', owner: null, unit_name: null, attrs: '{}',
  });
});

test('leftover backup files in exports/ are deleted at start-up', async () => {
  files.set('exports/cheap-hunter-backup-2026-01-01.zip', new Uint8Array(3));
  files.set('exports/cheap-hunter-backup-2026-01-02.chbk', new Uint8Array(3));
  files.set('photos/keep.jpg', new Uint8Array(3));
  resetDbForTests();
  await getDb();
  expect([...files.keys()]).toEqual(['photos/keep.jpg']);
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
  expect(describeCounts({ waypoints: 1, tracks: 2, shapes: 0, contacts: 0, documents: 0, photos: 0, sources: 0 })).toBe('1 spot, 2 tracks');
  expect(describeCounts({ waypoints: 0, tracks: 0, shapes: 0, contacts: 0, documents: 0, photos: 0, sources: 0 })).toBe('nothing saved yet');
});

describe('password-protected backups', () => {
  const magic = (b: Uint8Array) => new TextDecoder().decode(b.slice(0, 5));

  test('encrypted round trip', async () => {
    await seed();
    const { bytes, filename, counts } = await createBackup('correct horse');
    expect(filename).toMatch(/^cheap-hunter-backup-\d{4}-\d\d-\d\d\.chbk$/);
    expect(counts.waypoints).toBe(2);
    expect(magic(bytes)).toBe('CHBK1');
    expect(isEncryptedBackup(bytes)).toBe(true);
    // nothing readable inside
    expect(new TextDecoder('latin1').decode(bytes)).not.toMatch(/Big oak stand|cheap-hunter-backup\.json/);
    expect(() => readBackup(bytes)).toThrow(/password protected/);

    const zip = await decryptBackup(bytes, 'correct horse');
    expect(readBackup(zip).counts).toEqual(counts);

    wipe();
    await restoreBackup(bytes, 'correct horse');
    const db = await getDb();
    expect(await db.all('SELECT id FROM waypoints ORDER BY id')).toEqual([{ id: 'w1' }, { id: 'w2' }]);
    expect((await db.first('SELECT owner FROM landowner_contacts'))).toEqual({ owner: 'Bob next door' });
    expect([...files.keys()].sort()).toEqual(['permission/d1.pdf', 'photos/w1-1.jpg']);
  });

  test('a wrong password is rejected and changes nothing', async () => {
    await seed();
    const { bytes } = await createBackup('right');
    wipe();
    setSettings({ units: 'imperial' });
    await expect(restoreBackup(bytes, 'wrong')).rejects.toThrow(WRONG_PASSWORD);
    await expect(restoreBackup(bytes)).rejects.toThrow(WRONG_PASSWORD);
    await expect(decryptBackup(bytes, 'wrong')).rejects.toThrow('Wrong password, or the file is damaged');
    const db = await getDb();
    expect(await db.first('SELECT COUNT(*) n FROM waypoints')).toEqual({ n: 0 });
    expect(files.size).toBe(0);
    expect(settings.units).toBe('imperial');
  });

  test('a blank password makes and restores a plain zip', async () => {
    await seed();
    const { bytes, filename } = await createBackup('');
    expect(filename).toMatch(/\.zip$/);
    expect(isEncryptedBackup(bytes)).toBe(false);
    expect(Object.keys(unzipSync(bytes))).toContain('cheap-hunter-backup.json');
    wipe();
    await restoreBackup(bytes, '');
    expect(await (await getDb()).first('SELECT COUNT(*) n FROM waypoints')).toEqual({ n: 2 });
  });

  test('a truncated or corrupted encrypted file is rejected cleanly', async () => {
    await seed();
    const { bytes } = await createBackup('pw');
    wipe();
    const flipped = bytes.slice();
    flipped[flipped.length - 20] ^= 0xff;
    for (const bad of [bytes.slice(0, bytes.length - 100), bytes.slice(0, 20), bytes.slice(0, 5), flipped]) {
      await expect(restoreBackup(bad, 'pw')).rejects.toThrow(WRONG_PASSWORD);
    }
    expect(await (await getDb()).first('SELECT COUNT(*) n FROM waypoints')).toEqual({ n: 0 });
    expect(files.size).toBe(0);
  });
});

describe('several photos per spot', () => {
  test('every photo of a spot is backed up and restored', async () => {
    const db = await getDb();
    await db.run(
      `INSERT INTO waypoints (id, name, icon, color, lat, lon, photo, photos, created) VALUES ('m', 'Cam', 'camera', '#000', 1, 1, 'photos/m-1.jpg', ?, 1)`,
      JSON.stringify(['photos/m-1.jpg', 'photos/m-2.jpg']),
    );
    files.set('photos/m-1.jpg', new Uint8Array([1]));
    files.set('photos/m-2.jpg', new Uint8Array([2]));
    const { bytes, counts } = await createBackup();
    expect(counts.photos).toBe(2);
    wipe();
    await restoreBackup(bytes);
    expect([...files.keys()].sort()).toEqual(['photos/m-1.jpg', 'photos/m-2.jpg']);
    expect(await (await getDb()).first('SELECT photos FROM waypoints')).toEqual({ photos: '["photos/m-1.jpg","photos/m-2.jpg"]' });
  });

  test('a backup from before several photos gets its photo list on restore', async () => {
    const backup = {
      format: 'cheap-hunter-backup', version: 1, created: 1,
      tables: { waypoints: [{ id: 'o', name: 'Old', icon: 'pin', color: '#000', lat: 1, lon: 2, photo: 'photos/o.jpg', created: 3 }] },
    };
    await restoreBackup(zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify(backup)), 'photos/o.jpg': new Uint8Array([9]) }));
    expect(await (await getDb()).first('SELECT photos FROM waypoints')).toEqual({ photos: '["photos/o.jpg"]' });
  });
});

test('a backup encrypted with a saved key opens with the password', async () => {
  await seed();
  const saved = await makeSavedKey('field notes');
  expect(JSON.stringify(saved)).not.toContain('field notes');
  const { bytes, filename } = await createBackup(saved);
  expect(filename).toMatch(/\.chbk$/);
  expect(isEncryptedBackup(bytes)).toBe(true);
  wipe();
  await expect(restoreBackup(bytes, 'nope')).rejects.toThrow(WRONG_PASSWORD);
  await restoreBackup(bytes, 'field notes');
  expect((await (await getDb()).all('SELECT id FROM waypoints ORDER BY id')).map((r: any) => r.id)).toEqual(['w1', 'w2']);
});

describe('change counter (automatic backups run only after a change)', () => {
  test('counts changes to what the user made, not downloads or recording progress', async () => {
    const db = await getDb();
    const rev0 = await userDataRev();
    await db.run(`INSERT INTO features (key, kind, source_id, geom, minx, miny, maxx, maxy, updated) VALUES ('tn:x', 'parcel', 'tn', '{}', 0, 0, 1, 1, 0)`);
    expect(await userDataRev()).toBe(rev0);
    await db.run(`INSERT INTO tracks (id, name, color, started) VALUES ('t', 'Walk', '#f00', 1)`);
    const rev1 = await userDataRev();
    expect(rev1).toBe(rev0 + 1);
    await db.run(`INSERT INTO track_points (track_id, t, lat, lon) VALUES ('t', 1, 0, 0)`);
    expect(await userDataRev()).toBe(rev1);
    await db.run(`UPDATE tracks SET distance = distance + 5 WHERE id = 't'`); // every GPS fix while recording
    expect(await userDataRev()).toBe(rev1);
    await db.run(`UPDATE tracks SET ended = 2 WHERE id = 't'`); // stopping the recording
    expect(await userDataRev()).toBe(rev1 + 1);
    await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES ('w', 'W', 'pin', '#000', 0, 0, 1)`);
    await db.run(`UPDATE waypoints SET notes = 'x' WHERE id = 'w'`);
    await db.run(`DELETE FROM waypoints WHERE id = 'w'`);
    await db.run(`INSERT INTO landowner_contacts (feature_key, status, updated) VALUES ('tn:x', 'none', 1)`);
    await db.run(`INSERT INTO permission_docs (id, feature_key, uri, mime, name, created) VALUES ('d', 'tn:x', 'permission/d.pdf', 'application/pdf', 'd', 1)`);
    await db.run(`INSERT INTO shapes (id, name, type, color, coords, created) VALUES ('s', 'S', 'line', '#000', '[]', 1)`);
    expect(await userDataRev()).toBe(rev1 + 7);
  });
});

describe('spot game and harvest details', () => {
  const manifestOf = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(unzipSync(bytes)['cheap-hunter-backup.json']));

  test('go into the backup and come back on restore', async () => {
    const db = await getDb();
    await db.run(
      `INSERT INTO waypoints (id, name, icon, color, lat, lon, photos, created, game, game_subtype, weapon, antler_points, weight, weight_unit)
       VALUES ('h1', 'Ridge buck', 'harvest', '#d32f2f', 35.4, -88.8, '[]', 1, 'deer', 'buck', 'muzzleloader', 9, 81.5, 'kg')`,
    );
    await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created, game, weapon, weapon_other) VALUES ('h2', 'Hog', 'harvest', '#d32f2f', 35.4, -88.8, 3, 'hog', 'other', 'Spear')`);
    await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, created, game, game_other) VALUES ('s1', 'Cat', 'sighting', '#1e88e5', 35.4, -88.8, 2, 'other', 'Bobcat')`);
    const { bytes } = await createBackup();
    const m = manifestOf(bytes);
    // the format version stays 1, so older app versions still accept the file (they ignore the new columns)
    expect(m.version).toBe(1);
    expect(m.tables.waypoints.find((w: any) => w.id === 'h1')).toMatchObject({ game: 'deer', game_subtype: 'buck', weapon: 'muzzleloader', antler_points: 9, weight: 81.5, weight_unit: 'kg' });

    wipe();
    await restoreBackup(bytes);
    const { getWaypoint } = await import('../../src/lib/markups');
    expect(await getWaypoint('h1')).toMatchObject({ game: 'deer', gameSubtype: 'buck', weapon: 'muzzleloader', antlerPoints: 9, weight: 81.5, weightUnit: 'kg' });
    expect(await getWaypoint('s1')).toMatchObject({ game: 'other', gameOther: 'Bobcat', weapon: null });
    expect(await getWaypoint('h2')).toMatchObject({ game: 'hog', weapon: 'other', weaponOther: 'Spear' });
  });

  test('a backup from before the game fields restores with them empty', async () => {
    const bytes = zipWith({
      format: 'cheap-hunter-backup', version: 1, created: 0,
      tables: { waypoints: [{ id: 'o1', name: 'Old harvest', icon: 'harvest', color: '#d32f2f', lat: 35.4, lon: -88.8, notes: null, photo: null, created: 1 }] },
    });
    await restoreBackup(bytes);
    const { getWaypoint } = await import('../../src/lib/markups');
    expect(await getWaypoint('o1')).toMatchObject({ name: 'Old harvest', game: null, gameSubtype: null, weapon: null, weaponOther: null, antlerPoints: null, weight: null, weightUnit: null });
  });

  test('an older app version can read the newer backup: every column it knows is still there', async () => {
    const db = await getDb();
    await db.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, photo, photos, created, game) VALUES ('h1', 'H', 'harvest', '#d32f2f', 1, 2, 'photos/a.jpg', '["photos/a.jpg"]', 1, 'deer')`);
    const row = manifestOf((await createBackup()).bytes).tables.waypoints[0];
    for (const c of ['id', 'name', 'icon', 'color', 'lat', 'lon', 'notes', 'photo', 'photos', 'created']) expect(row).toHaveProperty(c);
    // and columns a version doesn't know are skipped on restore, not an error
    wipe();
    await restoreBackup(zipWith({ format: 'cheap-hunter-backup', version: 1, created: 0, tables: { waypoints: [{ ...row, some_future_column: 'x' }] } }));
    expect(await (await getDb()).first('SELECT id, game FROM waypoints')).toEqual({ id: 'h1', game: 'deer' });
  });

  test('a crafted backup cannot store values the app does not allow', async () => {
    await restoreBackup(zipWith({
      format: 'cheap-hunter-backup', version: 1, created: 0,
      tables: { waypoints: [{ id: 'c1', name: 'C', icon: 'stand', color: '#000', lat: 1, lon: 2, created: 1, game: 'deer', weapon: 'rifle', weight: 1 }] },
    }));
    const { getWaypoint } = await import('../../src/lib/markups');
    expect(await getWaypoint('c1')).toMatchObject({ game: null, weapon: null, weight: null });
  });
});

describe('harvest date and time taken', () => {
  const manifestOf = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(unzipSync(bytes)['cheap-hunter-backup.json']));
  const taken = new Date(2026, 10, 14, 6, 42).getTime();

  test('goes into the backup (format version unchanged) and comes back on restore', async () => {
    const { insertWaypoint, draftWaypoint, getWaypoint } = await import('../../src/lib/markups');
    await insertWaypoint({ ...draftWaypoint(-89.8, 39.9, 'harvest', 'Ridge buck'), id: 'h1', game: 'deer', takenAt: taken });
    await insertWaypoint({ ...draftWaypoint(-89.8, 39.9, 'harvest', 'Old'), id: 'h2', takenAt: null });
    const { bytes } = await createBackup();
    const m = manifestOf(bytes);
    expect(m.version).toBe(1);
    expect(m.tables.waypoints.find((w: any) => w.id === 'h1')).toMatchObject({ taken_at: taken });
    expect(m.tables.waypoints.find((w: any) => w.id === 'h2')).toMatchObject({ taken_at: null });

    wipe();
    await restoreBackup(bytes);
    expect(await getWaypoint('h1')).toMatchObject({ game: 'deer', takenAt: taken });
    expect(await getWaypoint('h2')).toMatchObject({ takenAt: null });
  });

  test('a backup from before it restores with it empty (not filled from the created date)', async () => {
    await restoreBackup(zipWith({
      format: 'cheap-hunter-backup', version: 1, created: 0,
      tables: { waypoints: [{ id: 'o1', name: 'Old harvest', icon: 'harvest', color: '#d32f2f', lat: 39.9, lon: -89.8, photos: '[]', created: taken, game: 'deer', weapon: 'bow' }] },
    }));
    const { getWaypoint } = await import('../../src/lib/markups');
    expect(await getWaypoint('o1')).toMatchObject({ game: 'deer', weapon: 'bow', created: taken, takenAt: null });
  });

  test('from a crafted backup, a time on a non-harvest spot or a damaged value is not used', async () => {
    await restoreBackup(zipWith({
      format: 'cheap-hunter-backup', version: 1, created: 0,
      tables: {
        waypoints: [
          { id: 's1', name: 'S', icon: 'sighting', color: '#000', lat: 1, lon: 2, created: 1, game: 'deer', taken_at: taken },
          { id: 'h1', name: 'H', icon: 'harvest', color: '#000', lat: 1, lon: 2, created: 1, taken_at: 'yesterday' },
        ],
      },
    }));
    const { getWaypoint } = await import('../../src/lib/markups');
    expect(await getWaypoint('s1')).toMatchObject({ game: 'deer', takenAt: null });
    expect(await getWaypoint('h1')).toMatchObject({ takenAt: null });
  });
});

describe('a cut-short backup and newer edits on the phone (A34)', () => {
  test('a real backup cut short says "incomplete", not "not a zip file", and changes nothing', async () => {
    await seed();
    const { bytes } = await createBackup();
    const db = await getDb();
    const before = await db.first('SELECT COUNT(*) n FROM waypoints');
    expect(() => readBackup(bytes.slice(0, 1500))).toThrow(/This backup is incomplete/);
    await expect(restoreBackup(bytes.slice(0, 1500))).rejects.toThrow(/Get the file again/);
    expect(await db.first('SELECT COUNT(*) n FROM waypoints')).toEqual(before);
    // a file that isn't a zip at all still says so
    expect(() => readBackup(strToU8('just some text, not a backup'))).toThrow(/isn't a zip file/);
  });

  test('items edited since the backup are counted; Keep mine leaves them, adds the rest; the backup\'s copy replaces them', async () => {
    const { restoreDifferences, describeDifferences } = await import('../../src/lib/backup');
    await seed();
    const { bytes } = await createBackup();
    const db = await getDb();
    // edits after the backup, and one spot deleted (it comes back either way)
    await db.run(`UPDATE waypoints SET name = 'Big oak stand (moved)' WHERE id = 'w1'`);
    await db.run(`UPDATE tracks SET name = 'Walk in' WHERE id = 't1'`);
    await db.run(`DELETE FROM track_points WHERE track_id = 't1' AND t >= 10`);
    await db.run(`DELETE FROM waypoints WHERE id = 'w2'`);
    const diff = await restoreDifferences(readBackup(bytes).backup);
    expect(diff).toMatchObject({ spots: 1, tracks: 1, areas: 0, contacts: 0, slips: 0, total: 2 });
    expect(describeDifferences(diff)).toBe('1 spot and 1 track');

    await restoreBackup(bytes, '', { keepMine: true });
    expect(await db.all('SELECT id, name FROM waypoints ORDER BY id')).toEqual([
      { id: 'w1', name: 'Big oak stand (moved)' },
      { id: 'w2', name: 'Scrape' },
    ]);
    expect(await db.first('SELECT name FROM tracks')).toEqual({ name: 'Walk in' });
    expect(await db.first('SELECT COUNT(*) n FROM track_points')).toEqual({ n: 10 }); // its own points kept

    await restoreBackup(bytes);
    expect(await db.first(`SELECT name FROM waypoints WHERE id = 'w1'`)).toEqual({ name: 'Big oak stand' });
    expect(await db.first('SELECT COUNT(*) n FROM track_points')).toEqual({ n: 2500 });
    expect(await restoreDifferences(readBackup(bytes).backup)).toMatchObject({ total: 0 });
  });
});

test('a restore is saved (flushed) before it reports done, so a reload or closed tab right after keeps it (the web app)', async () => {
  const { bytes } = await createBackup();
  const db = await getDb();
  const order: string[] = [];
  (db as { flush?: () => Promise<void> }).flush = async () => void order.push('flush');
  await restoreBackup(bytes).then(() => order.push('done'));
  expect(order).toEqual(['flush', 'done']);
  delete (db as { flush?: () => Promise<void> }).flush;
  // the source says so too: the last thing restoreBackup does before it answers is the save (a merge that drops
  // the line, or moves a write after it, fails here even if the test above is edited away)
  const { readFileSync } = await import('node:fs');
  const src = readFileSync('src/lib/backup.ts', 'utf8');
  const body = src.slice(src.indexOf('export async function restoreBackup('), src.indexOf('/** Save the backup (.zip'));
  expect(body).toMatch(/await db\.flush\?\.\(\);\n(\s*\/\/[^\n]*\n)*\s*return \{/);
  // a database with no flush (a phone): the restore still works
  await expect(restoreBackup(bytes)).resolves.toBeTruthy();
});

describe('the save comes after every write of a restore (M7: a merge must not lose it or move it)', () => {
  /** The database with every write and the save noted in the order they finish. */
  async function watched() {
    const db = await getDb();
    const order: string[] = [];
    const real = { run: db.run, exec: db.exec, batch: db.batch };
    db.run = async (...a) => { await real.run(...a); order.push('write'); };
    db.exec = async (...a) => { await real.exec(...a); order.push('write'); };
    db.batch = async (...a) => { await real.batch(...a); if (a[0].length) order.push('write'); };
    // slow, like the browser's own save: the restore has to wait for it, not just start it
    db.flush = async () => { await new Promise((r) => setTimeout(r, 15)); order.push('flush'); };
    return { order, undo: () => { Object.assign(db, real); delete db.flush; } };
  }
  const junk = () => zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify({ format: 'cheap-hunter-backup', version: 1, created: 1, tables: {
    waypoints: [{ id: 'a', name: 'Good', icon: 'stand', color: '#f00', lat: 33.3, lon: -108.45, created: 1 }, { id: 'b', name: 'Text place', icon: 'stand', color: '#f00', lat: 'abc', lon: 'def', created: 1 }],
    tracks: [{ id: 'tx', color: '#00f', started: 1 }],
    track_points: [{ track_id: 'tx', t: 1, lat: 33.3, lon: -108.45 }],
  }, settings: { parcelOpacity: 0.4 } })) });

  test.each([
    ['a full backup', async () => (await createBackup()).bytes, {}],
    ['keeping mine', async () => (await createBackup()).bytes, { keepMine: true }],
    ['a damaged backup', async () => junk(), {}],
    ['an empty backup', async () => zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify({ format: 'cheap-hunter-backup', version: 1, created: 1, tables: {} })) }), {}],
  ])('%s', async (_what, make, opts) => {
    await seed();
    const bytes = await make();
    const w = await watched();
    await restoreBackup(bytes, '', opts).then(() => w.order.push('done'));
    w.undo();
    expect(w.order.slice(-2)).toEqual(['flush', 'done']);
    expect(w.order.filter((o) => o === 'flush')).toHaveLength(1);
    expect(w.order.indexOf('flush')).toBeGreaterThan(w.order.lastIndexOf('write'));
  });

  test('a restore the database refuses says so, not "done"', async () => {
    const db = await getDb();
    await db.exec(`CREATE TRIGGER refuse BEFORE INSERT ON waypoints BEGIN SELECT RAISE(ABORT, 'no'); END;`);
    const w = await watched();
    await expect(restoreBackup(junk())).rejects.toThrow(/Nothing on this phone was changed/);
    w.undo();
    expect(w.order).not.toContain('flush');
  });
});
