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

  test('kvDeletePrefix removes only keys starting with the prefix (no LIKE wildcards)', async () => {
    for (const k of ['fc:a', 'fc:b', 'fcx', 'f%:c', 'wx']) await db.kvSet(k, 1);
    await db.kvDeletePrefix('fc:');
    expect(await db.kvGet('fc:a')).toBeNull();
    expect(await db.kvGet('fc:b')).toBeNull();
    expect(await db.kvGet('fcx')).not.toBeNull();
    await db.kvDeletePrefix('f%');
    expect(await db.kvGet('f%:c')).toBeNull();
    expect(await db.kvGet('fcx')).not.toBeNull();
    expect(await db.kvGet('wx')).not.toBeNull();
  });

  test('kvKeys lists newest first; kvTrimPrefix keeps only the newest under the prefix', async () => {
    let t = 1_000;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => t);
    try {
      for (const k of ['c:1', 'c:2', 'c:3', 'other']) {
        t += 1000;
        await db.kvSet(k, k);
      }
      expect(await db.kvKeys('c:')).toEqual(['c:3', 'c:2', 'c:1']);
      await db.kvTrimPrefix('c:', 2);
      expect(await db.kvKeys('c:')).toEqual(['c:3', 'c:2']);
      expect(await db.kvGet('other')).not.toBeNull();
      await db.kvTrimPrefix('c:', 0);
      expect(await db.kvKeys('c:')).toEqual([]);
    } finally {
      now.mockRestore();
    }
  });

  test('kvRename keeps the saved time; a newer entry already at the target wins', async () => {
    let t = 1_000;
    const now = vi.spyOn(Date, 'now').mockImplementation(() => t);
    try {
      await db.kvSet('new', 'older');
      t = 2_000;
      await db.kvSet('old', 'a');
      await db.kvRename('old', 'new');
      expect(await db.kvGet('old')).toBeNull();
      expect(await db.kvGet('new')).toEqual({ value: 'a', updated: 2_000 });
      await db.kvRename('missing', 'new'); // nothing to move: the target stays
      expect((await db.kvGet('new'))!.value).toBe('a');
      await db.kvSet('stale', 'b'); // as new as the target: the target stays, the source goes
      await db.kvRename('stale', 'new');
      expect(await db.kvGet('stale')).toBeNull();
      expect((await db.kvGet('new'))!.value).toBe('a');
    } finally {
      now.mockRestore();
    }
  });
});

