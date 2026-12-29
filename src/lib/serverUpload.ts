/**
 * Upload photos to the paired forecast server (admin access key only): pick photos on the phone, pick the camera, and the
 * server saves them into its photo storage and checks them like every other photo (CheapHunterForecast docs/api.md,
 * "Upload photos").
 *
 *   GET  /api/v1/admin/uploads[?storage=id]       where they go, the write warning, limits, cameras, storages
 *   POST /api/v1/admin/uploads                    start a batch {camera, files, bytes[, warning][, storage]} -> Import
 *   PUT  /api/v1/admin/uploads/{id}/files?name=   one photo, the file itself as the body -> {result}
 *   POST /api/v1/admin/uploads/{id}/have          [[name, size], ...] -> {have: [indexes the camera has already]}
 *   POST /api/v1/admin/uploads/{id}/finish        the batch is complete
 *
 * A share key never calls any of it: adminRequest refuses before anything is sent, and the server refuses a share key
 * on every one of these routes as well. Keys only go out over https, or http the user agreed to (assertSafeToSend).
 * Photos go only to the paired server, the one the user set up; nothing is kept on the phone but a note of the run in
 * progress (markRun: counts and the camera), so one cut off by the app closing is told about next time. Big batches and a weak
 * signal: two photos at a time, each tried again a few times, and a photo already on the server is just skipped, so
 * sending the same photos again is always safe.
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { FileTransfer } from '@capacitor/file-transfer';
import { adminRequest, isHosted, webRequest } from './forecastServer';
import { assertSafeToSend, getJson, HttpError, patchJson, postJson } from './platform/http';

export type UploadResult = 'added' | 'already' | 'not_photo' | 'too_big' | 'failed';
/** The server's answer for one photo; `reason` (newer servers) is 'no_date' for a photo it can't date. */
export type SendResult = { result: UploadResult; message?: string; reason?: string };
/** no_date: photos the server refused because it can't tell when they were taken (newer servers say so; only there when there are any). */
export type Counts = Record<UploadResult, number> & { no_date?: number };

export type WriteWarning = { version: number; title: string; points: string[]; accept: string };

export type UploadInfo = {
  ok: boolean;
  where: string;
  problem: string | null;
  /** The photos can only be read where they are, and the server can keep uploads itself: its words and its button's. */
  fix: { message: string; button: string } | null;
  becomesSource: boolean;
  accepted: boolean;
  acceptedAt: string | null;
  warning: WriteWarning | null;
  reminder: string;
  /** The server has no animal models yet: new photos wait in line until they're downloaded. */
  waitsForModels: boolean;
  limits: { maxFileBytes: number; maxFiles: number };
  /** default: the camera the owner made the default (missing on a server that keeps none). */
  cameras: { camera: string; name: string; default?: boolean }[];
  /** Save to: every storage the server reads, with whether it can take uploads (none from an older server). */
  storages: StorageChoice[];
  /** The server's default storage (where photos go without a choice). */
  defaultStorage: number | null;
  /** Each camera's storage: where most of its photos are already, when that one can take uploads. */
  cameraStorage: Record<string, number>;
};

export type StorageChoice = { id: number; where: string; short: string; isDefault: boolean; ok: boolean; problem: string | null };

/** A photo the user picked: a native path on a phone, or a Blob in a browser. */
export type PickedPhoto = { name: string; size: number; mimeType?: string; path?: string; blob?: Blob };

const str = (v: unknown, max = 500): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, dflt: number) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : dflt);

export const DEFAULT_MAX_FILE = 64_000_000;
export const DEFAULT_MAX_FILES = 5000;

export function normalizeWarning(raw: any): WriteWarning | null {
  if (!raw || typeof raw !== 'object' || typeof raw.version !== 'number' || !Array.isArray(raw.points)) return null;
  const points = raw.points.filter((p: unknown) => typeof p === 'string' && p).map((p: string) => p.slice(0, 1000));
  if (!points.length || !str(raw.accept)) return null;
  return { version: raw.version, title: str(raw.title, 200) || 'Read this first', points, accept: str(raw.accept) };
}

const isId = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;

