/**
 * The web app's database lives in memory until it is saved to the browser. What the user made (a spot, an area, a
 * track, a contact) has to be in the browser's storage before the write reports done: a save that is only started as
 * the page closes isn't waited for, so "saved, then reloaded 150 ms later" lost the spot (H3).
 * The browser's SQLite is faked here: what matters is the order of "write", "saved to the browser" and "done".
 */
import { isUserDataWrite } from '../../src/lib/platform/sqlCapacitor';

const store = vi.hoisted(() => ({
  platform: 'web',
  log: [] as string[],
  /** What the browser would still have after a reload at this moment. */
  durable: [] as string[],
  memory: [] as string[],
  saveMs: 20,
  saveFails: false,
}));

vi.mock('@capacitor/core', () => ({ Capacitor: { getPlatform: () => store.platform } }));
vi.mock('jeep-sqlite/loader', () => ({
  defineCustomElements: async () => {
    if (!customElements.get('jeep-sqlite')) customElements.define('jeep-sqlite', class extends HTMLElement {});
  },
}));
vi.mock('@capacitor-community/sqlite', () => {
  const conn = {
    open: async () => {},
    query: async () => ({ values: [] }),
    run: async (sql: string) => void store.memory.push(sql),
    execute: async (sql: string) => void store.memory.push(sql),
    executeSet: async (set: { statement: string }[]) => void store.memory.push(...set.map((s) => s.statement)),
  };
  class SQLiteConnection {
    initWebStore = async () => {};
    checkConnectionsConsistency = async () => ({ result: false });
    isConnection = async () => ({ result: false });
    createConnection = async () => conn;
    retrieveConnection = async () => conn;
    saveToStore = async () => {
      const snapshot = [...store.memory];
      await new Promise((r) => setTimeout(r, store.saveMs));
      if (store.saveFails) throw new Error('quota');
      store.durable = snapshot;
      store.log.push('saved');
    };
  }
  return { CapacitorSQLite: {}, SQLiteConnection };
});

async function open() {
  const { openCapacitorDb } = await import('../../src/lib/platform/sqlCapacitor');
  return openCapacitorDb('demo');
}

beforeEach(() => {
  Object.assign(store, { platform: 'web', log: [], durable: [], memory: [], saveMs: 20, saveFails: false });
});

const SPOT = `INSERT INTO waypoints (id, name, icon, color, lat, lon, created) VALUES (?, ?, ?, ?, ?, ?, ?)`;

describe('what the user made is in the browser before the write reports done', () => {
  test('a new spot: saved, then done; a reload right after still has it', async () => {
    const db = await open();
    await db.run(SPOT, 'w1', 'Demo stand', 'stand', '#8d5524', 36.07, -84.87, 1).then(() => store.log.push('done'));
    expect(store.log).toEqual(['saved', 'done']);
    expect(store.durable).toEqual([SPOT]); // what a reload 0 ms later would find
  });

  test.each([
    ['an edited spot', 'UPDATE waypoints SET name = ? WHERE id = ?'],
    ['a deleted spot', 'DELETE FROM waypoints WHERE id = ?'],
    ['a saved area', 'INSERT INTO shapes (id, name, type, color, coords, created) VALUES (?, ?, ?, ?, ?, ?)'],
    ['a renamed area', 'UPDATE shapes SET name = ? WHERE id = ?'],
    ['a contact', 'INSERT OR REPLACE INTO landowner_contacts (feature_key, owner, status, phone, email, notes, updated) VALUES (?, ?, ?, ?, ?, ?, ?)'],
    ['a permission document', 'INSERT INTO permission_docs (id, feature_key, uri, mime, name, created) VALUES (?, ?, ?, ?, ?, ?)'],
    ['a started track', 'INSERT INTO tracks (id, name, color, started) VALUES (?, ?, ?, ?)'],
    ['a stopped track', 'UPDATE tracks SET ended = ? WHERE id = ?'],
    ['a renamed track', 'UPDATE tracks SET name = ? WHERE id = ?'],
    ['a deleted track', 'DELETE FROM tracks WHERE id = ?'],
    ['a custom source', 'INSERT OR REPLACE INTO custom_sources (id, json) VALUES (?, ?)'],
  ])('%s', async (_what, sql) => {
    const db = await open();
    await db.run(sql).then(() => store.log.push('done'));
    expect(store.log).toEqual(['saved', 'done']);
    expect(store.durable).toEqual([sql]);
  });

  test('several statements together (a restore, deleting a contact): saved once, then done', async () => {
    const db = await open();
    await db.batch([['INSERT OR IGNORE INTO features (key) VALUES (?)', ['k']], [SPOT, []], ['INSERT INTO track_points (track_id, t, lat, lon) VALUES (?, ?, ?, ?)', []]]).then(() => store.log.push('done'));
    expect(store.log).toEqual(['saved', 'done']);
    expect(store.durable).toHaveLength(3);
  });

  test('an empty batch writes and saves nothing', async () => {
    const db = await open();
    await db.batch([]);
    expect(store.log).toEqual([]);
  });

  test('the save failing (storage full) does not turn a finished write into an error', async () => {
    store.saveFails = true;
    const db = await open();
    await expect(db.run(SPOT)).resolves.toBeUndefined();
  });
});

