/**
 * Back up / restore everything the user made (not downloaded map data):
 * waypoints + photos, tracks, drawn shapes, landowner contacts, written-permission documents,
 * custom data sources and settings.
 *
 * The backup is one .zip, the same on Android, iPhone and in a browser:
 *   cheap-hunter-backup.json   the rows (see Backup below)
 *   photos/…, permission/…     the photo / document files, under the same paths the app uses
 *
 * Restoring merges: items are matched by id, so restoring the same backup twice changes
 * nothing, and things made on this phone since are kept.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { getDb } from './db';
import { readBytes, writeBytes } from './platform/files';
import type { SqlValue } from './platform/sql';
import { setSettings, settings, type SettingsData } from './settings';

export const BACKUP_FORMAT = 'cheap-hunter-backup';
export const BACKUP_VERSION = 1;
const MANIFEST = 'cheap-hunter-backup.json';

/** User-made tables, in restore order (parents before children). */
const TABLES = ['waypoints', 'tracks', 'track_points', 'shapes', 'landowner_contacts', 'permission_docs', 'custom_sources'] as const;
type Table = (typeof TABLES)[number] | 'features';
type Row = Record<string, SqlValue>;

export type Backup = {
  format: typeof BACKUP_FORMAT;
  version: number;
  created: number;
  tables: Partial<Record<Table, Row[]>>;
  settings?: Partial<SettingsData>;
};

export type BackupCounts = {
  waypoints: number;
  tracks: number;
  shapes: number;
  contacts: number;
  documents: number;
  photos: number;
  sources: number;
};

/** Only app files may be in a backup: no "../", no absolute paths. */
const SAFE_FILE = /^(photos|permission)\/[A-Za-z0-9._-]+$/;

function counts(b: Backup, files: number): BackupCounts {
  const t = b.tables;
  return {
    waypoints: t.waypoints?.length ?? 0,
    tracks: t.tracks?.length ?? 0,
    shapes: t.shapes?.length ?? 0,
    contacts: t.landowner_contacts?.length ?? 0,
    documents: t.permission_docs?.length ?? 0,
    photos: Math.max(0, files - (t.permission_docs?.length ?? 0)),
    sources: t.custom_sources?.length ?? 0,
  };
}

export function describeCounts(c: BackupCounts): string {
  const parts: [number, string, string][] = [
    [c.waypoints, 'waypoint', 'waypoints'],
    [c.photos, 'photo', 'photos'],
    [c.tracks, 'track', 'tracks'],
    [c.shapes, 'drawn shape', 'drawn shapes'],
    [c.contacts, 'landowner contact', 'landowner contacts'],
    [c.documents, 'permission document', 'permission documents'],
    [c.sources, 'custom data source', 'custom data sources'],
  ];
  const s = parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  return s.length ? s.join(', ') : 'nothing saved yet';
}

const today = () => {
  const d = new Date(); // local date
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Build the backup zip. */
export async function createBackup(): Promise<{ bytes: Uint8Array; filename: string; counts: BackupCounts }> {
  const db = await getDb();
  const tables: Backup['tables'] = {};
  for (const t of TABLES) tables[t] = await db.all<Row>(`SELECT * FROM ${t}`);
  // parcel records behind your contacts / documents, so they show owner, acres and outline
  // on a phone that hasn't downloaded that area
  tables.features = await db.all<Row>(
    `SELECT * FROM features WHERE key IN (SELECT feature_key FROM landowner_contacts UNION SELECT feature_key FROM permission_docs)`,
  );

  const zip: Zippable = {};
  const paths = [
    ...(tables.waypoints ?? []).map((w) => w.photo),
    ...(tables.permission_docs ?? []).map((d) => d.uri),
  ].filter((p): p is string => typeof p === 'string' && SAFE_FILE.test(p));
  let fileCount = 0;
  for (const p of new Set(paths)) {
    const buf = await readBytes(p);
    if (!buf) continue; // file went missing: keep the row, skip the file
    zip[p] = [new Uint8Array(buf), { level: 0 }]; // photos / PDFs are already compressed
    fileCount++;
  }

  const { acceptedDisclaimerVersion: _skip, ...prefs } = settings;
  const backup: Backup = { format: BACKUP_FORMAT, version: BACKUP_VERSION, created: Date.now(), tables, settings: prefs };
  zip[MANIFEST] = strToU8(JSON.stringify(backup));
  return { bytes: zipSync(zip, { level: 6 }), filename: `cheap-hunter-backup-${today()}.zip`, counts: counts(backup, fileCount) };
}

/** Read and check a backup zip without changing anything. */
export function readBackup(bytes: Uint8Array): { backup: Backup; files: Record<string, Uint8Array>; counts: BackupCounts } {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    throw new Error("That file isn't a Cheap Hunter backup (it isn't a zip file).");
  }
  const raw = entries[MANIFEST];
  if (!raw) throw new Error("That file isn't a Cheap Hunter backup.");
  let backup: Backup;
  try {
    backup = JSON.parse(strFromU8(raw));
  } catch {
    throw new Error('The backup is damaged (its contents could not be read).');
  }
  if (backup?.format !== BACKUP_FORMAT || typeof backup.tables !== 'object' || !backup.tables) {
    throw new Error("That file isn't a Cheap Hunter backup.");
  }
  if (backup.version > BACKUP_VERSION) throw new Error('This backup was made by a newer version of Cheap Hunter. Update the app, then try again.');
  const files: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(entries)) if (SAFE_FILE.test(name)) files[name] = data;
  return { backup, files, counts: counts(backup, Object.keys(files).length) };
}

