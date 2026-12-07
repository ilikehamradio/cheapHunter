/**
 * One-time move of the data from the old Expo build of Cheap Hunter (same app id, so an
 * Obtainium update installs over it and the files are still there).
 *
 * - Map tiles, waypoint photos and permission documents were already in the app's files
 *   folder under the same names (tiles/, photos/, permission/), so they need nothing.
 * - The database was files/SQLite/cheaphunter.db (expo-sqlite). The Capacitor SQLite plugin
 *   keeps databases in the app's databases/ folder as <name>SQLite.db, so it's copied there
 *   (with its WAL/SHM files, which may hold the latest writes). The original stays behind,
 *   renamed, as a backup.
 * - Photo/document links stored as absolute file:// URIs are made relative (see fixExpoUris).
 * Settings (units, layer toggles) were in Expo's AsyncStorage and start fresh.
 */
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import type { SqlDb } from './sql';

const OLD = 'SQLite/cheaphunter.db';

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
  for (const sfx of ['', '-wal', '-shm']) {
    if (await exists(OLD + sfx, Directory.Data)) {
      // both absolute: with `directory` set, the destination would be resolved inside files/ too
      await Filesystem.copy({ from: `${files}/${OLD}${sfx}`, to: target + sfx });
    }
  }
  // keep the original as a backup, out of the way so this never runs twice
  for (const sfx of ['', '-wal', '-shm']) {
    if (await exists(OLD + sfx, Directory.Data)) {
      await Filesystem.rename({ from: OLD + sfx, to: `SQLite/cheaphunter-expo-backup.db${sfx}`, directory: Directory.Data });
    }
  }
  return true;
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