describe('map data, settings and a recording in progress keep the short timer (no save per GPS fix or map tile)', () => {
  test.each([
    'INSERT OR REPLACE INTO features (key, kind) VALUES (?, ?)',
    'INSERT OR REPLACE INTO kv (k, v, updated) VALUES (?, ?, ?)',
    'INSERT INTO track_points (track_id, t, lat, lon, alt, acc) VALUES (?, ?, ?, ?, ?, ?)',
    'UPDATE tracks SET distance = distance + ? WHERE id = ?',
    'DELETE FROM data_tiles WHERE source_id = ?',
  ])('%s', async (sql) => {
    vi.useFakeTimers();
    try {
      const db = await open();
      await db.run(sql).then(() => store.log.push('done'));
      expect(store.log).toEqual(['done']);
      expect(store.durable).toEqual([]);
      await vi.advanceTimersByTimeAsync(800 + store.saveMs);
      expect(store.log).toEqual(['done', 'saved']);
      expect(store.durable).toEqual([sql]);
    } finally {
      vi.useRealTimers();
    }
  });

  test('flush() waits for a save that is still due, and does nothing when none is', async () => {
    const db = await open();
    await db.flush!();
    expect(store.log).toEqual([]);
    await db.run('INSERT OR REPLACE INTO kv (k, v, updated) VALUES (?, ?, ?)');
    await db.flush!().then(() => store.log.push('done'));
    expect(store.log).toEqual(['saved', 'done']);
  });
});

test('on a phone there is no browser store: nothing is saved that way and writes are not slowed', async () => {
  store.platform = 'android';
  const db = await open();
  await db.run(SPOT);
  await db.flush!();
  expect(store.log).toEqual([]);
});

describe('isUserDataWrite', () => {
  test.each([
    [SPOT, true],
    ['  insert or ignore into landowner_contacts (feature_key) VALUES (?)', true],
    ['INSERT OR REPLACE INTO waypoints (id) VALUES (?),(?)', true],
    ['REPLACE INTO shapes (id) VALUES (?)', true],
    ['UPDATE waypoints SET photos = ? WHERE id = ?', true],
    ['DELETE FROM permission_docs WHERE feature_key = ?', true],
    ['UPDATE tracks SET visible = ? WHERE id = ?', true],
    ['UPDATE tracks SET distance = distance + ? WHERE id = ?', false],
    ['INSERT INTO track_points (track_id) VALUES (?)', false],
    ['DELETE FROM track_points WHERE track_id IN (?)', false],
    ['SELECT * FROM waypoints', false],
    ['INSERT INTO features (key) SELECT id FROM waypoints', false],
    ['PRAGMA table_info(waypoints)', false],
    ['', false],
  ])('%s -> %s', (sql, want) => expect(isUserDataWrite(sql)).toBe(want));

  test('covers every table the change counter and the backup call the user\'s own', async () => {
    const { readFileSync } = await import('node:fs');
    const db = readFileSync('src/lib/db.ts', 'utf8');
    const counted = /for \(const t of \[([^\]]+)\]\)/.exec(db.slice(db.indexOf('async function installChangeCounter')))![1].match(/'(\w+)'/g)!.map((s) => s.slice(1, -1));
    for (const t of [...counted, 'tracks']) expect(isUserDataWrite(`INSERT INTO ${t} (x) VALUES (?)`), t).toBe(true);
    const backup = readFileSync('src/lib/backup.ts', 'utf8');
    const tables = /const TABLES = \[([^\]]+)\]/.exec(backup)![1].match(/'(\w+)'/g)!.map((s) => s.slice(1, -1));
    for (const t of tables.filter((t) => t !== 'track_points')) expect(isUserDataWrite(`DELETE FROM ${t} WHERE id = ?`), t).toBe(true);
  });
});
