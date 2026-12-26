import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite';
import { Capacitor } from '@capacitor/core';
import type { SqlDb, SqlValue } from './sql';

/** SQLite via @capacitor-community/sqlite. In a browser it runs on jeep-sqlite (sql.js + IndexedDB). */
export async function openCapacitorDb(name: string): Promise<SqlDb> {
  const sqlite = new SQLiteConnection(CapacitorSQLite);
  const web = Capacitor.getPlatform() === 'web';
  if (web) {
    const { defineCustomElements } = await import('jeep-sqlite/loader');
    await defineCustomElements(window);
    if (!document.querySelector('jeep-sqlite')) {
      const el = document.createElement('jeep-sqlite');
      // its SQLite WebAssembly file is in public/assets, under the web app's base path
      el.setAttribute('wasmpath', `${import.meta.env.BASE_URL}assets`);
      document.body.appendChild(el);
    }
    await customElements.whenDefined('jeep-sqlite');
    await sqlite.initWebStore();
  }
  const consistent = (await sqlite.checkConnectionsConsistency()).result;
  const exists = (await sqlite.isConnection(name, false)).result;
  const conn: SQLiteDBConnection =
    consistent && exists
      ? await sqlite.retrieveConnection(name, false)
      : await sqlite.createConnection(name, false, 'no-encryption', 1, false);
  await conn.open();

  // the browser store lives in memory; flush it to IndexedDB shortly after writes, and at once when the page is
  // hidden or closed (a tab switched away from, the web app swiped closed or reloaded right after a change), so a
  // restored backup or a new spot isn't lost in the 800 ms before the timer
  let timer: ReturnType<typeof setTimeout> | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = undefined;
    return sqlite.saveToStore(name).catch(() => {});
  };
  const persist = () => {
    if (!web) return;
    clearTimeout(timer);
    timer = setTimeout(save, 800);
  };
  // something the user made (a spot, an area, a track, a contact): saved before the write reports done, so the
  // screen never says saved while a reload or a closed tab could still lose it. The browser doesn't wait for a save
  // started as the page closes, so the save on hide alone isn't enough. Map data and settings keep the short timer.
  const wrote = async (userData: boolean) => {
    if (!web) return;
    if (userData) await save();
    else persist();
  };
  if (web) flushWhenHidden(() => (timer !== undefined ? save() : undefined));

  const all = async <T>(sql: string, ...params: SqlValue[]) => ((await conn.query(sql, params)).values ?? []) as T[];
  return {
    all,
    first: async <T>(sql: string, ...params: SqlValue[]) => ((await all<T>(sql, ...params))[0] ?? null) as T | null,
    run: async (sql, ...params) => {
      await conn.run(sql, params, false);
      await wrote(isUserDataWrite(sql));
    },
    exec: async (sql) => {
      await conn.execute(sql, false);
      persist();
    },
    batch: async (statements) => {
      if (!statements.length) return;
      await conn.executeSet(statements.map(([statement, values]) => ({ statement, values })), true);
      await wrote(statements.some(([sql]) => isUserDataWrite(sql)));
    },
    flush: async () => {
      if (web && timer !== undefined) await save();
    },
  };
}

/** The tables that hold what the user made (the same ones a backup holds and the change counter in db.ts watches). */
const USER_TABLES = 'waypoints|tracks|shapes|landowner_contacts|permission_docs|custom_sources';
const USER_WRITE = new RegExp(`^\\s*(INSERT(\\s+OR\\s+\\w+)?\\s+INTO|REPLACE\\s+INTO|UPDATE|DELETE\\s+FROM)\\s+(${USER_TABLES})\\b`, 'i');
/** A track's length grows with every GPS fix while recording: not worth a save each time (stopping the recording is). */
const TRACK_PROGRESS = /^\s*UPDATE\s+tracks\s+SET\s+distance\s*=/i;

/**
 * Does this statement change something the user made? Those are saved to the browser at once (see `wrote`), not a
 * moment later. A track's points and its growing length while recording are not: they're saved by the timer, when
 * the page is hidden, and when the recording stops.
 */
export function isUserDataWrite(sql: string): boolean {
  return USER_WRITE.test(sql) && !TRACK_PROGRESS.test(sql);
}

/**
 * Run `flush` when the page is hidden (visibilitychange) or closed (pagehide): a web app can be killed without another
 * chance once it's in the background. Exported for the tests.
 */
export function flushWhenHidden(flush: () => unknown, doc: Document = document, win: Window = window): () => void {
  const onHide = () => {
    if (doc.visibilityState === 'hidden') void flush();
  };
  const onPageHide = () => void flush();
  doc.addEventListener('visibilitychange', onHide);
  win.addEventListener('pagehide', onPageHide);
  return () => {
    doc.removeEventListener('visibilitychange', onHide);
    win.removeEventListener('pagehide', onPageHide);
  };
}