describe('spatial queries', () => {
  beforeEach(async () => {
    await insert('tn:big', { acres: 500, x: 0, y: 0, d: 10 });
    await insert('tn:small', { parcel_no: '7', acres: 1, x: 4, y: 4, d: 1 });
    await insert('padus:wma', { kind: 'public', source_id: 'padus', owner: 'TWRA', unit_name: 'Example Creek WMA', cls: 'state', acres: 9000, x: -1, y: -1, d: 20 });
    await insert('tn:far', { x: 50, y: 50, d: 1 });
  });

  test('featuresInBbox returns overlapping features only', async () => {
    const keys = (await db.featuresInBbox([3, 3, 6, 6])).map((r) => r.key).sort();
    expect(keys).toEqual(['padus:wma', 'tn:big', 'tn:small']);
    expect(await db.featuresInBbox([100, 100, 101, 101])).toEqual([]);
  });

  test('featuresInBbox honors the limit', async () => {
    expect(await db.featuresInBbox([-10, -10, 60, 60], 2)).toHaveLength(2);
  });

  test('featuresAtPoint: true point-in-polygon, private parcels before public, smallest first', async () => {
    expect((await db.featuresAtPoint(4.5, 4.5)).map((r) => r.key)).toEqual(['tn:small', 'tn:big', 'padus:wma']);
    expect((await db.featuresAtPoint(1, 1)).map((r) => r.key)).toEqual(['tn:big', 'padus:wma']);
    expect((await db.featuresAtPoint(15, 15)).map((r) => r.key)).toEqual(['padus:wma']);
    expect(await db.featuresAtPoint(40, 40)).toEqual([]);
  });

  test('publicLandInBbox: only public land overlapping the box, with its shape', async () => {
    const rows = await db.publicLandInBbox([4, 4, 5, 5]);
    expect(rows.map((r) => r.key)).toEqual(['padus:wma']);
    expect(JSON.parse(rows[0].geom).type).toBe('Polygon');
    expect(await db.publicLandInBbox([40, 40, 41, 41])).toEqual([]);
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

  test('deleting a source keeps the parcels you track (contact or permission document), so their contacts still open', async () => {
    const conn = await db.getDb();
    await insert('tn:plain', { x: 0, y: 0, d: 1 });
    await insert('tn:contact', { x: 0, y: 0, d: 1 });
    await insert('tn:doc', { x: 0, y: 0, d: 1 });
    await insert('custom-x:contact', { source_id: 'custom-x', x: 0, y: 0, d: 1 });
    await conn.run(`INSERT INTO feature_tiles (key, source_id, x, y) VALUES ('tn:contact', 'tn', 1, 1), ('tn:plain', 'tn', 1, 1)`);
    await conn.run(`INSERT INTO landowner_contacts (feature_key, status, updated) VALUES ('tn:contact', 'granted', 1), ('custom-x:contact', 'letter', 1)`);
    await conn.run(`INSERT INTO permission_docs (id, feature_key, uri, mime, created) VALUES ('d1', 'tn:doc', 'docs/d1.pdf', 'application/pdf', 1)`);
    await db.deleteSourceData('tn');
    expect(await db.getFeature('tn:plain')).toBeNull();
    expect(await db.getFeature('tn:contact')).not.toBeNull();
    expect(await db.getFeature('tn:doc')).not.toBeNull();
    // the downloaded-tile bookkeeping goes, so the kept parcels don't count as downloaded data
    expect(await conn.all(`SELECT key FROM feature_tiles WHERE source_id = 'tn'`)).toEqual([]);
    await db.saveCustomSource(src);
    await db.deleteCustomSource('custom-x');
    expect(await db.getFeature('custom-x:contact')).not.toBeNull();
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

describe('waypoint game columns (migration)', () => {
  const GAME_COLS = ['game', 'game_subtype', 'game_other', 'weapon', 'weapon_other', 'antler_points', 'weight', 'weight_unit', 'taken_at'];

  test('a database from before the game columns gets them; its spots keep working with them empty', async () => {
    const { openNodeDb, resetNodeDbs } = await import('../helpers/nodeSql');
    resetNodeDbs();
    db.resetDbForTests();
    // the waypoints table as an older version made it
    const old = await openNodeDb('cheaphunter');
    await old.exec(`CREATE TABLE waypoints (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, color TEXT NOT NULL,
      lat REAL NOT NULL, lon REAL NOT NULL, notes TEXT, photo TEXT, photos TEXT, created INTEGER NOT NULL)`);
    await old.run(`INSERT INTO waypoints (id, name, icon, color, lat, lon, notes, photos, created) VALUES ('old', 'Old harvest', 'harvest', '#d32f2f', 39.9, -89.8, 'n', '[]', 1)`);

    const conn = await db.getDb();
    const cols = (await conn.all<{ name: string }>('PRAGMA table_info(waypoints)')).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(GAME_COLS));
    const { getWaypoint, updateWaypoint } = await import('../../src/lib/markups');
    const w = (await getWaypoint('old'))!;
    expect(w).toMatchObject({ name: 'Old harvest', notes: 'n', game: null, gameSubtype: null, gameOther: null, weapon: null, weaponOther: null, antlerPoints: null, weight: null, weightUnit: null, takenAt: null });
    // the old harvest's time taken stays empty: not filled in from its created date
    expect(await conn.first('SELECT taken_at, created FROM waypoints WHERE id = ?', 'old')).toEqual({ taken_at: null, created: 1 });
    // and the old row takes the new fields
    const taken = new Date(2026, 10, 14, 6, 42).getTime();
    await updateWaypoint({ ...w, game: 'hog', gameSubtype: 'sow', weapon: 'other', weaponOther: 'Spear', weight: 90, weightUnit: 'kg', takenAt: taken });
    expect(await getWaypoint('old')).toMatchObject({ game: 'hog', gameSubtype: 'sow', weapon: 'other', weaponOther: 'Spear', weight: 90, weightUnit: 'kg', takenAt: taken });
  });

  test('a database with the game columns but no taken_at gets it; its harvest keeps its details and stays "not set"', async () => {
    const { openNodeDb, resetNodeDbs } = await import('../helpers/nodeSql');
    resetNodeDbs();
    db.resetDbForTests();
    const old = await openNodeDb('cheaphunter');
    await old.exec(`CREATE TABLE waypoints (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, color TEXT NOT NULL,
      lat REAL NOT NULL, lon REAL NOT NULL, notes TEXT, photo TEXT, photos TEXT,
      game TEXT, game_subtype TEXT, game_other TEXT, weapon TEXT, weapon_other TEXT, antler_points INTEGER, weight REAL, weight_unit TEXT,
      created INTEGER NOT NULL)`);
    const created = new Date(2026, 10, 15, 8, 0).getTime();
    await old.run(
      `INSERT INTO waypoints (id, name, icon, color, lat, lon, photos, game, game_subtype, weapon, antler_points, created)
       VALUES ('h', 'Buck', 'harvest', '#d32f2f', 39.9, -89.8, '[]', 'deer', 'buck', 'bow', 8, ?)`,
      created,
    );

    const conn = await db.getDb();
    expect((await conn.all<{ name: string }>('PRAGMA table_info(waypoints)')).map((c) => c.name)).toContain('taken_at');
    const { getWaypoint } = await import('../../src/lib/markups');
    expect(await getWaypoint('h')).toMatchObject({ game: 'deer', gameSubtype: 'buck', weapon: 'bow', antlerPoints: 8, created, takenAt: null });
  });

  test('a new database has them; starting again changes nothing', async () => {
    const conn = await db.getDb();
    const before = await conn.all('PRAGMA table_info(waypoints)');
    expect(before.map((c: any) => c.name)).toEqual(expect.arrayContaining(GAME_COLS));
    db.resetDbForTests();
    expect(await (await db.getDb()).all('PRAGMA table_info(waypoints)')).toEqual(before);
  });
});

describe('start-up database calls', () => {
  /** Opens the database through a wrapper that counts calls (on a phone each one is a trip to the native side). */
  async function countedStart() {
    const { openNodeDb } = await import('../helpers/nodeSql');
    const { setSqlOpener } = await import('../../src/lib/platform/sql');
    const calls: string[] = [];
    setSqlOpener(async (name) => {
      const d = await openNodeDb(name);
      const wrap = <K extends keyof typeof d>(k: K) => ((...a: any[]) => (calls.push(`${k} ${String(a[0]).slice(0, 40)}`), (d[k] as any)(...a))) as any;
      return { all: wrap('all'), first: wrap('first'), run: wrap('run'), exec: wrap('exec'), batch: wrap('batch') };
    });
    db.resetDbForTests();
    try {
      await db.getDb();
    } finally {
      setSqlOpener(openNodeDb);
    }
    return calls;
  }

  test('a normal start reads the columns once per table and makes no trigger again', async () => {
    await countedStart(); // first start: makes everything
    const calls = await countedStart(); // the next start, same database
    expect(calls.filter((c) => c.startsWith('all PRAGMA table_info(waypoints)'))).toHaveLength(1);
    expect(calls.filter((c) => c.includes('CREATE TRIGGER'))).toEqual([]);
    expect(calls.filter((c) => c.includes('ALTER TABLE'))).toEqual([]);
    expect(calls.length).toBeLessThan(12);
  });

  test('a database missing a trigger and columns gets them back at the next start', async () => {
    const conn = await db.getDb();
    await conn.exec('DROP TRIGGER rev_waypoints_upd');
    await conn.exec('DROP TRIGGER rev_tracks_del');
    const calls = await countedStart();
    expect(calls.filter((c) => c.includes('CREATE TRIGGER'))).toHaveLength(2);
    const names = (await (await db.getDb()).all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger'")).map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(['rev_waypoints_upd', 'rev_tracks_del', 'rev_waypoints_ins']));
    const rev = await db.userDataRev();
    await (await db.getDb()).run("INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES ('t', 'T', 'stand', '#000', 33.3, -108.45, 1)");
    await (await db.getDb()).run("UPDATE waypoints SET name = 'U' WHERE id = 't'");
    expect(await db.userDataRev()).toBe(rev + 2);
  });
});
