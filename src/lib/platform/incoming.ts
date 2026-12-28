/** Android: links, text and photos other apps hand to Cheap Hunter (android/.../IncomingLocationPlugin.java). */
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

/** `count`: photos that can be asked for with `id` (readSharedPhotos); `refused`: ones that can't; `tooMany`: more came than one share may hold (`max`). */
export type IncomingPhotos = { kind: 'photos'; id: number | null; count: number; refused: number; tooMany: number; max: number };
export type Incoming = { kind: 'text'; text: string; action: string } | IncomingPhotos;

const IncomingLocation = registerPlugin<{
  pending(): Promise<{ data?: unknown }>;
  openElsewhere(o: { url: string }): Promise<void>;
  addListener(event: 'incoming', cb: () => void): Promise<PluginListenerHandle>;
}>('IncomingLocation');

const android = () => Capacitor.getPlatform() === 'android';
const count = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);

/** One share as the page can use it, or null for anything else. */
export function cleanIncoming(raw: unknown): Incoming | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.kind === 'photos') {
    const id = typeof r.id === 'number' && Number.isInteger(r.id) ? r.id : null;
    return { kind: 'photos', id, count: id === null ? 0 : count(r.count), refused: count(r.refused), tooMany: count(r.tooMany), max: count(r.max) };
  }
  if (r.kind !== 'text' || typeof r.text !== 'string') return null;
  return { kind: 'text', text: r.text, action: typeof r.action === 'string' ? r.action : '' };
}

/**
 * Calls `cb` with everything shared to the app: what opened it, and each one after that. The phone keeps a share until
 * it's taken here, and gives it once, so nothing is lost before this runs and nothing opens twice.
 */
export async function listenForIncoming(cb: (i: Incoming) => void): Promise<() => void> {
  if (!android()) return () => {};
  let off = false;
  let taking: Promise<void> | null = null;
  let more = false;
  const drain = async () => {
    do {
      more = false;
      // bounded: a phone that never says "that's all" can't keep the page busy
      for (let n = 0; n < 50 && !off; n++) {
        const { data } = await IncomingLocation.pending();
        if (!data) break;
        const i = cleanIncoming(data);
        if (i) cb(i);
      }
    } while (more && !off);
  };
  const take = () => {
    more = true;
    taking ??= drain()
      .catch(() => {})
      .finally(() => (taking = null));
    return taking;
  };
  const handle = await IncomingLocation.addListener('incoming', () => void take());
  await take();
  return () => {
    off = true;
    void handle.remove().catch(() => {});
  };
}

/** Open a link in another app (never Cheap Hunter itself). False when this platform can't. */
export async function openElsewhere(url: string): Promise<boolean> {
  if (!android()) return false;
  await IncomingLocation.openElsewhere({ url });
  return true;
}
