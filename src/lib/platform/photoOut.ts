/**
 * Photos the owner picked, out of the app: into the phone's own photos, or to another app through the phone's share
 * sheet (native PhotoOutPlugin). Each file goes straight from the server to the phone's storage, never through this
 * page's memory. No permission is asked for: Android 10 and newer let an app add its own pictures; older ones ask for a
 * folder.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { assertSafeToSend, HttpError } from './http';
import { openSystemScreen } from './systemScreen';

type From = { url: string; headers: Record<string, string>; name: string };
type PhotoOutPlugin = {
  ready(): Promise<{ folder?: string }>;
  space(): Promise<{ free?: number }>;
  save(o: From & { folder?: string }): Promise<{ already?: boolean }>;
  copy(o: From & { batch: string }): Promise<{ uri: string }>;
  stop(): Promise<void>;
  sweep(o: { olderThanMs: number }): Promise<void>;
};
const PhotoOut = registerPlugin<PhotoOutPlugin>('PhotoOut');

/** The phone app: files go to the phone's storage. Anywhere else, the browser's own downloads and share sheet. */
export const onPhone = () => Capacitor.isNativePlatform();

export class OutCanceled extends Error {}
/** The phone itself can't take it (no room, or it couldn't be written): in plain words. */
export class PhoneTrouble extends Error {}

const said = (e: any): unknown => {
  const code = e?.code ?? '',
    status = Number(e?.data?.status);
  if (code === 'CANCELED' || /cancel/i.test(String(e?.message ?? e))) return new OutCanceled('canceled');
  if (code === 'FULL' || code === 'IO') return new PhoneTrouble(String(e.message));
  if (code === 'HTTP' && status) return new HttpError(status, typeof e.data.detail === 'string' ? e.data.detail : undefined);
  return e;
};
const plain = <T>(p: Promise<T>): Promise<T> =>
  p.catch((e) => {
    throw said(e);
  });

/** Where saved photos go: nothing to pick on Android 10 and newer; an older one opens its folder picker. */
export const readyToSave = async (): Promise<string | undefined> => (await plain(openSystemScreen('gallery-save', () => PhotoOut.ready())))?.folder;

/** Bytes free where photos are saved; null when the phone doesn't say. */
export async function freeSpace(): Promise<number | null> {
  const free = (await PhotoOut.space().catch(() => null))?.free;
  return typeof free === 'number' && free >= 0 ? free : null;
}

/** One photo into the phone's own photos. 'already': it's there from before, the same name and size. */
export async function saveToPhone(from: From, folder?: string): Promise<'saved' | 'already'> {
  await assertSafeToSend(from.url, from.headers);
  return (await plain(PhotoOut.save({ ...from, folder })))?.already ? 'already' : 'saved';
}

/** One photo as a copy in the app's private storage, for the share sheet. */
export async function copyToShare(from: From, batch: string): Promise<string> {
  await assertSafeToSend(from.url, from.headers);
  return (await plain(PhotoOut.copy({ ...from, batch }))).uri;
}

export const stopCopies = () => PhotoOut.stop().catch(() => {});

/** All of them in one share sheet. */
export async function shareCopies(uris: string[]): Promise<'shared' | 'canceled'> {
  const one = uris.length === 1;
  try {
    await openSystemScreen('share', () => Share.share({ title: one ? 'Trail-camera photo' : 'Trail-camera photos', dialogTitle: one ? 'Share photo' : `Share ${uris.length} photos`, files: uris }), { label: 'Opening Share…' });
    return 'shared';
  } catch (e: any) {
    if (/cancel/i.test(String(e?.message ?? e))) return 'canceled';
    throw e;
  }
}

/** The app a photo is shared to may read it well after the sheet closes (a message waiting for signal): an hour. */
export const SHARED_FOR_MS = 60 * 60e3;
/** Removes the copies made for sharing that are past that. */
export const sweepCopies = async () => {
  if (onPhone()) await PhotoOut.sweep({ olderThanMs: SHARED_FOR_MS }).catch(() => {});
};

// ---------------------------------------------------------------- a browser

/** Hand a file (or an address on the server) to the browser's downloads. */
export function browserDownload(what: Blob | string, name: string) {
  const url = typeof what === 'string' ? what : URL.createObjectURL(what);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (typeof what !== 'string') setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Whether this browser's share sheet takes this many pictures (asked with empty stand-ins, before anything is fetched). */
export function browserShares(n: number): boolean {
  try {
    const files = Array.from({ length: n }, (_, i) => new File(['x'], `${i}.jpg`, { type: 'image/jpeg' }));
    return typeof navigator.share === 'function' && !!navigator.canShare?.({ files });
  } catch {
    return false;
  }
}

/** 'again': the browser opens its share sheet only right after a tap, and the copies took too long to come. */
export async function browserShare(files: File[]): Promise<'shared' | 'canceled' | 'again'> {
  try {
    await navigator.share({ files });
    return 'shared';
  } catch (e: any) {
    if (e?.name === 'NotAllowedError') return 'again';
    if (e?.name === 'AbortError') return 'canceled';
    throw e;
  }
}
