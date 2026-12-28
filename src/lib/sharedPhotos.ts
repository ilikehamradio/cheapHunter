/**
 * Photos shared to Cheap Hunter from another app (a trail-camera app, the gallery), on their way to Upload photos.
 * They're read as they arrive and wait here until that screen can take them: the server isn't connected yet, there's
 * no signal, or an upload is running. In memory only, addresses and names (never a copy of a photo): closing the app
 * forgets them. Nothing here sends anything.
 */
import { reactive } from 'vue';
import type { IncomingPhotos } from './platform/incoming';
import { readSharedPhotos, type PickProgress } from './platform/pickers';
import type { PickedPhoto } from './serverUpload';

export type SharedPhoto = PickedPhoto & { noDate?: true };
export type SharedBatch = { files: SharedPhoto[]; unreadable: number; tooMany: number; max: number };

const empty = (): SharedBatch => ({ files: [], unreadable: 0, tooMany: 0, max: 0 });
export const sharedPhotos = reactive({ waiting: empty(), reading: 0, progress: null as PickProgress | null });

const has = (b: SharedBatch) => b.files.length > 0 || b.unreadable > 0 || b.tooMany > 0;

/** Read one share (called as it arrives). Never throws: what can't be read is counted, and the screen says so. */
export async function receivePhotos(i: IncomingPhotos): Promise<void> {
  const w = sharedPhotos.waiting;
  w.unreadable += i.refused;
  if (i.tooMany) Object.assign(w, { tooMany: i.tooMany, max: i.max });
  if (i.id === null || !i.count) return;
  sharedPhotos.reading += i.count;
  try {
    const r = await readSharedPhotos(i.id, (p) => (sharedPhotos.progress = p));
    const { list } = addPhotos(sharedPhotos.waiting.files, r.files);
    sharedPhotos.waiting.files = list;
    // what was neither read nor counted (an answer cut short) can't be sent either
    sharedPhotos.waiting.unreadable += Math.max(r.unreadable, i.count - r.files.length);
  } catch {
    sharedPhotos.waiting.unreadable += i.count;
  } finally {
    sharedPhotos.reading -= i.count;
    sharedPhotos.progress = null;
  }
}

/** Shared photos not on the Upload screen's list yet (0 while there are none). */
export const sharedCount = () => sharedPhotos.waiting.files.length + sharedPhotos.reading;

/** Everything waiting, once: null while there's nothing, or a share is still being read. */
export function takeShared(): SharedBatch | null {
  if (sharedPhotos.reading || !has(sharedPhotos.waiting)) return null;
  const b = sharedPhotos.waiting;
  sharedPhotos.waiting = empty();
  return b;
}

/**
 * `more` added to `list`, each photo once: the same address, or the same name and size (as the server tells whether it
 * has a photo already). A size of 0 is "not known": those are told apart by address only.
 */
export function addPhotos<T extends PickedPhoto>(list: T[], more: T[]): { list: T[]; same: number } {
  const keys = (f: T) => [...(f.path ? [`p ${f.path}`] : []), ...(f.size > 0 ? [`n ${f.size} ${f.name}`] : [])];
  const seen = new Set(list.flatMap(keys));
  const out = [...list];
  let same = 0;
  for (const f of more) {
    const k = keys(f);
    if (k.some((x) => seen.has(x))) {
      same++;
      continue;
    }
    k.forEach((x) => seen.add(x));
    out.push(f);
  }
  return { list: out, same };
}

/**
 * Whether to say a photo has no date: the phone found none in it, and its name isn't the kind some cameras put the
 * date in (260114_064210_...), which the server can read instead.
 */
export const lacksDate = (f: SharedPhoto) => f.noDate === true && !/\d{6}[-_]?\d{6}/.test(f.name);

/** Tests only. */
export function resetSharedPhotosForTests() {
  Object.assign(sharedPhotos, { waiting: empty(), reading: 0, progress: null });
}
