/** Real SQL against an in-memory SQLite (node:sqlite); see tests/helpers/nodeSql.ts. */

import * as db from '../../src/lib/db';
import type { DataSource } from '../../src/lib/sources';

const poly = (x: number, y: number, d: number) => JSON.stringify({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });

async function insert(key: string, o: Partial<db.FeatureRow> & { x: number; y: number; d: number }) {
  const conn = await db.getDb();
  await conn.run(
    `INSERT INTO features (key, kind, source_id, owner, owner2, mail, site, acres, parcel_no, county, unit_name, cls, geom, minx, miny, maxx, maxy, updated)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    key, o.kind ?? 'parcel', o.source_id ?? 'tn', o.owner ?? null, o.owner2 ?? null, o.mail ?? null, o.site ?? null, o.acres ?? null,
    o.parcel_no ?? null, o.county ?? null, o.unit_name ?? null, o.cls ?? 'private', poly(o.x, o.y, o.d), o.x, o.y, o.x + o.d, o.y + o.d,
  );
}

beforeEach(async () => {
  const conn = await db.getDb();
  for (const t of ['features', 'feature_tiles', 'data_tiles', 'kv', 'custom_sources', 'landowner_contacts', 'permission_docs']) {
    await conn.run(`DELETE FROM ${t}`);
  }
});

test('schema creates every table the app uses', async () => {
  const conn = await db.getDb();
  const names = (await conn.all<{ name: string }>(`SELECT name FROM sqlite_master WHERE type = 'table'`)).map((r) => r.name);
  expect(names).toEqual(
    expect.arrayContaining(['features', 'data_tiles', 'feature_tiles', 'regions', 'waypoints', 'tracks', 'track_points', 'shapes', 'landowner_contacts', 'permission_docs', 'custom_sources', 'kv']),
  );
});

test('getDb is a singleton', async () => {
  expect(await db.getDb()).toBe(await db.getDb());
});

test('uid is unique and URL safe', () => {
  const ids = new Set(Array.from({ length: 500 }, db.uid));
  expect(ids.size).toBe(500);
  [...ids].forEach((id) => expect(id).toMatch(/^[a-z0-9]+$/));
});

describe('kv cache', () => {
  test('round-trips JSON with an updated timestamp; missing key → null', async () => {
    expect(await db.kvGet('nope')).toBeNull();
    await db.kvSet('wx', { a: [1, 2], b: 'x' });
    const r = await db.kvGet<{ a: number[] }>('wx');
    expect(r!.value).toEqual({ a: [1, 2], b: 'x' });
    expect(r!.updated).toBeGreaterThan(Date.now() - 5000);
    await db.kvSet('wx', 2);
    expect((await db.kvGet('wx'))!.value).toBe(2);
  });
});

describe('spatial queries', () => {
  beforeEach(async () => {
    await insert('tn:big', { acres: 500, x: 0, y: 0, d: 10 });
    await insert('tn:small', { parcel_no: '7', acres: 1, x: 4, y: 4, d: 1 });
    await insert('padus:wma', { kind: 'public', source_id: 'padus', owner: 'TWRA', unit_name: 'Catoosa WMA', cls: 'state', acres: 9000, x: -1, y: -1, d: 20 });
    await insert('tn:far', { x: 50, y: 50, d: 1 });
  });

  test('featuresInBbox returns overlapping features only', async () => {
    const keys = (await db.featuresInBbox([3, 3, 6, 6])).map((r) => r.key).sort();
    expect(keys).toEqual(['padus:wma', 'tn:big', 'tn:small']);
    expect(await db.featuresInBbox([100, 100, 101, 101])).toEqual([]);
  });

  test('featuresInBbox honours the limit', async () => {
    expect(await db.featuresInBbox([-10, -10, 60, 60], 2)).toHaveLength(2);
  });

  test('featuresAtPoint: true point-in-polygon, private parcels before public, smallest first', async () => {
    expect((await db.featuresAtPoint(4.5, 4.5)).map((r) => r.key)).toEqual(['tn:small', 'tn:big', 'padus:wma']);
    expect((await db.featuresAtPoint(1, 1)).map((r) => r.key)).toEqual(['tn:big', 'padus:wma']);
    expect((await db.featuresAtPoint(15, 15)).map((r) => r.key)).toEqual(['padus:wma']);
    expect(await db.featuresAtPoint(40, 40)).toEqual([]);
  });

  test('getFeature returns the whole row', async () => {
    expect(await db.getFeature('tn:small')).toMatchObject({ key: 'tn:small', parcel_no: '7', acres: 1 });
    expect(await db.getFeature('nope')).toBeNull();
  });
});

describe('search', () => {
  beforeEach(async () => {
    await insert('tn:1', { parcel_no: 'DEMO-0001', acres: 18.9, x: 0, y: 0, d: 1 });
    await insert('tn:2', { acres: 41.7, x: 2, y: 0, d: 1 });
    await insert('padus:1', { kind: 'public', source_id: 'padus', owner: 'USFS', unit_name: 'Cherokee National Forest', acres: 600000, x: 9, y: 9, d: 1 });
    await insert('padus:2', { kind: 'public', source_id: 'padus', owner: 'USFS', unit_name: '100% Wild Area', acres: 1, x: 5, y: 5, d: 1 });
  });

  test('matches public land names and exact parcel IDs', async () => {
    expect((await db.searchLand('cherokee')).map((r) => r.key)).toEqual(['padus:1']);
    expect((await db.searchLand('DEMO-0001')).map((r) => r.key)).toEqual(['tn:1']);
    expect(await db.searchLand('DEMO')).toEqual([]);
  });

  test('never matches private parcels by name or address', async () => {
    await insert('tn:old', { owner: 'DOE JANE', mail: '123 EXAMPLE RD', x: 3, y: 3, d: 1 }); // as an old version stored it
    expect(await db.searchLand('doe')).toEqual([]);
    expect(await db.searchLand('example rd')).toEqual([]);
    expect((await db.searchLand('doe'))[0]?.owner).toBeUndefined();
  });

  test('LIKE wildcards typed by the user are treated literally (stripped)', async () => {
    expect((await db.searchLand('%')).length).toBe(2); // "%" stripped → every public unit, not an error
    expect((await db.searchLand('100% Wild')).map((r) => r.key)).toEqual([]);
  });

  test('storageStats counts parcels and public land', async () => {
    expect(await db.storageStats()).toEqual({ n: 4, parcels: 2, pub: 2 });
  });
});

describe('custom sources', () => {
  const src = { id: 'custom-x', name: 'Example Co', kind: 'parcel', url: 'https://x/FeatureServer/0', coverage: 'Custom', bbox: [0, 0, 1, 1], fields: { parcelId: 'PIN' }, attribution: 'x', custom: true } as DataSource;

  test('save, list, update, and delete (with its data)', async () => {
    await db.saveCustomSource(src);
    await db.saveCustomSource({ ...src, name: 'Renamed' });
    expect(await db.listCustomSources()).toEqual([{ ...src, name: 'Renamed' }]);
    await insert('custom-x:1', { source_id: 'custom-x', x: 0, y: 0, d: 1 });
    await insert('tn:keep', { x: 0, y: 0, d: 1 });
    await db.deleteCustomSource('custom-x');
    expect(await db.listCustomSources()).toEqual([]);
    expect(await db.getFeature('custom-x:1')).toBeNull();
    expect(await db.getFeature('tn:keep')).not.toBeNull();
  });
});

describe('data from the old Expo build', () => {
  test('absolute photo / document URIs become paths relative to the files folder', async () => {
    const { fixExpoUris } = await import('../../src/lib/platform/migrateExpo');
    const sql = await db.getDb();
    await sql.run(`INSERT INTO waypoints (id, name, icon, color, lon, lat, created, photo) VALUES ('a', 'A', 'pin', '#f00', 0, 0, 0, ?)`,
      'file:///data/user/0/com.cheaphunter.app/files/photos/a-1.jpg');
    await sql.run(`INSERT INTO waypoints (id, name, icon, color, lon, lat, created, photo) VALUES ('b', 'B', 'pin', '#f00', 0, 0, 0, 'photos/b-2.jpg')`);
    await fixExpoUris(sql);
    await fixExpoUris(sql); // idempotent
    const rows = await sql.all<{ id: string; photo: string }>('SELECT id, photo FROM waypoints ORDER BY id');
    expect(rows.map((r) => r.photo)).toEqual(['photos/a-1.jpg', 'photos/b-2.jpg']);
  });
});