/** Save to's storages (the server's `choices`), of the right types; an older server sends none. */
export function normalizeChoices(raw: any): Pick<UploadInfo, 'storages' | 'defaultStorage' | 'cameraStorage'> {
  const list = Array.isArray(raw?.storages) ? raw.storages : [];
  const storages: StorageChoice[] = list
    .filter((x: any) => x && isId(x.id))
    .map((x: any) => ({
      id: x.id,
      where: str(x.where, 200) || str(x.name, 200) || `Storage ${x.id}`,
      short: str(x.short, 60),
      isDefault: x.default === true,
      ok: x.ok === true,
      problem: x.ok === true ? null : str(x.problem) || null,
    }));
  const defaultStorage = isId(raw?.default) ? raw.default : (storages.find((x) => x.isDefault)?.id ?? null);
  const cameraStorage: Record<string, number> = {};
  const cs = raw?.camera_storage;
  if (cs && typeof cs === 'object' && !Array.isArray(cs))
    for (const [cam, id] of Object.entries(cs)) if (isId(id) && storages.some((x) => x.id === id && x.ok)) cameraStorage[cam] = id;
  return { storages, defaultStorage, cameraStorage };
}

/** The way out the server offers when its photo folder can only be read (none from an older server, or one we don't know). */
export function normalizeFix(raw: any): UploadInfo['fix'] {
  if (!raw || typeof raw !== 'object' || raw.kind !== 'use_library' || !str(raw.message)) return null;
  return { message: str(raw.message), button: str(raw.button, 60) || 'Keep uploads on this server' };
}

/**
 * The server's reason names where to fix it ("Settings → Photos → Keep photos on this
 * server → Storage → …"). On the server's own pages that place is Settings › Photos & storage; the phone app opens the server's
 * own Settings, so there the path stays and says whose settings it means.
 */
export function problemWords(problem: string, hosted = isHosted()): string {
  if (!hosted) return problem.replace(/(?<!Server )Settings → Photos/g, 'Server settings → Photos');
  return problem
    .replace(/Settings → Photos(?: & storage)? → Keep (?:photos|uploads) on this server(?: → [A-Z][a-z]*(?: [a-z]+)*)*/g, 'Settings › Photos & storage › Keep uploads on this server')
    .replace(/Settings → Photos(?: & storage)?(?: → Photo source)?/g, 'Settings › Photos & storage');
}

/**
 * "Keep uploads on this server": its own photo folder becomes where uploads go; the photos where they are now are
 * still read (POST /web/api/admin/storage/use-library, the same call as the server's own pages make).
 */
export async function keepUploadsHere(): Promise<void> {
  const { headers } = await adminRequest('/uploads');
  const { url } = await webRequest('/admin/storage/use-library');
  await postJson(url, {}, { headers, timeoutMs: 60000 });
}

/** Only the fields the screen uses, of the right types, whatever the server sends. */
export function normalizeInfo(raw: any): UploadInfo {
  const t = raw?.target ?? {};
  const cams = Array.isArray(raw?.cameras) ? raw.cameras : [];
  return {
    ...normalizeChoices(raw?.choices),
    ok: t.ok === true,
    where: str(t.where, 300),
    problem: t.ok === true ? null : problemWords(str(t.problem)) || "Uploads can't be saved anywhere on your server right now.",
    fix: t.ok === true ? null : normalizeFix(t.fix),
    becomesSource: t.becomes_source === true,
    accepted: raw?.accepted === true,
    acceptedAt: str(raw?.accepted_at, 40) || null,
    warning: normalizeWarning(raw?.warning),
    reminder: str(raw?.reminder),
    waitsForModels: raw?.detector_installed === false,
    limits: { maxFileBytes: num(raw?.limits?.max_file_bytes, DEFAULT_MAX_FILE), maxFiles: num(raw?.limits?.max_files, DEFAULT_MAX_FILES) },
    cameras: cams
      .filter((c: any) => c && typeof c.camera === 'string' && c.camera)
      .map((c: any) => ({ camera: c.camera.slice(0, 64), name: str(c.name, 100) || c.camera.slice(0, 64), ...(typeof c.default === 'boolean' ? { default: c.default } : {}) })),
  };
}

/** The camera the picker starts on: the only one, or the default; '' when there are several and none is the default. */
export const firstCamera = (cams: UploadInfo['cameras']) => (cams.length === 1 ? cams[0] : cams.find((c) => c.default))?.camera ?? '';

