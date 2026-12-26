/**
 * The server shell's stand-in for lib/db (SQLite on the phone). Served by the forecast server, the app keeps nothing
 * in this browser: the server is the store, and a shared family PC must not hold a copy of the forecast or the
 * season under the server's address. The few small things the forecast screens remember while open (the last
 * forecast, the property list) live in memory and are gone when the tab closes. Same functions and behavior as
 * lib/db's kv* (newest first, bounded caches, rename keeps the newer copy); nothing else of lib/db is offered, so the
 * build fails if a phone-only screen that needs the real database gets into the shell.
 */
type Row = { v: string; updated: number };
const kv = new Map<string, Row>();
let tick = 0;
// strictly increasing, so "newest first" holds even for writes in the same millisecond
const stamp = () => (tick = Math.max(tick + 1, Date.now()));

export async function kvGet<T>(k: string): Promise<{ value: T; updated: number } | null> {
  const r = kv.get(k);
  return r ? { value: JSON.parse(r.v) as T, updated: r.updated } : null;
}

export async function kvSet(k: string, v: unknown) {
  kv.set(k, { v: JSON.stringify(v ?? null), updated: stamp() });
}

export async function kvDeletePrefix(prefix: string) {
  for (const k of [...kv.keys()]) if (k.startsWith(prefix)) kv.delete(k);
}

export async function kvKeys(prefix: string): Promise<string[]> {
  return [...kv.entries()]
    .filter(([k]) => k.startsWith(prefix))
    .sort((a, b) => b[1].updated - a[1].updated || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([k]) => k);
}

export async function kvTrimPrefix(prefix: string, keep: number) {
  for (const k of (await kvKeys(prefix)).slice(Math.max(0, keep))) kv.delete(k);
}

export async function kvRename(from: string, to: string) {
  const src = kv.get(from);
  if (!src) return;
  const dst = kv.get(to);
  kv.delete(from);
  if (dst && dst.updated >= src.updated) return;
  kv.set(to, src);
}

/** Tests: start empty. */
export function resetShimKvForTests() {
  kv.clear();
  tick = 0;
}
