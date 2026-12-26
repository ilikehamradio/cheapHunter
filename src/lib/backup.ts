/**
 * Back up / restore everything the user made (not downloaded map data):
 * waypoints ("spots") + photos, tracks, drawn shapes, landowner contacts, written-permission documents,
 * custom data sources and settings.
 *
 * The backup is one .zip, the same on Android, iPhone and in a browser:
 *   cheap-hunter-backup.json   the rows (see Backup below)
 *   photos/…, permission/…     the photo / document files, under the same paths the app uses
 *
 * With a password, that whole .zip is encrypted into a .chbk file:
 *   "CHBK1" (ASCII) + 16-byte salt + 12-byte IV + AES-256-GCM ciphertext,
 *   key = PBKDF2-SHA256(password, salt, 600,000 iterations). Built-in WebCrypto only.
 *
 * Restoring merges: items are matched by id, so restoring the same backup twice changes
 * nothing, and things made on this phone since are kept.
 */
import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { cleanRows, dateOrNull, type CheckedTable } from './backupClean';
import { copiedFromData, fillWaypointPhotos, getDb, purgePrivateData } from './db';
import { CONTACT_STATUSES, iconFor, parsePhotos } from './markups';
import { readBytes, writeBytes } from './platform/files';
import type { SqlValue } from './platform/sql';
import { cleanSettings, migrateSettings, setSettings, settings, type SettingsData } from './settings';
import { sanitizeCustomSource } from './sources';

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
  /** Items in the backup that can't be restored (damaged: see backupClean.ts). Absent or all zero: none. */
  skipped?: SkippedCounts;
};

/** Damaged items a restore leaves out, by what the user calls them. */
export type SkippedCounts = { spots: number; tracks: number; points: number; areas: number; contacts: number; documents: number; parcels: number };
const NONE_SKIPPED: SkippedCounts = { spots: 0, tracks: 0, points: 0, areas: 0, contacts: 0, documents: 0, parcels: 0 };

/** Only app files may be in a backup: no "../", no absolute paths. */
const SAFE_FILE = /^(photos|permission)\/[A-Za-z0-9._-]+$/;

function counts(b: Backup, files: number, skipped?: SkippedCounts): BackupCounts {
  const t = b.tables;
  return {
    ...(skipped && Object.values(skipped).some((n) => n > 0) ? { skipped } : {}),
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
    [c.waypoints, 'spot', 'spots'],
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

/** "2 spots, 1 track": the damaged items a restore leaves out. Empty when there are none. */
export function describeSkipped(k: SkippedCounts | undefined): string {
  if (!k) return '';
  const parts: [number, string, string][] = [
    [k.spots, 'spot', 'spots'],
    [k.tracks, 'track', 'tracks'],
    [k.points, 'track point', 'track points'],
    [k.areas, 'area or line', 'areas or lines'],
    [k.contacts, 'landowner contact', 'landowner contacts'],
    [k.documents, 'permission document', 'permission documents'],
    [k.parcels, 'parcel outline', 'parcel outlines'],
  ];
  return parts.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(', ');
}

/** What the "Restore this backup?" question says about damaged items, before anything is changed. Empty: none. */
export function skippedWarning(c: BackupCounts): string {
  const s = describeSkipped(c.skipped);
  return s ? `Damaged in this backup and will be left out: ${s}.` : '';
}

/** The words under "Backup restored": what came back, and what was left out because it was damaged. */
export function describeRestored(c: BackupCounts): string {
  const { skipped, ...kept } = c;
  const any = Object.values(kept).some((n) => n > 0);
  const s = describeSkipped(skipped);
  const left = s ? `Left out because the backup's copy was damaged: ${s}. Everything else in the backup was restored.` : '';
  if (!any) return s ? `Nothing was restored. Left out because the backup's copy was damaged: ${s}.` : 'This backup had nothing in it to restore.';
  return [`Restored ${describeCounts(c)}.`, left].filter(Boolean).join(' ');
}

/** Encrypted backup file layout: MAGIC + salt + iv + ciphertext. */
const MAGIC = strToU8('CHBK1');
const SALT_LEN = 16;
const IV_LEN = 12;
const PBKDF2_ITERATIONS = 600_000;
const HEADER_LEN = MAGIC.length + SALT_LEN + IV_LEN;
const GCM_TAG_LEN = 16;
export const WRONG_PASSWORD = 'Wrong password, or the file is damaged.';

/** Is this a password-protected (.chbk) backup? */
export function isEncryptedBackup(bytes: Uint8Array): boolean {
  return bytes.length >= MAGIC.length && MAGIC.every((b, i) => bytes[i] === b);
}

async function deriveKey(password: string, salt: Uint8Array, usage: KeyUsage): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("This device can't encrypt or decrypt backups (secure crypto isn't available).");
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/** Encrypt backup zip bytes with a password. */
export async function encryptBackup(zip: Uint8Array, password: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  return encryptWithKey(zip, await deriveKey(password, salt, 'encrypt'), salt);
}

/**
 * A saved backup key, for automatic backups: the PBKDF2 result (not the password) and its salt.
 * Files made with it are ordinary .chbk files that the password unlocks.
 */
export type SavedBackupKey = { salt: string; key: string };
const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function makeSavedKey(password: string): Promise<SavedBackupKey> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LEN));
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("This device can't encrypt backups (secure crypto isn't available).");
  const base = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS }, base, 256);
  return { salt: b64(salt), key: b64(new Uint8Array(bits)) };
}