/** Make a camera the default: the server keeps it (one at a time), so its web page starts on it too. */
export async function makeDefaultCamera(camera: string): Promise<void> {
  const { url, headers } = await adminRequest(`/cameras/${encodeURIComponent(camera)}`);
  await patchJson(url, { default: true }, { headers, timeoutMs: 20000 });
}

/** Save to is offered only when more than one storage can take uploads. */
export const showSaveTo = (i: Pick<UploadInfo, 'storages'>) => i.storages.filter((x) => x.ok).length > 1;

/**
 * What to call each storage in Save to, like the server's web page: "On your NAS (SMB)", "(default storage)" after
 * the default one, and ": can't take uploads" after one that can't. Two with the same words also show their short
 * name ("NAS 2"), so they never look like one.
 */
export function storageLabels(list: StorageChoice[]): Map<number, string> {
  const n = new Map<string, number>();
  for (const x of list) n.set(x.where, (n.get(x.where) ?? 0) + 1);
  return new Map(
    list.map((x) => [
      x.id,
      x.where + ((n.get(x.where) ?? 0) > 1 && x.short ? ` · ${x.short}` : '') + (x.isDefault ? ' (default storage)' : '') + (x.ok ? '' : ": can't take uploads"),
    ]),
  );
}

/**
 * The storage Save to starts on for a camera: the one its photos are on already (when that one can take uploads),
 * else the default storage. Once the user picks a storage, it stays.
 */
export function storageFor(i: Pick<UploadInfo, 'storages' | 'defaultStorage' | 'cameraStorage'>, camera: string): number | null {
  const ok = (id: number | null | undefined) => id != null && i.storages.some((x) => x.id === id && x.ok);
  const own = i.cameraStorage[camera];
  if (ok(own)) return own;
  if (ok(i.defaultStorage)) return i.defaultStorage;
  return i.storages.find((x) => x.ok)?.id ?? i.defaultStorage;
}

/**
 * The file picker's types. Android hands a picker that asks only for pictures to its photo picker, which renames
 * every file (IMG_0001.JPG arrives as 1000012345.jpg) and can't browse an SD card's folders. Asking for one type
 * that isn't a picture as well opens the Files picker instead: the camera's own file names, every folder (DCIM on
 * the SD card) and multi-select. What isn't a JPEG is left out after picking (sortPicked), and the screen says so.
 */
export const PICK_TYPES = ['image/jpeg', 'application/octet-stream'];

/** The same rule as the server (imports.clean_camera): what a camera's folder may be called. */
export function cameraProblem(name: string): string | null {
  const n = name.replace(/\s+/g, ' ').trim();
  if (!n) return "Pick the camera, or type a new camera's name.";
  if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,63}$/.test(n) || n.endsWith('.'))
    return 'A camera name is letters, numbers, spaces, dots, dashes or underscores (up to 64), starting with a letter or number.';
  if (/^\d{1,4}[-_.]\d{1,2}[-_.]\d{1,4}$/.test(n)) return "A camera name can't look like a date.";
  return null;
}

/** How a camera name compares: case, spaces and underscores don't matter ("north_feeder" is "North Feeder"). */
const cameraKey = (s: string) => s.replace(/[\s_]+/g, ' ').trim().toLowerCase();

/**
 * A camera already on the server that a typed "new camera" name means: the same folder name or the same shown name,
 * however it's typed. Uploading under the typed name instead would make a second camera with the same name.
 */
export function existingCamera<C extends { camera: string; name: string }>(typed: string, cams: C[]): C | null {
  const k = cameraKey(typed);
  if (!k) return null;
  return cams.find((c) => cameraKey(c.camera) === k) ?? cams.find((c) => cameraKey(c.name) === k) ?? null;
}

/**
 * What to call each camera in a list: its name, with its folder (id) added when another camera in the list has the
 * same name, so two cameras never look like one.
 */
export function cameraLabels(cams: { camera: string; name?: string | null }[]): Map<string, string> {
  const name = (c: { camera: string; name?: string | null }) => String(c.name || c.camera);
  const seen = new Map<string, number>();
  for (const c of cams) seen.set(cameraKey(name(c)), (seen.get(cameraKey(name(c))) ?? 0) + 1);
  return new Map(cams.map((c) => [c.camera, (seen.get(cameraKey(name(c))) ?? 0) > 1 && name(c) !== c.camera ? `${name(c)} (${c.camera})` : name(c)]));
}