async function columnsOf(table: Table): Promise<Set<string>> {
  const db = await getDb();
  return new Set((await db.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((c) => c.name));
}

/** Insert rows in chunks of multi-row INSERTs (fast for thousands of track points). */
async function insertRows(table: Table, rows: Row[], verb: 'INSERT OR REPLACE' | 'INSERT OR IGNORE' | 'INSERT') {
  if (!rows?.length) return;
  const known = await columnsOf(table);
  // only columns this version of the app has (ignores unknown keys from other versions)
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => known.has(c));
  if (!cols.length) return;
  const db = await getDb();
  const per = Math.max(1, Math.floor(900 / cols.length));
  const stmts: [string, SqlValue[]][] = [];
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const ph = `(${cols.map(() => '?').join(',')})`;
    const params = chunk.flatMap((r) => cols.map((c) => (r[c] === undefined ? null : (r[c] as SqlValue))));
    stmts.push([`${verb} INTO ${table} (${cols.join(',')}) VALUES ${chunk.map(() => ph).join(',')}`, params]);
  }
  await db.batch(stmts);
}

/** Merge a backup into this phone's data. Returns what was restored. */
export async function restoreBackup(bytes: Uint8Array): Promise<BackupCounts> {
  const { backup, files, counts: c } = readBackup(bytes);
  const t = backup.tables;

  // files first: if this fails part-way, no rows point at missing files
  for (const [path, data] of Object.entries(files)) await writeBytes(path, data);

  const db = await getDb();
  await insertRows('features', t.features ?? [], 'INSERT OR IGNORE'); // never overwrite fresher downloaded data
  await insertRows('waypoints', t.waypoints ?? [], 'INSERT OR REPLACE');
  await insertRows('tracks', t.tracks ?? [], 'INSERT OR REPLACE');
  // a restored track's points replace the ones already here (no duplicates on a second restore)
  const trackIds = (t.tracks ?? []).map((r) => r.id).filter((id): id is string => typeof id === 'string');
  for (let i = 0; i < trackIds.length; i += 500) {
    const ids = trackIds.slice(i, i + 500);
    await db.run(`DELETE FROM track_points WHERE track_id IN (${ids.map(() => '?').join(',')})`, ...ids);
  }
  const restoredTracks = new Set(trackIds);
  await insertRows('track_points', (t.track_points ?? []).filter((p) => restoredTracks.has(p.track_id as string)), 'INSERT');
  await insertRows('shapes', t.shapes ?? [], 'INSERT OR REPLACE');
  await insertRows('landowner_contacts', t.landowner_contacts ?? [], 'INSERT OR REPLACE');
  await insertRows('permission_docs', t.permission_docs ?? [], 'INSERT OR REPLACE');
  await insertRows('custom_sources', t.custom_sources ?? [], 'INSERT OR REPLACE');

  if (backup.settings && typeof backup.settings === 'object') {
    const { acceptedDisclaimerVersion: _skip, ...prefs } = backup.settings as SettingsData;
    const patch = Object.fromEntries(Object.entries(prefs).filter(([k]) => k in settings));
    setSettings(patch as Partial<SettingsData>);
  }
  return c;
}

/** Save the backup zip into app storage (exports/), for sharing. Returns its path. */
export async function writeBackupFile(): Promise<{ path: string; filename: string; counts: BackupCounts }> {
  const { bytes, filename, counts: c } = await createBackup();
  const path = `exports/${filename}`;
  await writeBytes(path, bytes);
  return { path, filename, counts: c };
}