export async function encryptWithSavedKey(zip: Uint8Array, saved: SavedBackupKey): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', unb64(saved.key) as BufferSource, 'AES-GCM', false, ['encrypt']);
  return encryptWithKey(zip, key, unb64(saved.salt));
}

async function encryptWithKey(zip: Uint8Array, key: CryptoKey, salt: Uint8Array): Promise<Uint8Array> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_LEN));
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, zip as BufferSource));
  const out = new Uint8Array(HEADER_LEN + ct.length);
  out.set(MAGIC, 0);
  out.set(salt, MAGIC.length);
  out.set(iv, MAGIC.length + SALT_LEN);
  out.set(ct, HEADER_LEN);
  return out;
}

/** Decrypt a .chbk backup back to its zip bytes. Throws WRONG_PASSWORD on a bad password or damaged file. */
export async function decryptBackup(bytes: Uint8Array, password: string): Promise<Uint8Array> {
  if (!isEncryptedBackup(bytes) || bytes.length < HEADER_LEN + GCM_TAG_LEN) throw new Error(WRONG_PASSWORD);
  const salt = bytes.slice(MAGIC.length, MAGIC.length + SALT_LEN);
  const iv = bytes.slice(MAGIC.length + SALT_LEN, HEADER_LEN);
  const key = await deriveKey(password, salt, 'decrypt');
  try {
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, bytes.slice(HEADER_LEN)));
  } catch {
    throw new Error(WRONG_PASSWORD);
  }
}

const today = () => {
  const d = new Date(); // local date
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Everything a backup holds except the files (rows + settings). */
async function gatherBackup(): Promise<Backup> {
  const db = await getDb();
  const tables: Backup['tables'] = {};
  for (const t of TABLES) tables[t] = await db.all<Row>(`SELECT * FROM ${t}`);
  // parcel records behind your contacts / documents, so they show acres and outline
  // on a phone that hasn't downloaded that area
  tables.features = await db.all<Row>(
    `SELECT * FROM features WHERE key IN (SELECT feature_key FROM landowner_contacts UNION SELECT feature_key FROM permission_docs)`,
  );
  const { acceptedDisclaimerVersion: _skip, ...prefs } = settings;
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, created: Date.now(), tables, settings: prefs };
}

