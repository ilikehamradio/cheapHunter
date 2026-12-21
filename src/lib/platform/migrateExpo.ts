/**
 * One-time move of the data from the old Expo build of Cheap Hunter (same app id, so an
 * Obtainium update installs over it and the files are still there).
 *
 * - Map tiles, waypoint photos and permission documents were already in the app's files
 *   folder under the same names (tiles/, photos/, permission/), so they need nothing.
 * - The database was files/SQLite/cheaphunter.db (expo-sqlite). The Capacitor SQLite plugin
 *   keeps databases in the app's databases/ folder as <name>SQLite.db, so it's copied there
 *   (with its WAL/SHM files, which may hold the latest writes). The original is then deleted
 *   (by removeExpoLeftovers, from purgePrivateData once the new database is open), because it holds
 *   whatever the old version stored, owner data included.
 * - Photo/document links stored as absolute file:// URIs are made relative (see fixExpoUris).
 * Settings (units, layer toggles) were in Expo's AsyncStorage and start fresh.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { SqlDb } from './sql';

const OLD = 'SQLite/cheaphunter.db';
/** Where versions up to 1.1 kept the original after copying it. */
const OLD_BACKUP = 'SQLite/cheaphunter-expo-backup.db';
const SUFFIXES = ['', '-wal', '-shm'];

async function exists(path: string, directory?: Directory) {
  try {
    await Filesystem.stat({ path, directory });
    return true;
  } catch {
    return false;
  }
}

/** Copy the Expo database into place before the app opens its own. Returns true if it did. */
export async function migrateExpoDatabase(dbName = 'cheaphunter'): Promise<boolean> {
  if (Capacitor.getPlatform() !== 'android') return false;
  if (!(await exists(OLD, Directory.Data))) return false;
  const files = (await Filesystem.getUri({ path: '', directory: Directory.Data })).uri.replace(/\/$/, '');
  const dbDir = files.replace(/\/files$/, '/databases');
  const target = `${dbDir}/${dbName}SQLite.db`;
  if (await exists(target)) return false; // the new app already has its own data: never overwrite it
  await Filesystem.mkdir({ path: dbDir, recursive: true }).catch(() => {});
  for (const sfx of SUFFIXES) {
    if (await exists(OLD + sfx, Directory.Data)) {
      // both absolute: with `directory` set, the destination would be resolved inside files/ too
      await Filesystem.copy({ from: `${files}/${OLD}${sfx}`, to: target + sfx });
    }
  }
  return true;
}

/**
 * Delete the old Expo database once its data is in this app's own database: the backup copy older
 * versions kept, and the original if this app's database exists. Best effort; returns false if a
 * file could not be deleted (the purge then runs again next start-up). Android only (elsewhere
 * there never was an Expo build).
 */
export async function removeExpoLeftovers(dbName = 'cheaphunter'): Promise<boolean> {
  try {
    if (Capacitor.getPlatform() !== 'android') return true;
    const files = (await Filesystem.getUri({ path: '', directory: Directory.Data })).uri.replace(/\/$/, '');
    const target = `${files.replace(/\/files$/, '/databases')}/${dbName}SQLite.db`;
    const paths = SUFFIXES.map((sfx) => OLD_BACKUP + sfx);
    // never delete the only copy: the original goes only once this app has its own database
    if (await exists(target)) paths.push(...SUFFIXES.map((sfx) => OLD + sfx));
    let ok = true;
    for (const p of paths) {
      if (!(await exists(p, Directory.Data))) continue;
      try {
        await Filesystem.deleteFile({ path: p, directory: Directory.Data });
      } catch (e) {
        ok = false;
        console.warn('Could not delete old Expo database file', p, e);
      }
    }
    return ok;
  } catch (e) {
    console.warn('Could not clean up the old Expo database', e);
    return false;
  }
}

/**
 * The Expo app stored photo / document locations as absolute URIs
 * (file:///data/user/0/com.cheaphunter.app/files/photos/x.jpg); this app stores paths relative
 * to the files folder (photos/x.jpg). Idempotent, so it simply runs at every start.
 */
export async function fixExpoUris(db: SqlDb) {
  const rel = (col: string) => `substr(${col}, instr(${col}, '/files/') + 7)`;
  await db.batch([
    [`UPDATE waypoints SET photo = ${rel('photo')} WHERE photo LIKE 'file://%/files/%'`, []],
    [`UPDATE permission_docs SET uri = ${rel('uri')} WHERE uri LIKE 'file://%/files/%'`, []],
  ]);
}
