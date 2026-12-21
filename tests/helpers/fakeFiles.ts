/** In-memory stand-in for src/lib/platform/files (wired up in tests/setup.ts). */
export const files = new Map<string, Uint8Array | string>();
export const downloads: string[] = [];
/** Set to make download() fail for matching URLs. */
export const failDownload = { match: null as RegExp | null };
/** Set to serve real content for a download URL (default: 1000 zero bytes). */
export const downloadBody = { fn: null as ((url: string) => Uint8Array) | null };

export const fullUri = async (path: string) => `file:///data/${path}`;
export const ensureDir = async () => {};
export const exists = async (path: string) => files.has(path);
export const deleteFile = async (path: string) => void files.delete(path);
export const deleteDir = async (path: string) => {
  for (const k of [...files.keys()]) if (k.startsWith(`${path}/`)) files.delete(k);
};
export const writeText = async (path: string, text: string) => {
  files.set(path, text);
  return fullUri(path);
};
export const writeBytes = async (path: string, bytes: Uint8Array) => {
  files.set(path, bytes);
  return fullUri(path);
};
export const readPicked = async (f: { path?: string; blob?: Blob }) => {
  if (f.blob) return new Uint8Array(await f.blob.arrayBuffer());
  const v = files.get(f.path ?? '');
  if (v == null) throw new Error('No file');
  return typeof v === 'string' ? new TextEncoder().encode(v) : v;
};
export const download = async (url: string, path: string) => {
  downloads.push(url);
  if (failDownload.match?.test(url)) throw new Error('HTTP 404');
  const body = downloadBody.fn?.(url) ?? new Uint8Array(1000);
  files.set(path, body);
  return body.byteLength;
};
export const readBytes = async (path: string) => {
  const v = files.get(path);
  if (v == null) return null;
  return typeof v === 'string' ? new TextEncoder().encode(v).buffer : (v.buffer as ArrayBuffer);
};
export const copyIn = async (src: { uri?: string; path?: string; blob?: Blob }, path: string) => {
  const from = src.path ?? src.uri ?? '';
  files.set(path, files.get(from) ?? `copied:${from || 'blob'}`);
  return fullUri(path);
};
export const displayUrl = async (path: string) => `blob:${path}`;

export function resetFakeFiles() {
  files.clear();
  downloads.length = 0;
  failDownload.match = null;
  downloadBody.fn = null;
}
