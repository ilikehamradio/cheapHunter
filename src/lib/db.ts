import * as SQLite from 'expo-sqlite';
import { pointInGeometry } from './geo';
import type { Bbox, DataSource } from './sources';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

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

-- Photos / screenshots / PDFs of written permission, per parcel. Kept separately from
-- features so they survive deleting the downloaded area the parcel came from.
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
      const db = await SQLite.openDatabaseAsync('cheaphunter.db');
      await db.execAsync(SCHEMA);
      // Repair co-owner names stored split across owner/owner2 (see joinOwners in landData).
      await db.runAsync(
        `UPDATE features SET owner = TRIM(owner) || ' ' || TRIM(owner2), owner2 = NULL
          WHERE kind = 'parcel' AND owner2 IS NOT NULL AND TRIM(owner2) != ''
            AND (TRIM(owner) LIKE '%&' OR UPPER(TRIM(owner)) LIKE '% AND')`,
      );
      return db;
    })();
  }
  return dbPromise;
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ---------- key/value cache ----------

export async function kvGet<T>(k: string): Promise<{ value: T; updated: number } | null> {
  const db = await getDb();
  const row = await db.getFirstAsync<{ v: string; updated: number }>('SELECT v, updated FROM kv WHERE k = ?', k);
  return row ? { value: JSON.parse(row.v) as T, updated: row.updated } : null;
}

export async function kvSet(k: string, v: unknown) {
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO kv (k, v, updated) VALUES (?, ?, ?)', k, JSON.stringify(v), Date.now());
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

export async function featuresInBbox(b: Bbox, limit = 4000): Promise<FeatureRow[]> {
  const db = await getDb();
  return db.getAllAsync<FeatureRow>(
    `SELECT key, kind, source_id, owner, acres, cls, access, unit_name, geom
       FROM features
      WHERE minx <= ? AND maxx >= ? AND miny <= ? AND maxy >= ?
      ORDER BY kind DESC
      LIMIT ?`,
    b[2], b[0], b[3], b[1], limit,
  );
}

/**
 * Land records containing a point, private parcels first (smallest first, so a
 * parcel inside a larger public boundary wins), then public land.
 */
export async function featuresAtPoint(lon: number, lat: number): Promise<FeatureRow[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<FeatureRow>(
    `SELECT * FROM features WHERE minx <= ? AND maxx >= ? AND miny <= ? AND maxy >= ? LIMIT 200`,
    lon, lon, lat, lat,
  );
  return rows
    .filter((r) => pointInGeometry([lon, lat], JSON.parse(r.geom)))
    .sort((a, b) => (a.kind === b.kind ? (a.acres ?? 0) - (b.acres ?? 0) : a.kind === 'parcel' ? -1 : 1));
}

export async function getFeature(key: string) {
  const db = await getDb();
  return db.getFirstAsync<FeatureRow>('SELECT * FROM features WHERE key = ?', key);
}

export async function searchOwners(q: string, limit = 50) {
  const db = await getDb();
  const like = `%${q.replace(/[%_]/g, '')}%`;
  return db.getAllAsync<FeatureRow>(
    `SELECT key, kind, source_id, owner, owner2, mail, site, acres, county, unit_name, minx, miny, maxx, maxy
       FROM features
      WHERE owner LIKE ? OR owner2 LIKE ? OR unit_name LIKE ? OR parcel_no = ? OR mail LIKE ?
      ORDER BY acres DESC
      LIMIT ?`,
    like, like, like, q.trim(), like, limit,
  );
}

/** Other parcels owned by the same owner (local data only). */
export async function parcelsByOwner(owner: string, excludeKey: string) {
  const db = await getDb();
  return db.getAllAsync<FeatureRow>(
    `SELECT key, owner, acres, county, site, minx, miny, maxx, maxy FROM features
      WHERE kind = 'parcel' AND owner = ? COLLATE NOCASE AND key != ? ORDER BY acres DESC LIMIT 100`,
    owner, excludeKey,
  );
}

export async function storageStats() {
  const db = await getDb();
  const f = await db.getFirstAsync<{ n: number; parcels: number; pub: number }>(
    `SELECT COUNT(*) n, SUM(kind='parcel') parcels, SUM(kind='public') pub FROM features`,
  );
  return f ?? { n: 0, parcels: 0, pub: 0 };
}

// ---------- custom sources ----------

export async function listCustomSources(): Promise<DataSource[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ json: string }>('SELECT json FROM custom_sources');
  return rows.map((r) => JSON.parse(r.json));
}

export async function saveCustomSource(src: DataSource) {
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO custom_sources (id, json) VALUES (?, ?)', src.id, JSON.stringify(src));
}

export async function deleteSourceData(sourceId: string) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM features WHERE source_id = ?', sourceId);
    await db.runAsync('DELETE FROM feature_tiles WHERE source_id = ?', sourceId);
    await db.runAsync('DELETE FROM data_tiles WHERE source_id = ?', sourceId);
  });
}

export async function deleteCustomSource(id: string) {
  const db = await getDb();
  await deleteSourceData(id);
  await db.runAsync('DELETE FROM custom_sources WHERE id = ?', id);
}