export const isJpeg = (f: { name: string; mimeType?: string }) => /\.jpe?g$/i.test(f.name) || f.mimeType === 'image/jpeg';

/** What gets sent, and what's left out before sending (not photos, too big). */
export function sortPicked(files: PickedPhoto[], maxFileBytes: number) {
  const send: PickedPhoto[] = [];
  let notPhoto = 0,
    tooBig = 0;
  for (const f of files) {
    if (!isJpeg(f)) notPhoto++;
    else if (f.size > maxFileBytes) tooBig++;
    else send.push(f);
  }
  return { send, notPhoto, tooBig };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** "42 added, 3 already there, 1 not a photo" */
export function summaryText(c: Partial<Counts>): string {
  const parts: string[] = [];
  if (c.added) parts.push(`${c.added.toLocaleString()} added`);
  if (c.already) parts.push(`${c.already.toLocaleString()} already there`);
  if (c.not_photo) parts.push(plural(c.not_photo, 'not a photo', 'not photos'));
  if (c.too_big) parts.push(`${c.too_big.toLocaleString()} too big`);
  if (c.no_date) parts.push(`${c.no_date.toLocaleString()} without a date`);
  if (c.failed) parts.push(`${c.failed.toLocaleString()} didn't upload`);
  return parts.join(', ') || 'Nothing uploaded';
}

// ---------------------------------------------------------------- API (admin only)

const TIMEOUT = 20000;
const FILE_TIMEOUT = 10 * 60_000;

/** Where uploads go and what's needed: for the default storage, or for storage `storage` (Save to). */
export async function getUploadInfo(storage?: number | null): Promise<UploadInfo> {
  const r = await adminRequest('/admin/uploads');
  const url = storage != null ? `${r.url}?storage=${encodeURIComponent(String(storage))}` : r.url;
  return normalizeInfo(await getJson(url, { headers: r.headers, timeoutMs: TIMEOUT }));
}

/**
 * Start a batch. With the warning accepted (its version), the first time for this storage. `storage`: Save to's
 * choice; without it (or on a server with one storage) photos go to the default storage.
 */
export async function beginUpload(camera: string, files: PickedPhoto[], warningVersion?: number, storage?: number | null): Promise<string> {
  const r = await adminRequest('/admin/uploads');
  const body: Record<string, unknown> = { camera, files: files.length, bytes: files.reduce((a, f) => a + f.size, 0) };
  if (warningVersion !== undefined) body.warning = { accept: true, version: warningVersion };
  if (storage != null) body.storage = storage;
  const imp = await postJson(r.url, body, { headers: r.headers, timeoutMs: TIMEOUT });
  if (!imp || typeof imp.id !== 'string') throw new Error('The server answered in a way this app doesn\'t understand. Update the server.');
  return imp.id;
}

export async function finishUpload(id: string): Promise<void> {
  const r = await adminRequest(`/admin/uploads/${encodeURIComponent(id)}/finish`);
  await postJson(r.url, {}, { headers: r.headers, timeoutMs: TIMEOUT });
}

/** Photos asked about per /have call (as the server's own web page does). */
export const HAVE_CHUNK = 1000;

/**
 * Which of these photos the batch's camera has already (the same file name and size): their indexes. Only each
 * photo's name and size are sent, as the server's web page does: never a path or the photo. Null when the server
 * can't say (an older one without /have, or no signal): then every photo is sent, and the server skips the ones it
 * has. Admin access key only, like the rest of uploading (adminRequest refuses a share key before anything is sent).
 */
export async function photosThere(id: string, files: Pick<PickedPhoto, 'name' | 'size'>[]): Promise<Set<number> | null> {
  const there = new Set<number>();
  try {
    const r = await adminRequest(`/admin/uploads/${encodeURIComponent(id)}/have`);
    for (let i = 0; i < files.length; i += HAVE_CHUNK) {
      const part = files.slice(i, i + HAVE_CHUNK);
      const res = await postJson(r.url, { files: part.map((f) => [f.name, f.size]) }, { headers: r.headers, timeoutMs: TIMEOUT });
      if (!res || !Array.isArray(res.have)) return null;
      for (const j of res.have) if (Number.isInteger(j) && j >= 0 && j < part.length) there.add(i + j);
    }
  } catch {
    return null;
  }
  return there;
}

export async function cancelUpload(id: string): Promise<void> {
  const r = await adminRequest(`/admin/imports/${encodeURIComponent(id)}/cancel`);
  await postJson(r.url, {}, { headers: r.headers, timeoutMs: TIMEOUT });
}

const parse = (text: unknown): any => {
  if (typeof text !== 'string') return text && typeof text === 'object' ? text : null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
};

let progressHooked = false;
const progressFns = new Map<string, (share: number) => void>();
async function hookProgress() {
  if (progressHooked) return;
  progressHooked = true;
  await FileTransfer.addListener('progress', (p: any) => {
    const fn = progressFns.get(p?.url);
    if (fn && p.lengthComputable && p.contentLength) fn(Math.min(1, p.bytes / p.contentLength));
  });
}

/**
 * One photo, the file itself as the body. A phone streams it from its own storage (FileTransfer, with progress,
 * nothing read into memory); a browser sends the picked Blob. Resolves to the server's answer; rejects with an
 * HttpError (with the server's own words) for an HTTP error, or an Error when the connection dropped.
 */
export async function sendPhoto(id: string, f: PickedPhoto, onProgress: (share: number) => void = () => {}): Promise<SendResult> {
  const r = await adminRequest(`/admin/uploads/${encodeURIComponent(id)}/files`);
  const url = `${r.url}?name=${encodeURIComponent(f.name)}`;
  const headers = { ...r.headers, 'Content-Type': 'application/octet-stream' };
  await assertSafeToSend(url, headers);
  if (Capacitor.isNativePlatform() && f.path) {
    await hookProgress();
    progressFns.set(url, onProgress);
    try {
      const res = await FileTransfer.uploadFile({ url, path: f.path, method: 'PUT', headers, chunkedMode: false, progress: true,
        connectTimeout: TIMEOUT, readTimeout: FILE_TIMEOUT } as any);
      return parse(res.response) ?? { result: 'failed' };
    } catch (e: any) {
      const d = e?.data ?? e;
      if (typeof d?.httpStatus === 'number' && d.httpStatus >= 400) {
        const body = parse(d.body);
        throw new HttpError(d.httpStatus, typeof body?.detail === 'string' ? body.detail : undefined, body ?? undefined);
      }
      throw new Error(e?.message || 'The connection dropped');
    } finally {
      progressFns.delete(url);
    }
  }
  const blob = f.blob ?? (f.path ? await (await fetch(Capacitor.convertFileSrc(f.path))).blob() : null);
  if (!blob) throw new Error("Couldn't read that photo on this phone");
  if (Capacitor.isNativePlatform()) {
    // a picked photo without a path the native uploader takes: the native HTTP stack, as raw bytes
    const data = await blobBase64(blob);
    const res = await CapacitorHttp.request({ method: 'PUT', url, headers, data, dataType: 'file', connectTimeout: TIMEOUT, readTimeout: FILE_TIMEOUT } as any);
    const body = parse(res.data);
    if (res.status >= 400) throw new HttpError(res.status, typeof body?.detail === 'string' ? body.detail : undefined, body ?? undefined);
    onProgress(1);
    return body ?? { result: 'failed' };
  }
  const res = await fetch(url, { method: 'PUT', headers, body: blob });
  let body: any = null;
  try {
    body = await res.json();
  } catch {
    // not JSON
  }
  if (!res.ok) throw new HttpError(res.status, typeof body?.detail === 'string' ? body.detail : undefined, body ?? undefined);
  onProgress(1);
  return body ?? { result: 'failed' };
}

async function blobBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ---------------------------------------------------------------- a whole batch

export const AT_ONCE = 2;
export const TRIES = 4;

export type RunState = {
  id: string;
  total: number;
  done: number;
  counts: Counts;
  active: { name: string; share: number }[];
  failed: { file: PickedPhoto; why: string }[];
  /** Names of the photos without a date: not saved, and sending them again won't help, so they're never in retryList. */
  undated: string[];
  left: PickedPhoto[];
  fatal: string | null;
  stopped: boolean;
};

export type RunDeps = {
  begin: (camera: string, files: PickedPhoto[], storage?: number | null) => Promise<string>;
  send: (id: string, f: PickedPhoto, onProgress: (share: number) => void) => Promise<SendResult>;
  finish: (id: string) => Promise<void>;
  wait: (ms: number) => Promise<void>;
  /** The indexes of the photos the server has already (photosThere); null: it can't say, send them all. */
  have: (id: string, files: PickedPhoto[]) => Promise<Set<number> | null>;
};

const realDeps: RunDeps = {
  begin: (camera, files, storage) => beginUpload(camera, files, undefined, storage),
  send: sendPhoto,
  finish: finishUpload,
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  have: photosThere,
};

const statusOf = (e: unknown) => (e instanceof HttpError ? e.status : 0);
const words = (e: unknown) => (e instanceof HttpError ? e.detail || `The server said ${e.status}` : e instanceof Error ? e.message : String(e));

/**
 * Send every photo of a batch already begun (id), AT_ONCE at a time, but not those the server has already (asked
 * first: photosThere). A dropped connection: the photo is tried again,
 * up to TRIES times, waiting longer each time. A batch the server closed meanwhile: a new one is begun and the rest
 * go there. Read-only or full storage, or a key that no longer works: everything stops with the server's words.
 * `onChange` gets the state after every change; `stop` (an AbortSignal) stops after the photos being sent.
 */
export async function runUpload(
  id: string,
  camera: string,
  files: PickedPhoto[],
  opts: { skipped?: Partial<Counts>; onChange?: (s: RunState) => void; signal?: AbortSignal; deps?: Partial<RunDeps>; storage?: number | null } = {},
): Promise<RunState> {
  const deps = { ...realDeps, ...opts.deps };
  const s: RunState = {
    id,
    total: files.length,
    done: 0,
    counts: { added: 0, already: 0, not_photo: 0, too_big: 0, failed: 0, ...opts.skipped },
    active: [],
    failed: [],
    undated: [],
    left: [],
    fatal: null,
    stopped: false,
  };
  const changed = () => opts.onChange?.({ ...s, active: [...s.active], counts: { ...s.counts } });
  // the photos the server has already (the same name and size: sent again after a cut-off upload) aren't sent: they
  // count as already there. A server that can't say: all of them are sent, and it skips the ones it has itself
  const all = files;
  const there = opts.signal?.aborted ? null : await deps.have(id, all).catch(() => null);
  if (there?.size) {
    files = all.filter((_, i) => !there.has(i));
    s.done = all.length - files.length;
    s.counts.already += s.done;
    changed();
  }
  const skippedThere = s.done;
  let next = 0;
  // the server closed the batch (no photo for a long while): one new batch for the photos not sent yet, shared by
  // both photos in flight (each finding the old batch closed must not begin one of its own)
  let reopening: { from: string; done: Promise<void> } | null = null;
  const again = (closed: string): Promise<void> => {
    if (s.id !== closed) return Promise.resolve(); // the other photo has begun the new one already
    if (reopening?.from !== closed) {
      // the photos not done yet: this one, the one beside it and the ones not started
      reopening = { from: closed, done: deps.begin(camera, files.slice(s.done - skippedThere), opts.storage).then((id) => void (s.id = id)) };
      reopening.done.catch(() => (reopening = null));
    }
    return reopening.done;
  };
  const stop = () => s.stopped || s.fatal !== null || !!opts.signal?.aborted;

  async function one(f: PickedPhoto) {
    const row = { name: f.name, share: 0 };
    s.active.push(row);
    changed();
    let res: SendResult | null = null,
      err: unknown = null;
    for (let i = 0; i < TRIES && !stop(); i++) {
      const sentTo = s.id;
      try {
        res = await deps.send(sentTo, f, (p) => {
          row.share = p;
          changed();
        });
        err = null;
        break;
      } catch (e) {
        err = e;
        const st = statusOf(e);
        const body = e instanceof HttpError ? e.body : undefined;
        if (st === 409 && body?.finished) {
          try {
            await again(sentTo);
            continue;
          } catch (e2) {
            err = e2;
            // the signal dropped (or the server hiccuped) while starting the new batch: wait and try again
            const st2 = statusOf(e2);
            if (st2 === 0 || st2 >= 500) {
              await deps.wait(1000 * 2 ** i);
              continue;
            }
            s.fatal = words(e2);
            break;
          }
        }
        if (st === 413) {
          res = { result: 'too_big' };
          err = null;
          break;
        }
        if ([401, 403, 404, 409, 507].includes(st)) {
          s.fatal = words(err);
          break;
        }
        if (st >= 400 && st < 500) break; // the server refused this one photo: no point trying again
        await deps.wait(1000 * 2 ** i);
      }
    }
    s.active = s.active.filter((r) => r !== row);
    if (res === null && (s.fatal !== null || opts.signal?.aborted)) {
      s.left.push(f); // not sent: it goes in the "try again" list
    } else {
      s.done++;
      const kind: UploadResult = res && typeof res.result === 'string' && Object.prototype.hasOwnProperty.call(s.counts, res.result) && (res.result as string) !== 'no_date' ? res.result : 'failed';
      const noDate = kind === 'failed' && res?.reason === 'no_date';
      if (noDate) {
        s.counts.no_date = (s.counts.no_date ?? 0) + 1;
        s.undated.push(f.name);
      } else s.counts[kind]++;
      if (kind === 'failed' && !noDate) s.failed.push({ file: f, why: res?.message || (err ? words(err) : '') });
    }
    changed();
  }

  // two photos with the same name (100MEDIA/IMG_0001.JPG and 101MEDIA/IMG_0001.JPG) never go at once: they share
  // one address on the server, its progress and the row on the screen
  const sending = new Map<string, Promise<void>>();
  async function worker() {
    while (next < files.length && !stop()) {
      const f = files[next++];
      while (sending.has(f.name)) await sending.get(f.name);
      const p = one(f);
      sending.set(f.name, p);
      try {
        await p;
      } finally {
        if (sending.get(f.name) === p) sending.delete(f.name);
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, files.length) }, worker));
  s.left.push(...files.slice(next));
  if (opts.signal?.aborted) s.stopped = true;
  if (!s.fatal && !s.stopped) {
    try {
      await deps.finish(s.id);
    } catch {
      // closed already: the counts here stand
    }
  }
  changed();
  return s;
}

