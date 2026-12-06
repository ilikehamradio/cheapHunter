/**
 * A test stand-in for expo-sqlite backed by Node's built-in SQLite (node:sqlite),
 * so the app's real schema and SQL run in tests. Implements the subset of the
 * expo-sqlite async API the app uses.
 *
 *   jest.mock('expo-sqlite', () => require('../helpers/fakeExpoSqlite'));
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite');

type Params = unknown[];
const flat = (args: unknown[]): Params => (args.length === 1 && Array.isArray(args[0]) ? (args[0] as Params) : args);
const clean = (row: any) => (row ? { ...row } : row); // node:sqlite rows have a null prototype

function wrap(db: any) {
  const api: any = {
    execAsync: async (sql: string) => void db.exec(sql),
    runAsync: async (sql: string, ...args: unknown[]) => {
      const r = db.prepare(sql).run(...flat(args));
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    getAllAsync: async (sql: string, ...args: unknown[]) => db.prepare(sql).all(...flat(args)).map(clean),
    getFirstAsync: async (sql: string, ...args: unknown[]) => clean(db.prepare(sql).get(...flat(args))) ?? null,
    prepareAsync: async (sql: string) => {
      const st = db.prepare(sql);
      return {
        executeAsync: async (...args: unknown[]) => st.run(...flat(args)),
        finalizeAsync: async () => {},
      };
    },
    withTransactionAsync: async (fn: () => Promise<void>) => {
      db.exec('BEGIN');
      try {
        await fn();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
    withExclusiveTransactionAsync: async (fn: (txn: typeof api) => Promise<void>) => api.withTransactionAsync(() => fn(api)),
    closeAsync: async () => db.close(),
  };
  return api;
}

const dbs = new Map<string, any>();

/** Same name → same underlying database, so a module re-import sees existing rows. */
export async function openDatabaseAsync(name = 'default') {
  if (!dbs.has(name)) dbs.set(name, new DatabaseSync(':memory:'));
  return wrap(dbs.get(name));
}

/** Drop every fake database (call in beforeEach for a clean slate). */
export function __resetFakeDbs() {
  for (const d of dbs.values()) d.close();
  dbs.clear();
}
