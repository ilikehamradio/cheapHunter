import { pointInGeometry } from './geo';
import { deleteDir } from './platform/files';
import { fixExpoUris, migrateExpoDatabase, removeExpoLeftovers } from './platform/migrateExpo';
import { openSql, type SqlDb, type SqlValue } from './platform/sql';
import { inNewJersey } from './newJersey';
import { BUILTIN_SOURCES, outFieldsFor, recordLinkAttrs, sanitizeCustomSource, type Bbox, type DataSource } from './sources';

let dbPromise: Promise<SqlDb> | null = null;
/** The Expo database copy failed this session: keep its files so nothing is lost. */
let expoMigrationFailed = false;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS features (
  key TEXT PRIMARY KEY NOT NULL,
  kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  owner TEXT,
  owner2 TEXT,
  mail TEXT,
  site TEXT,
  acres REAL,
  parcel_no TEXT,
  county TEXT,
  value REAL,
  legal TEXT,
  cls TEXT,
  access TEXT,
  unit_name TEXT,
  attrs TEXT,
  geom TEXT NOT NULL,
  minx REAL NOT NULL, miny REAL NOT NULL, maxx REAL NOT NULL, maxy REAL NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS features_bbox ON features(minx, maxx, miny, maxy);
CREATE INDEX IF NOT EXISTS features_owner ON features(owner COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS features_source ON features(source_id);

CREATE TABLE IF NOT EXISTS data_tiles (
  source_id TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,
  fetched INTEGER NOT NULL, count INTEGER NOT NULL,
  PRIMARY KEY (source_id, x, y)
);

CREATE TABLE IF NOT EXISTS feature_tiles (
  key TEXT NOT NULL, source_id TEXT NOT NULL, x INTEGER NOT NULL, y INTEGER NOT NULL,
  PRIMARY KEY (key, x, y)
);
CREATE INDEX IF NOT EXISTS feature_tiles_tile ON feature_tiles(source_id, x, y);

CREATE TABLE IF NOT EXISTS regions (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  minx REAL NOT NULL, miny REAL NOT NULL, maxx REAL NOT NULL, maxy REAL NOT NULL,
  max_zoom INTEGER NOT NULL,
  basemaps TEXT NOT NULL,
  status TEXT NOT NULL,
  progress REAL NOT NULL DEFAULT 0,
  tile_count INTEGER NOT NULL DEFAULT 0,
  feature_count INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS waypoints (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  lat REAL NOT NULL, lon REAL NOT NULL,
  notes TEXT,
  photo TEXT,
  photos TEXT,
  game TEXT, game_subtype TEXT, game_other TEXT,
  weapon TEXT, weapon_other TEXT, antler_points INTEGER, weight REAL, weight_unit TEXT, taken_at INTEGER,
  facing INTEGER, fov INTEGER, server_camera TEXT, server_id TEXT,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL,
  started INTEGER NOT NULL,
  ended INTEGER,
  distance REAL NOT NULL DEFAULT 0,
  visible INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS track_points (
  track_id TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  t INTEGER NOT NULL,
  lat REAL NOT NULL, lon REAL NOT NULL,
  alt REAL, acc REAL
);
CREATE INDEX IF NOT EXISTS track_points_track ON track_points(track_id, t);

CREATE TABLE IF NOT EXISTS shapes (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  color TEXT NOT NULL,
  coords TEXT NOT NULL,
  notes TEXT,
  created INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS landowner_contacts (
  feature_key TEXT PRIMARY KEY NOT NULL,
  owner TEXT,
  status TEXT NOT NULL,
  phone TEXT,
  email TEXT,
  notes TEXT,
  updated INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS permission_docs (
  id TEXT PRIMARY KEY NOT NULL,
  feature_key TEXT NOT NULL,
  uri TEXT NOT NULL,
  mime TEXT NOT NULL,
  name TEXT,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS permission_docs_feature ON permission_docs(feature_key, created);

CREATE TABLE IF NOT EXISTS custom_sources (
  id TEXT PRIMARY KEY NOT NULL,
  json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY NOT NULL,
  v TEXT NOT NULL,
  updated INTEGER NOT NULL
);
`;

export function getDb() {
  if (!dbPromise) {
    dbPromise = (async () => {
      await migrateExpoDatabase().catch((e) => {
        expoMigrationFailed = true;
        console.warn('Expo data migration failed', e);
      });
      const db = await openSql('cheaphunter');
      await db.exec(SCHEMA);
      await addMissingColumns(db);
      await fixExpoUris(db);
      await fillWaypointPhotos(db);
      await installChangeCounter(db);
      await purgePrivateData(db);
      await clearExports();
      return db;
    })();
  }
  return dbPromise;
}

/** Columns added after a table was first made (CREATE TABLE IF NOT EXISTS doesn't add them). */
async function addMissingColumns(db: SqlDb) {
  const add: [string, string, string][] = [
    ['waypoints', 'photos', 'TEXT'],
    // game / subtype / harvest details (Harvest and Sighting spots; see game.ts). Null on older spots.
    ['waypoints', 'game', 'TEXT'],
    ['waypoints', 'game_subtype', 'TEXT'],
    ['waypoints', 'game_other', 'TEXT'],
    ['waypoints', 'weapon', 'TEXT'],
    ['waypoints', 'antler_points', 'INTEGER'],
    ['waypoints', 'weight', 'REAL'],
    ['waypoints', 'weight_unit', 'TEXT'],
    ['waypoints', 'weapon_other', 'TEXT'],
    // when a harvest was taken (epoch ms). Null on older spots: never backfilled from `created`.
    ['waypoints', 'taken_at', 'INTEGER'],
    // which way the spot faces: whole degrees from true (map) north, 0-359. Null: not set (and on older spots).
    ['waypoints', 'facing', 'INTEGER'],
    // how wide it sees, whole degrees 1-360. Null: the type's default (see facing.ts).
    ['waypoints', 'fov', 'INTEGER'],
    // a Trail Camera spot linked to a camera on your forecast server: the camera id and which server (its
    // address without the scheme, see serverCacheId). Null: not linked. Never shared (see spotShare.ts).
    ['waypoints', 'server_camera', 'TEXT'],
    ['waypoints', 'server_id', 'TEXT'],
  ];
  // one look per table, not per column (on a phone each query is a trip to the native side, at every start)
  const have = new Map<string, Set<string>>();
  for (const [table, col, type] of add) {
    let cols = have.get(table);
    if (!cols) {
      cols = new Set((await db.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name));
      have.set(table, cols);
    }
    if (!cols.has(col)) await db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
  }
}

/**
 * kv 'userdata:rev' counts changes to what you made (spots, tracks, shapes, contacts, permission
 * documents, custom sources), so automatic backups run only when something changed. SQLite
 * triggers keep it, so no code path can forget. A track's distance, which grows with every GPS
 * fix while recording, doesn't count: stopping the recording does.
 * One line per trigger: the Android SQLite plugin splits scripts on ";\n".
 */
export const USERDATA_REV_KV = 'userdata:rev';
async function installChangeCounter(db: SqlDb) {
  await db.run('INSERT OR IGNORE INTO kv (k, v, updated) VALUES (?, ?, ?)', USERDATA_REV_KV, '0', 0);
  const bump = `UPDATE kv SET v = CAST(v AS INTEGER) + 1, updated = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE k = '${USERDATA_REV_KV}';`;
  const on: [string, string][] = [];
  for (const t of ['waypoints', 'shapes', 'landowner_contacts', 'permission_docs', 'custom_sources']) {
    on.push([`${t}_ins`, `INSERT ON ${t}`], [`${t}_upd`, `UPDATE ON ${t}`], [`${t}_del`, `DELETE ON ${t}`]);
  }
  on.push(['tracks_ins', 'INSERT ON tracks'], ['tracks_upd', 'UPDATE OF name, color, ended, visible ON tracks'], ['tracks_del', 'DELETE ON tracks']);
  // only the missing ones (one query at a normal start instead of one per trigger)
  const made = new Set((await db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger'")).map((t) => t.name));
  for (const [name, when] of on) {
    if (!made.has(`rev_${name}`)) await db.exec(`CREATE TRIGGER IF NOT EXISTS rev_${name} AFTER ${when} BEGIN ${bump} END;`);
  }
}

/** The change count of your own data (see installChangeCounter). */
export async function userDataRev(): Promise<number> {
  const db = await getDb();
  const r = await db.first<{ v: string }>('SELECT v FROM kv WHERE k = ?', USERDATA_REV_KV);
  return Number(r?.v ?? 0);
}

/**
 * Waypoints from before several photos (or restored from such a backup) have only `photo`:
 * start their `photos` list with it. Runs at start-up and after a restore.
 */
export async function fillWaypointPhotos(db: SqlDb) {
  const rows = await db.all<{ id: string; photo: string }>('SELECT id, photo FROM waypoints WHERE photos IS NULL AND photo IS NOT NULL');
  for (const r of rows) await db.run('UPDATE waypoints SET photos = ? WHERE id = ?', JSON.stringify([r.photo]), r.id);
}

/**
 * Temporary copies made for the share sheet (backups, GPX) live in exports/. A backup holds owner
 * names typed into the permission tracker, so none is left behind: the folder is emptied at every
 * start-up (never during a share, which could still be reading the file).
 */
export async function clearExports() {
  await deleteDir('exports').catch((e) => console.warn('Could not clear exports', e));
}

/**
 * kv flag: stored data has been cleaned to the current privacy rules (and the file compacted).
 * Versioned: whenever a rule tightens, add the new clean-up to `purgePrivateData` AND bump this
 * key (v3, v4, ...) so phones that already ran the older purge run the full purge again.
 *   v1 'privacy:lines-only'      owner data, NJ details, retired sources, attributes
 *   v2 'privacy:lines-only:v2'   + Expo database leftovers, custom 'public' sources, PAD-US extra fields
 */
export const LINES_ONLY_KV = 'privacy:lines-only:v2';

/** Built-in sources that were removed: their stored data is deleted by `purgePrivateData`. */
export const RETIRED_SOURCES = ['ca'];

const words = (s: string) => s.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);

/** Whether a name typed in the permission tracker is the owner name an older version copied from the parcel data. */
export function copiedFromData(name: string, owner: string | null, owner2: string | null): boolean {
  const have = new Set([...words(owner ?? ''), ...words(owner2 ?? '')]);
  const w = words(name);
  return have.size > 0 && w.length > 0 && w.every((x) => have.has(x));
}

/**
 * Erase what the app no longer keeps about private land, from data stored by older versions or
 * restored from their backups: owner names, mailing and property addresses, values and legal
 * descriptions; every attribute but the record link; and in New Jersey the parcel ID and county too.
 * Owner names an older version copied into the permission tracker are cleared as well.
 * Then the file is compacted (VACUUM) so the old bytes are really gone.
 *
 * Runs in full once; after that start-up only reads a flag. `force` runs it again (after a restore).
 */
export async function purgePrivateData(db: SqlDb, opts: { force?: boolean } = {}) {
  if (!opts.force && (await db.first('SELECT 1 FROM kv WHERE k = ?', LINES_ONLY_KV))) return;

  // 0) the only public-land layers are the built-in ones: anything else (stored as public land by a
  // user-added source, or with an unknown kind, e.g. from a crafted backup) is treated as a private
  // parcel and cleaned below
  const publicIds = BUILTIN_SOURCES.filter((s) => s.kind === 'public').map((s) => s.id);
  await db.run(
    `UPDATE features SET kind = 'parcel', cls = 'private', access = NULL, unit_name = NULL
      WHERE kind IS NOT 'parcel' AND (kind IS NOT 'public' OR source_id NOT IN (${publicIds.map(() => '?').join(',')}))`,
    ...publicIds,
  );

  // 1) owner names copied into the permission tracker (before the parcel owners are erased)
  const contacts = await db.all<{ feature_key: string; c: string; owner: string | null; owner2: string | null }>(
    `SELECT c.feature_key, c.owner AS c, f.owner, f.owner2 FROM landowner_contacts c JOIN features f ON f.key = c.feature_key
      WHERE c.owner IS NOT NULL AND f.kind = 'parcel' AND (f.owner IS NOT NULL OR f.owner2 IS NOT NULL)`,
  );
  for (const r of contacts.filter((r) => copiedFromData(r.c, r.owner, r.owner2))) {
    await db.run('UPDATE landowner_contacts SET owner = NULL WHERE feature_key = ?', r.feature_key);
  }

  // 2) owner, addresses, value, legal description
  await db.run(
    `UPDATE features SET owner = NULL, owner2 = NULL, mail = NULL, site = NULL, value = NULL, legal = NULL
      WHERE kind = 'parcel' AND (owner IS NOT NULL OR owner2 IS NOT NULL OR mail IS NOT NULL OR site IS NOT NULL
                                 OR value IS NOT NULL OR legal IS NOT NULL)`,
  );

  // 3) New Jersey: the shape only
  const njIds = BUILTIN_SOURCES.filter((s) => s.withheld).map((s) => s.id);
  const nj = await db.all<{ key: string; source_id: string; minx: number; miny: number; maxx: number; maxy: number }>(
    `SELECT key, source_id, minx, miny, maxx, maxy FROM features
      WHERE kind = 'parcel' AND (parcel_no IS NOT NULL OR county IS NOT NULL OR (attrs IS NOT NULL AND attrs != '{}'))
        AND (source_id IN (${njIds.map(() => '?').join(',') || "''"}) OR ((minx + maxx) / 2 BETWEEN -75.6 AND -73.8 AND (miny + maxy) / 2 BETWEEN 38.9 AND 41.4))`,
    ...njIds,
  );
  const njKeys = nj
    .filter((r) => njIds.includes(r.source_id) || inNewJersey((r.minx + r.maxx) / 2, (r.miny + r.maxy) / 2))
    .map((r) => r.key);
  for (let i = 0; i < njKeys.length; i += 400) {
    const chunk = njKeys.slice(i, i + 400);
    await db.run(`UPDATE features SET parcel_no = NULL, county = NULL, attrs = '{}' WHERE key IN (${chunk.map(() => '?').join(',')})`, ...chunk);
  }

  // 3b) sources the app no longer offers (California: redistribution rights unconfirmed). Parcels in the
  // permission tracker keep their outline; everything else from them goes.
  const retired = RETIRED_SOURCES.map(() => '?').join(',');
  await db.run(`DELETE FROM data_tiles WHERE source_id IN (${retired})`, ...RETIRED_SOURCES);
  await db.run(`DELETE FROM feature_tiles WHERE source_id IN (${retired})`, ...RETIRED_SOURCES);
  await db.run(
    `DELETE FROM features WHERE source_id IN (${retired}) AND NOT EXISTS (SELECT 1 FROM landowner_contacts c WHERE c.feature_key = features.key)`,
    ...RETIRED_SOURCES,
  );

  // 4) attributes: the record link only
  const custom = (await db.all<{ json: string }>('SELECT json FROM custom_sources')).map((r) => {
    try {
      return sanitizeCustomSource(JSON.parse(r.json));
    } catch {
      return null;
    }
  });
  const sources = new Map([...BUILTIN_SOURCES, ...custom].filter((s): s is DataSource => !!s).map((s) => [s.id, s]));
  const rows = await db.all<{ key: string; source_id: string; attrs: string }>(
    `SELECT key, source_id, attrs FROM features WHERE kind = 'parcel' AND attrs IS NOT NULL AND attrs != '{}'`,
  );
  const stmts: [string, SqlValue[]][] = [];
  for (const r of rows) {
    let a: Record<string, unknown> | null = null;
    try {
      a = JSON.parse(r.attrs);
    } catch {
      /* not JSON: drop it */
    }
    const kept = JSON.stringify(recordLinkAttrs(sources.get(r.source_id), a && typeof a === 'object' ? a : null));
    if (kept !== r.attrs) stmts.push(['UPDATE features SET attrs = ? WHERE key = ?', [kept, r.key]]);
  }
  for (let i = 0; i < stmts.length; i += 500) await db.batch(stmts.slice(i, i + 500));

  // 4b) public land: only the fields the app requests now (older versions kept more of PAD-US,
  // e.g. Loc_Own, which can name a private holder)
  const pubRows = await db.all<{ key: string; source_id: string; attrs: string }>(
    `SELECT key, source_id, attrs FROM features WHERE kind = 'public' AND attrs IS NOT NULL AND attrs != '{}'`,
  );
  const pubStmts: [string, SqlValue[]][] = [];
  for (const r of pubRows) {
    const allowed = new Set(outFieldsFor(sources.get(r.source_id) ?? ({ kind: 'public', fields: {} } as unknown as DataSource)));
    let a: Record<string, unknown> | null = null;
    try {
      a = JSON.parse(r.attrs);
    } catch {
      /* not JSON: drop it */
    }
    const kept = JSON.stringify(Object.fromEntries(Object.entries(a && typeof a === 'object' ? a : {}).filter(([k]) => allowed.has(k))));
    if (kept !== r.attrs) pubStmts.push(['UPDATE features SET attrs = ? WHERE key = ?', [kept, r.key]]);
  }
  for (let i = 0; i < pubStmts.length; i += 500) await db.batch(pubStmts.slice(i, i + 500));

  // 4c) the old Expo app's database (and the copy an earlier version kept as a backup) still hold
  // whatever that version stored; its data was copied into this app's database, so delete them
  const filesGone = expoMigrationFailed ? false : await removeExpoLeftovers();

  // 5) compact the file so erased values don't linger in free pages. The flag is only set once this
  // (and the file clean-up) succeeded; otherwise the purge runs again at the next start-up.
  let vacuumed = true;
  await db.exec('VACUUM').catch((e) => {
    vacuumed = false;
    console.warn('VACUUM failed', e);
  });
  if (vacuumed && filesGone) {
    await db.run('INSERT OR REPLACE INTO kv (k, v, updated) VALUES (?, ?, ?)', LINES_ONLY_KV, '1', Date.now());
  }
}

/** Forget the open database (tests). */
export function resetDbForTests() {
  dbPromise = null;
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- key/value cache ----------

export async function kvGet<T>(k: string): Promise<{ value: T; updated: number } | null> {
  const db = await getDb();
  const row = await db.first<{ v: string; updated: number }>('SELECT v, updated FROM kv WHERE k = ?', k);
  return row ? { value: JSON.parse(row.v) as T, updated: row.updated } : null;
}

export async function kvSet(k: string, v: unknown) {
  const db = await getDb();
  await db.run('INSERT OR REPLACE INTO kv (k, v, updated) VALUES (?, ?, ?)', k, JSON.stringify(v), Date.now());
}

/** Remove every kv entry whose key starts with prefix. */
export async function kvDeletePrefix(prefix: string) {
  const db = await getDb();
  await db.run('DELETE FROM kv WHERE substr(k, 1, ?) = ?', prefix.length, prefix);
}

/** The keys that start with prefix, newest first. */
export async function kvKeys(prefix: string): Promise<string[]> {
  const db = await getDb();
  const rows = await db.all<{ k: string }>('SELECT k FROM kv WHERE substr(k, 1, ?) = ? ORDER BY updated DESC, k', prefix.length, prefix);
  return rows.map((r) => r.k);
}

/** Keep only the `keep` newest entries whose key starts with prefix (a bounded cache). */
export async function kvTrimPrefix(prefix: string, keep: number) {
  const db = await getDb();
  const keys = await kvKeys(prefix);
  for (const k of keys.slice(Math.max(0, keep))) await db.run('DELETE FROM kv WHERE k = ?', k);
}

/** Move an entry to a new key, keeping its saved time. If `to` already has a newer (or as new) entry, that one stays. */
export async function kvRename(from: string, to: string) {
  const db = await getDb();
  const src = await db.first<{ updated: number }>('SELECT updated FROM kv WHERE k = ?', from);
  if (!src) return;
  const dst = await db.first<{ updated: number }>('SELECT updated FROM kv WHERE k = ?', to);
  if (dst && dst.updated >= src.updated) {
    await db.run('DELETE FROM kv WHERE k = ?', from);
    return;
  }
  await db.run('DELETE FROM kv WHERE k = ?', to);
  await db.run('UPDATE kv SET k = ? WHERE k = ?', to, from);
}

// ---------- features ----------

export type FeatureRow = {
  key: string;
  kind: 'parcel' | 'public';
  source_id: string;
  owner: string | null;
  owner2: string | null;
  mail: string | null;
  site: string | null;
  acres: number | null;
  parcel_no: string | null;
  county: string | null;
  value: number | null;
  legal: string | null;
  cls: string | null;
  access: string | null;
  unit_name: string | null;
  attrs: string | null;
  geom: string;
  minx: number;
  miny: number;
  maxx: number;
  maxy: number;
  updated: number;
};

/**
 * Land records overlapping a bbox: public land first, then parcels nearest `near` first, so when
 * there are more than `limit` the ones dropped are the farthest (not an arbitrary, shifting set).
 */
export async function featuresInBbox(b: Bbox, limit = 4000, near?: [number, number]): Promise<FeatureRow[]> {
  const db = await getDb();
  const [cx, cy] = near ?? [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  return db.all<FeatureRow>(
    `SELECT key, kind, source_id, owner, acres, cls, access, unit_name, geom
       FROM features
      WHERE minx <= ? AND maxx >= ? AND miny <= ? AND maxy >= ?
      ORDER BY kind DESC, ABS((minx + maxx) / 2 - ?) + ABS((miny + maxy) / 2 - ?), key
      LIMIT ?`,
    b[2], b[0], b[3], b[1], cx, cy, limit,
  );
}

/**
 * Land records containing a point, private parcels first (smallest first, so a
 * parcel inside a larger public boundary wins), then public land.
 */
export async function featuresAtPoint(lon: number, lat: number): Promise<FeatureRow[]> {
  const db = await getDb();
  const rows = await db.all<FeatureRow>(
    `SELECT * FROM features WHERE minx <= ? AND maxx >= ? AND miny <= ? AND maxy >= ? LIMIT 200`,
    lon, lon, lat, lat,
  );
  return rows
    .filter((r) => pointInGeometry([lon, lat], JSON.parse(r.geom)))
    .sort((a, b) => (a.kind === b.kind ? (a.acres ?? 0) - (b.acres ?? 0) : a.kind === 'parcel' ? -1 : 1));
}

/** Public-land records overlapping a bbox (whole rows, with their shapes). */
export async function publicLandInBbox(b: Bbox, limit = 200): Promise<FeatureRow[]> {
  const db = await getDb();
  return db.all<FeatureRow>(
    `SELECT * FROM features WHERE kind = 'public' AND minx <= ? AND maxx >= ? AND miny <= ? AND maxy >= ? LIMIT ?`,
    b[2], b[0], b[3], b[1], limit,
  );
}

export async function getFeature(key: string) {
  const db = await getDb();
  return db.first<FeatureRow>('SELECT * FROM features WHERE key = ?', key);
}

/** Public land by name, or a parcel by its exact parcel ID (local data only). */
export async function searchLand(q: string, limit = 50) {
  const db = await getDb();
  const like = `%${q.replace(/[%_]/g, '')}%`;
  return db.all<FeatureRow>(
    `SELECT key, kind, source_id, owner, acres, parcel_no, county, unit_name, minx, miny, maxx, maxy
       FROM features
      WHERE (kind = 'public' AND unit_name LIKE ?) OR (kind = 'parcel' AND parcel_no = ?)
      ORDER BY acres DESC
      LIMIT ?`,
    like, q.trim(), limit,
  );
}

export async function storageStats() {
  const db = await getDb();
  const f = await db.first<{ n: number; parcels: number; pub: number }>(
    `SELECT COUNT(*) n, SUM(kind='parcel') parcels, SUM(kind='public') pub FROM features`,
  );
  return f ?? { n: 0, parcels: 0, pub: 0 };
}

// ---------- custom sources ----------

/** User-added sources, always as private-parcel layers with safe fields only (see sanitizeCustomSource). */
export async function listCustomSources(): Promise<DataSource[]> {
  const db = await getDb();
  const rows = await db.all<{ json: string }>('SELECT json FROM custom_sources');
  return rows
    .map((r) => {
      try {
        return sanitizeCustomSource(JSON.parse(r.json));
      } catch {
        return null;
      }
    })
    .filter((s): s is DataSource => !!s);
}

export async function saveCustomSource(src: DataSource) {
  const db = await getDb();
  const clean = sanitizeCustomSource(src);
  if (!clean) throw new Error('Not a valid data source');
  await db.run('INSERT OR REPLACE INTO custom_sources (id, json) VALUES (?, ?)', clean.id, JSON.stringify(clean));
}

/**
 * Delete a source's downloaded land data. Parcels you track (a landowner contact or a permission document) are kept,
 * like everywhere else land data is pruned: otherwise their contacts would be left with no land to open, so nothing
 * could show, call, change or remove them.
 */
export async function deleteSourceData(sourceId: string) {
  const db = await getDb();
  await db.batch([
    [
      `DELETE FROM features WHERE source_id = ?
         AND NOT EXISTS (SELECT 1 FROM landowner_contacts c WHERE c.feature_key = features.key)
         AND NOT EXISTS (SELECT 1 FROM permission_docs d WHERE d.feature_key = features.key)`,
      [sourceId],
    ],
    ['DELETE FROM feature_tiles WHERE source_id = ?', [sourceId]],
    ['DELETE FROM data_tiles WHERE source_id = ?', [sourceId]],
  ]);
}

export async function deleteCustomSource(id: string) {
  const db = await getDb();
  await deleteSourceData(id);
  await db.run('DELETE FROM custom_sources WHERE id = ?', id);
}
