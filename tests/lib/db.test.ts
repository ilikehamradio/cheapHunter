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
    await insert('tn:big', { owner: 'BIG FARM LLC', acres: 500, x: 0, y: 0, d: 10 });
    await insert('tn:small', { owner: 'HOME LOT', acres: 1, x: 4, y: 4, d: 1 });
    await insert('padus:wma', { kind: 'public', source_id: 'padus', owner: 'TWRA', unit_name: 'Catoosa WMA', cls: 'state', acres: 9000, x: -1, y: -1, d: 20 });
    await insert('tn:far', { owner: 'FAR AWAY', x: 50, y: 50, d: 1 });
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
    expect(await db.getFeature('tn:small')).toMatchObject({ key: 'tn:small', owner: 'HOME LOT', acres: 1 });
    expect(await db.getFeature('nope')).toBeNull();
  });
});

describe('search', () => {
  beforeEach(async () => {
    await insert('tn:1', { owner: 'KIRBY JAMES T & LILLIAN L', parcel_no: '093 057 03001', acres: 18.9, x: 0, y: 0, d: 1 });
    await insert('tn:2', { owner: 'KIRBY JAMES T & LILLIAN L', acres: 41.7, x: 2, y: 0, d: 1 });
    await insert('nc:1', { source_id: 'nc', owner: 'UPCHURCH, SHERRY B', mail: '6012 CLINT CAVINESS RD, RAMSEUR, NC', acres: 68.3, x: 0, y: 2, d: 1 });
    await insert('padus:1', { kind: 'public', source_id: 'padus', owner: 'USFS', unit_name: 'Cherokee National Forest', acres: 600000, x: 9, y: 9, d: 1 });
    await insert('x:pct', { owner: '100% LAND_CO', acres: 1, x: 5, y: 5, d: 1 });
  });

  test('matches owner names case-insensitively, largest first', async () => {
    expect((await db.searchOwners('kirby')).map((r) => r.key)).toEqual(['tn:2', 'tn:1']);
  });

  test('matches public land unit names, mailing addresses and exact parcel ids', async () => {
    expect((await db.searchOwners('cherokee')).map((r) => r.key)).toEqual(['padus:1']);
    expect((await db.searchOwners('ramseur')).map((r) => r.key)).toEqual(['nc:1']);
    expect((await db.searchOwners('093 057 03001')).map((r) => r.key)).toEqual(['tn:1']);
  });

  test('LIKE wildcards typed by the user are treated literally (stripped)', async () => {
    expect((await db.searchOwners('%')).length).toBe(5); // "%" stripped → matches everything, not an error
    expect((await db.searchOwners('100% LAND')).map((r) => r.key)).toEqual([]); // stripped "%" → "100 LAND" doesn't match
  });

  test('parcelsByOwner finds the same owner elsewhere, excluding the current parcel', async () => {
    expect((await db.parcelsByOwner('kirby james t & lillian l', 'tn:1')).map((r) => r.key)).toEqual(['tn:2']);
    expect(await db.parcelsByOwner('NOBODY', 'tn:1')).toEqual([]);
  });

  test('storageStats counts parcels and public land', async () => {
    expect(await db.storageStats()).toEqual({ n: 5, parcels: 4, pub: 1 });
  });
});

describe('custom sources', () => {
  const src = { id: 'custom-x', name: 'White Co', kind: 'parcel', url: 'https://x/FeatureServer/0', coverage: 'Custom', bbox: [0, 0, 1, 1], fields: { owner: ['OWNER'] }, attribution: 'x', custom: true } as DataSource;

  test('save, list, update, and delete (with its data)', async () => {
    await db.saveCustomSource(src);
    await db.saveCustomSource({ ...src, name: 'Renamed' });
    expect(await db.listCustomSources()).toEqual([{ ...src, name: 'Renamed' }]);
    await insert('custom-x:1', { source_id: 'custom-x', owner: 'A', x: 0, y: 0, d: 1 });
    await insert('tn:keep', { owner: 'B', x: 0, y: 0, d: 1 });
    await db.deleteCustomSource('custom-x');
    expect(await db.listCustomSources()).toEqual([]);
    expect(await db.getFeature('custom-x:1')).toBeNull();
    expect(await db.getFeature('tn:keep')).not.toBeNull();
  });
});

describe('startup repair of split co-owner names', () => {
  test('re-opening the database joins "X &" + owner2 and leaves c/o lines alone', async () => {
    await insert('tn:split', { owner: 'KIRBY JAMES T &', owner2: 'LILLIAN L & TOMMY KIRBY', x: 0, y: 0, d: 1 });
    await insert('tn:and', { owner: 'SMITH JOHN AND', owner2: 'MARY', x: 0, y: 0, d: 1 });
    await insert('tn:co', { owner: 'MILLER JASON RAY', owner2: 'C/O HARVEY M TEMPLETON', x: 0, y: 0, d: 1 });
    // a fresh module instance re-runs the schema + repair on the same underlying database
    db.resetDbForTests();
    await db.getDb();
    expect(await db.getFeature('tn:split')).toMatchObject({ owner: 'KIRBY JAMES T & LILLIAN L & TOMMY KIRBY', owner2: null });
    expect(await db.getFeature('tn:and')).toMatchObject({ owner: 'SMITH JOHN AND MARY', owner2: null });
    expect(await db.getFeature('tn:co')).toMatchObject({ owner: 'MILLER JASON RAY', owner2: 'C/O HARVEY M TEMPLETON' });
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
