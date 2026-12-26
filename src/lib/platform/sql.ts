/**
 * Tiny async SQLite interface the app's data code is written against.
 * On device it is backed by @capacitor-community/sqlite (jeep-sqlite in a browser);
 * tests plug in node:sqlite. Keep it small so every backend stays easy to swap.
 */
export type SqlValue = string | number | null;

export interface SqlDb {
  all<T = any>(sql: string, ...params: SqlValue[]): Promise<T[]>;
  first<T = any>(sql: string, ...params: SqlValue[]): Promise<T | null>;
  run(sql: string, ...params: SqlValue[]): Promise<void>;
  /** Several statements separated by semicolons, no parameters. */
  exec(sql: string): Promise<void>;
  /** Statements applied in one transaction (all or nothing). */
  batch(statements: [string, SqlValue[]][]): Promise<void>;
  /** Save now what a browser keeps in memory for a moment (the web app); nothing to do on a phone. */
  flush?(): Promise<void>;
}

type Opener = (name: string) => Promise<SqlDb>;

let opener: Opener = async (name) => (await import('./sqlCapacitor')).openCapacitorDb(name);

/** Swap the backend (tests use node:sqlite). */
export function setSqlOpener(o: Opener) {
  opener = o;
}

export function openSql(name: string) {
  return opener(name);
}
