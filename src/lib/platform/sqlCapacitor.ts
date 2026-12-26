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
  if (web) flushWhenHidden(() => (timer !== undefined ? save() : undefined));

  const all = async <T>(sql: string, ...params: SqlValue[]) => ((await conn.query(sql, params)).values ?? []) as T[];
  return {
    all,
    first: async <T>(sql: string, ...params: SqlValue[]) => ((await all<T>(sql, ...params))[0] ?? null) as T | null,
    run: async (sql, ...params) => {
      await conn.run(sql, params, false);
      persist();
    },
    exec: async (sql) => {
      await conn.execute(sql, false);
      persist();
    },
    batch: async (statements) => {
      if (!statements.length) return;
      await conn.executeSet(statements.map(([statement, values]) => ({ statement, values })), true);
      persist();
    },
    flush: async () => {
      if (web && timer !== undefined) await save();
    },
  };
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