/** Build the backup zip; encrypted to .chbk with a non-empty password or a saved key. */
export async function createBackup(
  password: string | SavedBackupKey = '',
): Promise<{ bytes: Uint8Array; filename: string; counts: BackupCounts }> {
  const backup = await gatherBackup();
  const tables = backup.tables;
  const zip: Zippable = {};
  const paths = [
    ...(tables.waypoints ?? []).flatMap((w) => parsePhotos(w.photos as string | null, w.photo as string | null)),
    ...(tables.permission_docs ?? []).map((d) => d.uri),
  ].filter((p): p is string => typeof p === 'string' && SAFE_FILE.test(p));
  let fileCount = 0;
  for (const p of new Set(paths)) {
    const buf = await readBytes(p);
    if (!buf) continue; // file went missing: keep the row, skip the file
    zip[p] = [new Uint8Array(buf), { level: 0 }]; // photos / PDFs are already compressed
    fileCount++;
  }

  zip[MANIFEST] = strToU8(JSON.stringify(backup));
  const bytes = zipSync(zip, { level: 6 });
  const c = counts(backup, fileCount);
  const name = `cheap-hunter-backup-${today()}`;
  if (!password) return { bytes, filename: `${name}.zip`, counts: c };
  const enc = typeof password === 'string' ? await encryptBackup(bytes, password) : await encryptWithSavedKey(bytes, password);
  return { bytes: enc, filename: `${name}.chbk`, counts: c };
}

/** The database refused the backup's rows as a whole (it shouldn't, after the checks): say what that means and what to do. */
export const RESTORE_STOPPED =
  "This backup couldn't be restored: something in it doesn't fit this version of the app. Nothing on this phone was changed. Update the app and try again, or restore an older backup.";

export const INCOMPLETE_BACKUP =
  "This backup is incomplete: the file was cut short, as when a download or copy doesn't finish. Get the file again (download or copy it once more), then restore it. Nothing on this phone was changed.";

/** A zip file's first bytes ("PK", 3, 4). */
const looksLikeZip = (b: Uint8Array) => b.length >= 4 && b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

/**
 * The backup's tables as rows the restore can write, and how many damaged items were left out (a damaged or
 * hand-edited backup, or one from another version). A table that isn't a list is left out; an item that is missing
 * or has wrong something it can't be without (see backupClean.ts) is left out and counted; the items that are fine
 * are still restored.
 */
function cleanTables(raw: unknown): { tables: Backup['tables']; skipped: SkippedCounts } {
  const src = raw as Record<string, unknown>;
  const out: Backup['tables'] = {};
  const skipped = { ...NONE_SKIPPED };
  const names: [CheckedTable, keyof SkippedCounts][] = [
    ['waypoints', 'spots'], ['tracks', 'tracks'], ['shapes', 'areas'], ['landowner_contacts', 'contacts'],
    ['permission_docs', 'documents'], ['features', 'parcels'],
  ];
  for (const [table, what] of names) {
    if (!Array.isArray(src[table])) continue;
    const c = cleanRows(table, src[table]);
    out[table] = c.rows;
    skipped[what] = c.skipped;
  }
  for (const w of out.waypoints ?? []) {
    // a type this version doesn't have shows as a Pin; a color that wasn't one becomes the type's own
    if (typeof w.icon !== 'string' || iconFor(w.icon).id !== w.icon) w.icon = 'pin';
    if (typeof w.color !== 'string') w.color = iconFor(w.icon).color;
  }
  for (const c of out.landowner_contacts ?? []) if (!CONTACT_STATUSES.some((s) => s.id === c.status)) c.status = 'none';
  // a track's points go with their track: none are restored without it (and none are counted apart from it)
  if (Array.isArray(src.track_points)) {
    const good = new Set((out.tracks ?? []).map((t) => t.id));
    const bad = new Set(
      (Array.isArray(src.tracks) ? src.tracks : [])
        .map((t: any) => (t && typeof t === 'object' ? t.id : null))
        .filter((id: unknown) => typeof id === 'string' && !good.has(id)),
    );
    const mine = src.track_points.filter((p: any) => !(p && typeof p === 'object' && bad.has(p.track_id)));
    const c = cleanRows('track_points', mine);
    out.track_points = c.rows.filter((p) => good.has(p.track_id));
    skipped.points = mine.length - out.track_points.length;
  }
  if (Array.isArray(src.custom_sources)) {
    const rows = src.custom_sources.filter((r): r is Row => !!r && typeof r === 'object' && !Array.isArray(r));
    // only sources the app may use (private parcels, safe fields); the others are dropped, as before
    out.custom_sources = safeCustomSources(rows);
  }
  return { tables: out, skipped };
}

