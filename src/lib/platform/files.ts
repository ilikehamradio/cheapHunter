/**
 * App file storage (offline map tiles, permission documents, exports), all under the
 * app's private data directory. Paths are relative, e.g. "tiles/topo/14/1234/5678.t".
 */
import { Capacitor } from '@capacitor/core';
import { FileTransfer } from '@capacitor/file-transfer';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';

const DIR = Directory.Data;
const native = () => Capacitor.isNativePlatform();

export async function fullUri(path: string) {
  return (await Filesystem.getUri({ path, directory: DIR })).uri;
}

const madeDirs = new Set<string>();
export async function ensureDir(path: string) {
  if (madeDirs.has(path)) return;
  try {
    await Filesystem.mkdir({ path, directory: DIR, recursive: true });
  } catch {
    // already exists
  }
  madeDirs.add(path);
}

const parentOf = (path: string) => path.slice(0, path.lastIndexOf('/'));

export async function exists(path: string) {
  try {
    await Filesystem.stat({ path, directory: DIR });
    return true;
  } catch {
    return false;
  }
}

export async function deleteFile(path: string) {
  try {
    await Filesystem.deleteFile({ path, directory: DIR });
  } catch {
    // already gone
  }
}

export async function deleteDir(path: string) {
  madeDirs.clear();
  try {
    await Filesystem.rmdir({ path, directory: DIR, recursive: true });
  } catch {
    // already gone
  }
}

export async function writeText(path: string, text: string) {
  await ensureDir(parentOf(path));
  await Filesystem.writeFile({ path, directory: DIR, data: text, encoding: Encoding.UTF8 });
  return fullUri(path);
}

function toBase64(bytes: Uint8Array) {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function fromBase64(b64: string) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export async function writeBytes(path: string, bytes: Uint8Array) {
  await ensureDir(parentOf(path));
  await Filesystem.writeFile({ path, directory: DIR, data: toBase64(bytes) });
  return fullUri(path);
}

/** Bytes of a file the user picked (file picker result: native path, or a Blob in a browser). */
export async function readPicked(f: { path?: string; blob?: Blob; data?: string }): Promise<Uint8Array> {
  if (f.blob) return new Uint8Array(await f.blob.arrayBuffer());
  if (f.data) return fromBase64(f.data);
  if (!f.path) throw new Error('No file');
  const res = await fetch(Capacitor.convertFileSrc(f.path.startsWith('/') ? `file://${f.path}` : f.path));
  if (!res.ok) throw new Error(`Could not read the file (${res.status})`);
  return new Uint8Array(await res.arrayBuffer());
}

/** Download a URL straight to a file. Returns the size in bytes. */
export async function download(url: string, path: string): Promise<number> {
  await ensureDir(parentOf(path));
  if (native()) {
    await FileTransfer.downloadFile({ url, path: await fullUri(path) });
    return (await Filesystem.stat({ path, directory: DIR })).size;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  await Filesystem.writeFile({ path, directory: DIR, data: toBase64(bytes) });
  return bytes.length;
}

/** File contents, or null when the file doesn't exist. */
export async function readBytes(path: string): Promise<ArrayBuffer | null> {
  if (native()) {
    // served by the WebView straight from disk: no base64 round trip
    try {
      const res = await fetch(Capacitor.convertFileSrc(await fullUri(path)));
      if (!res.ok) return null;
      const buf = await res.arrayBuffer();
      return buf.byteLength ? buf : null;
    } catch {
      return null;
    }
  }
  try {
    const r = await Filesystem.readFile({ path, directory: DIR });
    if (typeof r.data !== 'string') return await r.data.arrayBuffer();
    // In a browser a file written as text (writeText: a GPX export) comes back as that text, not as base64.
    // Reading it as base64 failed, and every GPX export in the web app said "File not found".
    return (isBase64(r.data) ? fromBase64(r.data) : new TextEncoder().encode(r.data)).buffer as ArrayBuffer;
  } catch {
    return null;
  }
}

/** Base64 as writeBytes stores it: only its letters, padded to a multiple of four. Text files (XML, JSON) never are. */
export const isBase64 = (s: string) => s.length % 4 === 0 && /^[A-Za-z0-9+/]*={0,2}$/.test(s);

/**
 * Copy a picked file (camera photo, gallery image, PDF) into app storage.
 * `src` is a native file URI / path, or a blob/data URL in a browser.
 */
export async function copyIn(src: { uri?: string; path?: string; blob?: Blob }, path: string) {
  await ensureDir(parentOf(path));
  const from = src.path ?? src.uri;
  if (native() && from && !from.startsWith('blob:') && !from.startsWith('data:')) {
    await Filesystem.copy({ from, to: path, toDirectory: DIR });
  } else {
    const blob = src.blob ?? (await (await fetch(from!)).blob());
    await Filesystem.writeFile({ path, directory: DIR, data: toBase64(new Uint8Array(await blob.arrayBuffer())) });
  }
  return fullUri(path);
}

/** A URL an <img>/<iframe> can show. */
export async function displayUrl(path: string, mime: string): Promise<string> {
  if (native()) return Capacitor.convertFileSrc(await fullUri(path));
  const bytes = await readBytes(path);
  return bytes ? URL.createObjectURL(new Blob([bytes], { type: mime })) : '';
}
