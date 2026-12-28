/**
 * The phone's file pickers. Every file pick in the app goes through here, so each one shows it was tapped at once,
 * takes no second tap while the picker is coming up, and always lets go (lib/platform/systemScreen.ts).
 */
import { FilePicker, type PickFilesOptions, type PickFilesResult } from '@capawesome/capacitor-file-picker';
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { openSystemScreen } from './systemScreen';

/** One file (a backup, a PDF). `id`: which button shows the spinner. */
export function pickFiles(id: string, opts: PickFilesOptions): Promise<PickFilesResult> {
  return openSystemScreen(id, () => FilePicker.pickFiles(opts), { label: 'Opening your files…' });
}

/** `noDate`: a shared photo with no date in it, as far as the phone can tell (never set for picked ones). */
export type PickedFile = { name: string; size: number; mimeType?: string; path?: string; blob?: Blob; noDate?: true };
export type PickProgress = { done: number; total: number };

type PhotoPickPlugin = {
  pick(opts: { types: string[] }): Promise<{ files: unknown }>;
  readShared(opts: { id: number }): Promise<{ files: unknown; unreadable?: unknown }>;
  addListener(event: 'progress' | 'sharedProgress', cb: (p: unknown) => void): Promise<PluginListenerHandle>;
};
const PhotoPick = registerPlugin<PhotoPickPlugin>('PhotoPick');

/** Only what the page can use: a list of files with a name; anything else in the answer is dropped. */
export function cleanPicked(raw: unknown): PickedFile[] {
  if (!Array.isArray(raw)) return [];
  const out: PickedFile[] = [];
  for (const f of raw) {
    if (!f || typeof f !== 'object') continue;
    const r = f as Record<string, unknown>;
    const name = typeof r.name === 'string' ? r.name : '';
    const path = typeof r.path === 'string' && r.path ? r.path : undefined;
    const blob = typeof Blob !== 'undefined' && r.blob instanceof Blob ? r.blob : undefined;
    if (!name || (!path && !blob)) continue; // nothing to call it, or nothing to send
    const size = typeof r.size === 'number' && Number.isFinite(r.size) && r.size >= 0 ? r.size : 0;
    out.push({ name, size, mimeType: typeof r.mimeType === 'string' && r.mimeType ? r.mimeType : undefined, path, blob, ...(r.noDate === true ? { noDate: true as const } : {}) });
  }
  return out;
}

/** A progress report the page can show: whole numbers, 0 <= done <= total, total >= 1. Anything else: null. */
export function cleanProgress(p: unknown): PickProgress | null {
  const r = (p ?? {}) as Record<string, unknown>;
  const done = r.done;
  const total = r.total;
  if (typeof done !== 'number' || typeof total !== 'number' || !Number.isInteger(done) || !Number.isInteger(total)) return null;
  if (total < 1 || done < 0 || done > total) return null;
  return { done, total };
}

/**
 * Many photos at once, for Upload photos. On Android the app's own picker call (PhotoPickPlugin.java): one lookup a
 * photo, off the main thread, and it says how far it is while a large selection is read. Elsewhere the file picker
 * plugin (a browser hands the files over at once).
 */
export function pickPhotos(id: string, types: string[], onProgress?: (p: PickProgress) => void): Promise<PickedFile[]> {
  return openSystemScreen(id, async () => {
    if (Capacitor.getPlatform() !== 'android') return cleanPicked((await FilePicker.pickFiles({ types, limit: 0, readData: false })).files);
    let handle: PluginListenerHandle | null = null;
    try {
      handle = await PhotoPick.addListener('progress', (p) => {
        const c = cleanProgress(p);
        if (c) onProgress?.(c);
      });
    } catch {
      // no progress on this build: the photos still come
    }
    try {
      return cleanPicked((await PhotoPick.pick({ types })).files);
    } finally {
      void handle?.remove().catch(() => {});
    }
  });
}

/**
 * The photos another app shared (Android's share sheet; platform/incoming.ts said how many and their `id`), in the
 * same form as picked ones. Can be asked once a share. `unreadable`: the ones the phone couldn't open.
 */
export async function readSharedPhotos(id: number, onProgress?: (p: PickProgress) => void): Promise<{ files: PickedFile[]; unreadable: number }> {
  let handle: PluginListenerHandle | null = null;
  try {
    handle = await PhotoPick.addListener('sharedProgress', (p) => {
      const c = cleanProgress(p);
      if (c) onProgress?.(c);
    });
  } catch {
    // no progress: the photos still come
  }
  try {
    const r = await PhotoPick.readShared({ id });
    const n = r?.unreadable;
    return { files: cleanPicked(r?.files), unreadable: typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0 };
  } finally {
    void handle?.remove().catch(() => {});
  }
}