/** Read and check a backup zip (already decrypted) without changing anything. */
export function readBackup(bytes: Uint8Array): { backup: Backup; files: Record<string, Uint8Array>; counts: BackupCounts } {
  if (isEncryptedBackup(bytes)) throw new Error('This backup is password protected.');
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    // starts like a zip but won't open: a backup cut short (a download or copy that didn't finish), not the wrong file
    if (looksLikeZip(bytes)) throw new Error(INCOMPLETE_BACKUP);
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
  const { tables, skipped } = cleanTables(backup.tables);
  backup.tables = tables;
  backup.created = dateOrNull(backup.created) ?? 0; // 0: the file doesn't say when it was made
  const files: Record<string, Uint8Array> = {};
  for (const [name, data] of Object.entries(entries)) if (SAFE_FILE.test(name)) files[name] = data;
  return { backup, files, counts: counts(backup, Object.keys(files).length, skipped) };
}

async function columnsOf(table: Table): Promise<Set<string>> {
  return new Set((await tableInfo(table)).map((c) => c.name));
}

async function tableInfo(table: Table) {
  const db = await getDb();
  return db.all<{ name: string; notnull: number; dflt_value: SqlValue; pk: number }>(`PRAGMA table_info(${table})`);
}

type Statement = [string, SqlValue[]];

/**
 * The statements that insert rows, in chunks of multi-row INSERTs (fast for thousands of track points), added to
 * `stmts`. Nothing is written here: the restore runs every table's statements together, all or nothing.
 */
async function insertRows(stmts: Statement[], table: Table, rows: Row[], verb: 'INSERT OR REPLACE' | 'INSERT OR IGNORE' | 'INSERT'): Promise<number> {
  if (!rows?.length) return 0;
  const info = await tableInfo(table);
  const known = new Set(info.map((c) => c.name));
  // an item missing something it can't be without (a spot with no name, a damaged or hand-edited backup) is
  // skipped, so the rest still restore instead of the whole restore stopping on a database error
  const needed = info.filter((c) => c.notnull && c.dflt_value === null).map((c) => c.name);
  rows = rows.filter((r) => needed.every((c) => r[c] !== null && r[c] !== undefined));
  if (!rows.length) return 0;
  // only columns this version of the app has (ignores unknown keys from other versions)
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))].filter((c) => known.has(c));
  if (!cols.length) return 0;
  const per = Math.max(1, Math.floor(900 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const ph = `(${cols.map(() => '?').join(',')})`;
    const params = chunk.flatMap((r) => cols.map((c) => (r[c] === undefined ? null : (r[c] as SqlValue))));
    stmts.push([`${verb} INTO ${table} (${cols.join(',')}) VALUES ${chunk.map(() => ph).join(',')}`, params]);
  }
  return rows.length;
}

/**
 * Contacts with the owner name an older version copied from the parcel data cleared. Compared with
 * the backup's own parcel rows: when this phone already has the parcel (already purged), the
 * restore keeps that row and purgePrivateData would have nothing to compare the name with.
 */
