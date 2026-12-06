/**
 * In-memory stand-in for the parts of expo-file-system the app uses.
 *
 *   jest.mock('expo-file-system', () => require('../helpers/fakeFileSystem'));
 */
export const files = new Map<string, Uint8Array | string>();
export const dirs = new Set<string>();
export const downloads: string[] = [];
/** Set to make File.downloadFileAsync fail for matching URLs. */
export const failDownload = { match: null as RegExp | null };

const join = (...parts: (string | { uri: string })[]) => {
  const s = parts.map((p) => (typeof p === 'string' ? p : p.uri)).join('/');
  const m = s.match(/^([a-z]+:\/\/)(.*)$/i);
  // keep the scheme's slashes (file:///x), collapse duplicates elsewhere
  return m ? m[1] + m[2].replace(/\/{2,}/g, '/').replace(/^(?!\/)/, m[1] === 'file://' ? '/' : '') : s.replace(/\/{2,}/g, '/');
};

export const Paths = { document: { uri: 'file:///doc/' }, cache: { uri: 'file:///cache/' } };

export class Directory {
  uri: string;
  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(...parts).replace(/\/$/, '');
  }
  get exists() {
    return dirs.has(this.uri) || [...files.keys()].some((k) => k.startsWith(`${this.uri}/`));
  }
  create() {
    dirs.add(this.uri);
  }
  delete() {
    for (const k of [...files.keys()]) if (k.startsWith(`${this.uri}/`)) files.delete(k);
    for (const d of [...dirs]) if (d === this.uri || d.startsWith(`${this.uri}/`)) dirs.delete(d);
  }
}

export class File {
  uri: string;
  constructor(...parts: (string | { uri: string })[]) {
    this.uri = join(...parts);
  }
  get exists() {
    return files.has(this.uri);
  }
  get size() {
    const v = files.get(this.uri);
    return v == null ? 0 : typeof v === 'string' ? v.length : v.byteLength;
  }
  get name() {
    return this.uri.split('/').pop()!;
  }
  create() {
    if (!files.has(this.uri)) files.set(this.uri, '');
  }
  write(content: string | Uint8Array) {
    files.set(this.uri, content);
  }
  text() {
    return Promise.resolve(String(files.get(this.uri) ?? ''));
  }
  delete() {
    files.delete(this.uri);
  }
  copySync(dest: File) {
    files.set(dest.uri, files.get(this.uri) ?? 'copied');
  }
  static async downloadFileAsync(url: string, dest: File) {
    downloads.push(url);
    if (failDownload.match?.test(url)) throw new Error('HTTP 404');
    files.set(dest.uri, new Uint8Array(1000));
    return dest;
  }
  static async pickFileAsync() {
    return { canceled: true };
  }
}

export function __resetFakeFs() {
  files.clear();
  dirs.clear();
  downloads.length = 0;
  failDownload.match = null;
}
