/**
 * The app's SqlDb interface on Node's built-in SQLite (node:sqlite), so tests run the
 * real schema and SQL. In-memory; same name → same database until reset.
 */
import { DatabaseSync } from 'node:sqlite';
import type { SqlDb, SqlValue } from '../../src/lib/platform/sql';

const dbs = new Map<string, DatabaseSync>();
const clean = (row: any) => (row ? { ...row } : row); // node:sqlite rows have a null prototype

export async function openNodeDb(name: string): Promise<SqlDb> {
  if (!dbs.has(name)) {
    const d = new DatabaseSync(':memory:');
    d.exec('PRAGMA foreign_keys = ON');
    dbs.set(name, d);
  }
  const db = dbs.get(name)!;
  return {
    all: async (sql: string, ...p: SqlValue[]) => db.prepare(sql).all(...p).map(clean),
    first: async (sql: string, ...p: SqlValue[]) => clean(db.prepare(sql).get(...p)) ?? null,
    run: async (sql, ...p) => void db.prepare(sql).run(...p),
    exec: async (sql) => void db.exec(sql),
    batch: async (stmts) => {
      db.exec('BEGIN');
      try {
        for (const [sql, p] of stmts) db.prepare(sql).run(...p);
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  } as SqlDb;
}

export function resetNodeDbs() {
  for (const d of dbs.values()) d.close();
  dbs.clear();
}