function withoutCopiedOwners(contacts: Row[], features: Row[]): Row[] {
  const owners = new Map<string, [string | null, string | null]>();
  for (const f of features) {
    if (typeof f.key !== 'string') continue;
    const str = (v: SqlValue | undefined) => (typeof v === 'string' ? v : null);
    owners.set(f.key, [str(f.owner), str(f.owner2)]);
  }
  return contacts.map((c) => {
    const o = typeof c.feature_key === 'string' ? owners.get(c.feature_key) : undefined;
    return o && typeof c.owner === 'string' && copiedFromData(c.owner, o[0], o[1]) ? { ...c, owner: null } : c;
  });
}

/** User-added sources from a backup, as the app may use them (private parcels, safe fields only); others dropped. */
function safeCustomSources(rows: Row[]): Row[] {
  const out: Row[] = [];
  for (const r of rows) {
    let src = null;
    try {
      src = typeof r.json === 'string' ? sanitizeCustomSource(JSON.parse(r.json)) : null;
    } catch {
      /* damaged: skip */
    }
    if (src) out.push({ id: src.id, json: JSON.stringify(src) });
  }
  return out;
}

export type RestoreDifferences = { spots: number; tracks: number; areas: number; contacts: number; slips: number; total: number };

/** The tables a restore can overwrite item by item, with each one's key. */
const EDITABLE: [Table, string, keyof Omit<RestoreDifferences, 'total'>][] = [
  ['waypoints', 'id', 'spots'],
  ['tracks', 'id', 'tracks'],
  ['shapes', 'id', 'areas'],
  ['landowner_contacts', 'feature_key', 'contacts'],
  ['permission_docs', 'id', 'slips'],
];

const same = (a: SqlValue | undefined, b: SqlValue | undefined) => (a ?? null) === (b ?? null) || String(a ?? '') === String(b ?? '');

/**
 * Items on this phone that the backup also has, but different (edited since the backup was made, or since it was
 * restored somewhere else). Restoring "the backup's copy" would undo those changes. Nothing is changed.
 */
export async function restoreDifferences(backup: Backup): Promise<RestoreDifferences> {
  const db = await getDb();
  const out: RestoreDifferences = { spots: 0, tracks: 0, areas: 0, contacts: 0, slips: 0, total: 0 };
  for (const [table, key, what] of EDITABLE) {
    const rows = (backup.tables[table] ?? []) as Row[];
    if (!rows.length) continue;
    const known = await columnsOf(table);
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).filter((r) => r[key] != null);
      if (!chunk.length) continue;
      const mine = await db.all<Row>(`SELECT * FROM ${table} WHERE ${key} IN (${chunk.map(() => '?').join(',')})`, ...chunk.map((r) => r[key] as SqlValue));
      const byKey = new Map(mine.map((m) => [String(m[key]), m]));
      for (const r of chunk) {
        const m = byKey.get(String(r[key]));
        // a backup from before several photos per spot has no photo list: the restore fills it in from "photo"
        const differs = (c: string) => known.has(c) && !(c === 'photos' && r.photos == null) && !same(r[c], m![c]);
        if (m && Object.keys(r).some(differs)) out[what]++;
      }
    }
  }
  out.total = out.spots + out.tracks + out.areas + out.contacts + out.slips;
  return out;
}

/** "3 spots and 1 track" */
export function describeDifferences(d: RestoreDifferences): string {
  const n = (k: number, one: string, many: string) => (k ? `${k} ${k === 1 ? one : many}` : '');
  const parts = [
    n(d.spots, 'spot', 'spots'),
    n(d.tracks, 'track', 'tracks'),
    n(d.areas, 'area or line', 'areas and lines'),
    n(d.contacts, 'landowner contact', 'landowner contacts'),
    n(d.slips, 'permission slip', 'permission slips'),
  ].filter(Boolean);
  return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0] ?? '';
}

/**
 * Merge a backup into this phone's data. Returns what was restored.
 * A password-protected backup needs its password; it's decrypted and checked before anything changes.
 * keepMine: an item that's on this phone already stays as it is (only items the phone doesn't have are added);
 * otherwise the backup's copy replaces it.
 */