/** What to send again after a run: the ones that didn't upload, and the ones never sent. */
export const retryList = (s: RunState) => [...s.failed.map((x) => x.file), ...s.left];

// ---------------------------------------------------------------- a run cut off by the app closing

/**
 * The run in progress, kept on the phone while it lasts (counts and the camera only, never a photo or a path), so a
 * run cut off because the app was closed (swiped away, killed by Android, a flat battery) is told about next time
 * and its open batch on the server is closed. Nothing resumes by itself: the picked photos are gone with the app,
 * and sending the same photos again is safe (the server skips the ones it has).
 */
export type RunMark = { server: string; id: string; camera: string; total: number; done: number; started: number };
const RUN_KEY = 'cheaphunter-upload-run';

/** Remember the run (null: it ended, whatever the outcome). */
export async function markRun(m: RunMark | null): Promise<void> {
  try {
    if (m) await Preferences.set({ key: RUN_KEY, value: JSON.stringify(m) });
    else await Preferences.remove({ key: RUN_KEY });
  } catch {
    // storage unavailable: only the next-time note is lost
  }
}

/**
 * A run for this server that never ended (the app closed during it), taken off the phone: shown once. Its batch is
 * finished on the server (the photos it got are checked like any other; one closed already is fine). A run marked
 * for another server is just dropped.
 */
export async function takeCutOffRun(server: string, deps: Pick<RunDeps, 'finish'> = realDeps): Promise<RunMark | null> {
  let m: RunMark | null = null;
  try {
    const raw = JSON.parse((await Preferences.get({ key: RUN_KEY })).value ?? 'null');
    if (raw && typeof raw.id === 'string' && typeof raw.server === 'string')
      m = {
        server: raw.server,
        id: raw.id,
        camera: str(raw.camera, 100),
        total: Math.max(0, Math.floor(Number(raw.total) || 0)),
        done: Math.max(0, Math.floor(Number(raw.done) || 0)),
        started: Number(raw.started) || 0,
      };
  } catch {
    // unreadable: dropped below
  }
  await markRun(null);
  if (!m || m.server !== server) return null;
  try {
    await deps.finish(m.id);
  } catch {
    // closed already, or no signal: the server closes a quiet batch by itself
  }
  return m;
}
