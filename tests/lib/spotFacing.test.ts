/** A spot's facing (degrees from true north) and its forecast-camera link: cleaning, the migration, backup and restore. */
import { strToU8, zipSync } from 'fflate';
import { createBackup, restoreBackup } from '../../src/lib/backup';
import * as db from '../../src/lib/db';
import { angleFrom, COMPASS_NOTE, FACING_HELP, FACING_ROSE, facingLabel, facingWords, normalizeFacing } from '../../src/lib/facing';
import { draftWaypoint, getWaypoint, insertWaypoint, linkFields, updateWaypoint } from '../../src/lib/markups';
import { resetFakeFiles } from '../helpers/fakeFiles';
import { resetNodeDbs } from '../helpers/nodeSql';

describe('facing values', () => {
  test('whole degrees 0-359; 360 is 0, negatives wrap; anything else is "not set"', () => {
    expect(normalizeFacing(45)).toBe(45);
    expect(normalizeFacing(359.6)).toBe(0);
    expect(normalizeFacing(360)).toBe(0);
    expect(normalizeFacing(-90)).toBe(270);
    expect(normalizeFacing('135°')).toBe(135);
    expect(normalizeFacing(' 12 ')).toBe(12);
    for (const bad of [null, undefined, '', 'NE', NaN, Infinity, {}]) expect(normalizeFacing(bad)).toBeNull();
  });

  test('labels and the dial angle', () => {
    expect(facingLabel(45)).toBe('NE · 45°');
    expect(facingLabel(0)).toBe('N · 0°');
    expect(facingLabel(null)).toBe('');
    expect(angleFrom(0, 0, 0, -10)).toBe(0); // straight up is north
    expect(angleFrom(0, 0, 10, 0)).toBe(90);
    expect(angleFrom(0, 0, 0, 10)).toBe(180);
    expect(angleFrom(0, 0, -10, 0)).toBe(270);
  });

  test('compass words: the eight buttons in compass order, and any facing to the nearest of 16 points', () => {
    expect(FACING_ROSE.map((d) => d?.label ?? null)).toEqual(['Northwest', 'North', 'Northeast', 'West', null, 'East', 'Southwest', 'South', 'Southeast']);
    for (const d of FACING_ROSE) if (d) expect(facingWords(d.deg)).toBe(d.label);
    expect(facingWords(300)).toBe('West-northwest');
    expect(facingWords(22)).toBe('North-northeast');
    expect(facingWords(170)).toBe('South');
    expect(facingWords(null)).toBe('');
    expect(COMPASS_NOTE).toMatch(/magnetic north/);
  });

  test('the wording is about true (map) north, not a compass reading', () => {
    expect(FACING_HELP).toMatch(/true north \(map north\)/);
    expect(FACING_HELP).toMatch(/magnetic north/);
  });
});

describe('the link is kept only on Trail Camera spots, with a server', () => {
  test('linkFields', () => {
    expect(linkFields('camera', { facing: 90, serverCamera: 'cam-a', serverId: 'forecast.example.com' })).toEqual({ facing: 90, fov: null, serverCamera: 'cam-a', serverId: 'forecast.example.com' });
    expect(linkFields('stand', { facing: 90, serverCamera: 'cam-a', serverId: 'forecast.example.com' })).toEqual({ facing: 90, fov: null, serverCamera: null, serverId: null });
    expect(linkFields('camera', { serverCamera: 'cam-a' })).toEqual({ facing: null, fov: null, serverCamera: null, serverId: null });
  });

  test('saved and read back; a spot changed from camera to stand loses the link but keeps its facing', async () => {
    const w = { ...draftWaypoint(-108.45, 33.3, 'camera', 'Test cam'), facing: 225, serverCamera: 'cam-a', serverId: 'forecast.example.com' };
    await insertWaypoint(w);
    expect(await getWaypoint(w.id)).toMatchObject({ facing: 225, serverCamera: 'cam-a', serverId: 'forecast.example.com' });
    await updateWaypoint({ ...w, icon: 'stand' });
    expect(await getWaypoint(w.id)).toMatchObject({ icon: 'stand', facing: 225, serverCamera: null, serverId: null });
    await updateWaypoint({ ...w, icon: 'stand', facing: 400 });
    expect((await getWaypoint(w.id))!.facing).toBe(40);
  });
});

describe('migration', () => {
  test('an older database gets the facing and link columns; its spots read as "not set" and take them', async () => {
    const { openNodeDb } = await import('../helpers/nodeSql');
    resetNodeDbs();
    db.resetDbForTests();
    const old = await openNodeDb('cheaphunter');
    await old.exec(`CREATE TABLE waypoints (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, color TEXT NOT NULL,
      lat REAL NOT NULL, lon REAL NOT NULL, notes TEXT, photo TEXT, photos TEXT, created INTEGER NOT NULL)`);
    await old.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, photos, created) VALUES ('old', 'Old cam', 'camera', '#37474f', 33.3, -108.45, '[]', 1)`);
    const conn = await db.getDb();
    const cols = (await conn.all<{ name: string }>('PRAGMA table_info(waypoints)')).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(['facing', 'fov', 'server_camera', 'server_id']));
    const w = (await getWaypoint('old'))!;
    expect(w).toMatchObject({ facing: null, fov: null, serverCamera: null, serverId: null });
    await updateWaypoint({ ...w, facing: 10 });
    expect((await getWaypoint('old'))!.facing).toBe(10);
  });
});

describe('backup and restore', () => {
  const wipe = () => {
    resetNodeDbs();
    db.resetDbForTests();
    resetFakeFiles();
  };

  test('the facing (and the link, in the owner’s own backup) come back', async () => {
    const w = { ...draftWaypoint(-108.45, 33.3, 'camera', 'Test cam'), facing: 300, fov: 70, serverCamera: 'cam-a', serverId: 'forecast.example.com' };
    await insertWaypoint(w);
    const { bytes } = await createBackup();
    wipe();
    await restoreBackup(bytes);
    expect(await getWaypoint(w.id)).toMatchObject({ facing: 300, fov: 70, serverCamera: 'cam-a', serverId: 'forecast.example.com' });
  });

  test('an older backup simply has no facing', async () => {
    const json = { format: 'cheap-hunter-backup', version: 1, created: 0, tables: { waypoints: [{ id: 'x', name: 'Old stand', icon: 'stand', color: '#000', lat: 33.3, lon: -108.45, created: 3 }] } };
    await restoreBackup(zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify(json)) }));
    expect(await getWaypoint('x')).toMatchObject({ name: 'Old stand', facing: null, fov: null, serverCamera: null });
  });

  test('a crafted backup with a bad facing reads as not set', async () => {
    const json = { format: 'cheap-hunter-backup', version: 1, created: 0, tables: { waypoints: [{ id: 'y', name: 'X', icon: 'stand', color: '#000', lat: 1, lon: 2, created: 3, facing: 'east', fov: 999 }] } };
    await restoreBackup(zipSync({ 'cheap-hunter-backup.json': strToU8(JSON.stringify(json)) }));
    expect(await getWaypoint('y')).toMatchObject({ facing: null, fov: null });
  });
});