export async function restoreBackup(bytes: Uint8Array, password = '', opts: { keepMine?: boolean } = {}): Promise<BackupCounts> {
  const merge = opts.keepMine ? 'INSERT OR IGNORE' : 'INSERT OR REPLACE';
  if (isEncryptedBackup(bytes)) bytes = await decryptBackup(bytes, password);
  const { backup, files, counts: c } = readBackup(bytes);
  const t = backup.tables;

  // files first: if this fails part-way, no rows point at missing files
  for (const [path, data] of Object.entries(files)) await writeBytes(path, data);

  const db = await getDb();
  // every row goes in together, all or nothing: a restore that can't finish leaves the phone as it was
  const stmts: Statement[] = [];
  await insertRows(stmts, 'features', t.features ?? [], 'INSERT OR IGNORE'); // never overwrite fresher downloaded data
  const waypoints = await insertRows(stmts, 'waypoints', t.waypoints ?? [], merge);
  // keeping mine: a track already on this phone keeps its own points too
  const had = new Set<string>();
  if (opts.keepMine) for (const r of await db.all<{ id: string }>('SELECT id FROM tracks')) had.add(r.id);
  const tracks = await insertRows(stmts, 'tracks', t.tracks ?? [], merge);
  // a restored track's points replace the ones already here (no duplicates on a second restore)
  const trackIds = [...new Set((t.tracks ?? []).map((r) => r.id).filter((id): id is string => typeof id === 'string' && !had.has(id)))];
  for (let i = 0; i < trackIds.length; i += 500) {
    const ids = trackIds.slice(i, i + 500);
    stmts.push([`DELETE FROM track_points WHERE track_id IN (${ids.map(() => '?').join(',')})`, ids]);
  }
  // only the points of a track this restore writes: a point is never left without its track
  const restoredTracks = new Set(trackIds);
  await insertRows(stmts, 'track_points', (t.track_points ?? []).filter((p) => restoredTracks.has(p.track_id as string)), 'INSERT');
  const shapes = await insertRows(stmts, 'shapes', t.shapes ?? [], merge);
  const contacts = await insertRows(stmts, 'landowner_contacts', withoutCopiedOwners(t.landowner_contacts ?? [], t.features ?? []), merge);
  const documents = await insertRows(stmts, 'permission_docs', t.permission_docs ?? [], merge);
  const sources = await insertRows(stmts, 'custom_sources', t.custom_sources ?? [], 'INSERT OR REPLACE');
  try {
    await db.batch(stmts);
  } catch (e) {
    console.warn('Restore stopped; nothing was changed', e);
    throw new Error(RESTORE_STOPPED);
  }
  await fillWaypointPhotos(db); // backups from before several photos per spot
  // a backup from an older version may hold owner data the app no longer keeps
  await purgePrivateData(db, { force: true });

  if (backup.settings && typeof backup.settings === 'object') {
    const { acceptedDisclaimerVersion: _skip, ...prefs } = backup.settings as SettingsData;
    // only values this version can use (cleanSettings), so a damaged or other-version backup can't break a screen
    setSettings(cleanSettings(migrateSettings(prefs)));
  }
  // the web app: saved to the browser before "Backup restored" shows, so a reload or closed tab right after keeps it
  await db.flush?.();
  // what was restored: items skipped as damaged aren't counted
  return { ...c, waypoints, tracks, shapes, contacts, documents, sources };
}

/** Save the backup (.zip, or .chbk with a password) into app storage (exports/), for sharing. Returns its path. */
export async function writeBackupFile(password: string | SavedBackupKey = ''): Promise<{ path: string; filename: string; counts: BackupCounts }> {
  const { bytes, filename, counts: c } = await createBackup(password);
  const path = `exports/${filename}`;
  await writeBytes(path, bytes);
  return { path, filename, counts: c };
}
