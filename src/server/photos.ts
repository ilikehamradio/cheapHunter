/**
 * Settings › Photos & storage in the server shell: where the photos come from (storages), adding a place (a folder on this
 * server, your own server or NAS, bucket storage, a cloud sign-in, a share link), which camera each folder is, the
 * SFTP inbox and SD-card import. The server decides what is offered (its `choices` and each one's fields); this only
 * draws them. Everything the server sends is treated as untrusted: wrong types and junk become safe defaults.
 *
 * Secrets: passwords, keys and links are sent once in a request body, never kept in the browser, never put in an
 * address, and never come back from the server.
 */
import { deleteJson, getJson, postJson, putJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';
import { normalizeTidy, type Tidy } from './tidy';

export const PHOTO_ROUTES = [
  'GET /web/api/admin/sources',
  'POST /web/api/admin/sources/remotes',
  'DELETE /web/api/admin/sources/remotes/{name}',
  'GET /web/api/admin/sources/remotes/{name}',
  'PUT /web/api/admin/sources/remotes/{name}',
  'POST /web/api/admin/sources/sharelink/change',
  'POST /web/api/admin/sources/sharelink/accept',
  'POST /web/api/admin/storages/note/seen',
  'POST /web/api/admin/sources/sftp/hostkey',
  'GET /web/api/admin/sources/plain-warning',
  'POST /web/api/admin/sources/oauth/start',
  'POST /web/api/admin/sources/oauth/finish',
  'POST /web/api/admin/sources/oauth/cancel',
  'POST /web/api/admin/sources/sharelink/check',
  'POST /web/api/admin/sources/sharelink',
  'GET /web/api/admin/sources/browse',
  'POST /web/api/admin/sources/test',
  'POST /web/api/admin/sources/use',
  'POST /web/api/admin/storages',
  'POST /web/api/admin/storages/{sid}/stop',
  'POST /web/api/admin/storages/{sid}/start',
  'POST /web/api/admin/storages/{sid}/default',
  'POST /web/api/admin/storages/{sid}/remove',
  'GET /web/api/admin/folders',
  'POST /web/api/admin/folders',
  'GET /web/api/admin/storage',
  'POST /web/api/admin/storage/use-library',
  'PUT /web/api/admin/sftp',
  'POST /web/api/admin/sftp/password',
  'DELETE /web/api/admin/sftp/password',
  'POST /web/api/admin/sftp/keys',
  'POST /web/api/admin/sftp/keys/remove',
  'PUT /web/api/admin/sdcard',
  'POST /web/api/admin/sdcard/forget',
] as const;

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 300): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
const KEY = /^[a-z][a-z0-9_]{0,39}$/;

// ---------------------------------------------------------------- what the server reads now, and what it offers

export type Storage = { id: number; name: string; where: string; isDefault: boolean; reading: boolean; ok: boolean; error: string; photos: number; writable: boolean; spec: string; /** Server and folder (camera@192.0.2.5 · folder cams), never a secret. */ detail: string; /** The saved connection it reads through, '' for a folder on the server. */ remote: string };
export type Remote = { name: string; label: string; kind: 'link' | 'oauth' | 'form' | 'other'; connected: boolean; current: boolean; problem: string; provider: string; hasPassword: boolean; ownApp: boolean; needsAccept: boolean };
export type Choice = { key: string; kind: 'here' | 'form' | 'oauth'; label: string; blurb: string; group: string };
export type Field = { name: string; label: string; kind: 'text' | 'password' | 'check' | 'select' | 'textarea'; required: boolean; value: string; placeholder: string; help: string; choices: { value: string; label: string }[]; secret: boolean };
export type Provider = { label: string; fields: Field[]; note: string; tip: string; hostkey: boolean; plain: string };
export type Disclaimer = { version: number; title: string; points: string[]; accept: string };
export type Sources = {
  /** While the main storage is a public share link: who can see those photos, and whose responsibility that is. */
  linkReminder: string;
  currentText: string;
  problem: string;
  error: string;
  storages: Storage[];
  remotes: Remote[];
  choices: Choice[];
  groups: string[];
  providers: Record<string, Provider>;
  disclaimer: Disclaimer | null;
  localBase: boolean;
  /** A cloud sign-in was started and is waiting for the pasted address. */
  signInWaiting: string;
  revoke: Record<string, string>;
};

/** A short name for a place: the server's kind ("Folder", "Google Drive") and the end of where it is, never a whole path. */
export function placeName(x: unknown): string {
  const s = obj(x), short = text(s.short, 60), name = text(s.name, 400);
  if (!short) return name.length > 60 ? `…${name.slice(-58)}` : name;
  const rest = (name.startsWith(short) ? name.slice(short.length) : '').trim().replace(/\/+$/, '');
  if (rest.startsWith('(')) return short; // "SFTP (secure file transfer)": what it stands for, not a place
  const tail = rest.split('/').filter(Boolean).slice(-2).join('/');
  return tail ? `${short}: ${rest.split('/').filter(Boolean).length > 2 ? '…/' : ''}${tail}`.slice(0, 80) : short;
}
function storage(x: unknown): Storage | null {
  const s = obj(x);
  if (!count(s.id)) return null;
  return {
    id: s.id,
    name: placeName(s) || `Storage ${s.id}`,
    where: text(s.where, 80),
    isDefault: s.default === true,
    reading: s.enabled !== false,
    ok: s.state === 'ok' || s.state === undefined,
    error: text(s.error, 300),
    photos: count(s.photos),
    writable: s.writable === true,
    spec: text(s.spec, 500),
    detail: s.kind === 'local' || s.kind === 'library' ? '' : text(s.detail, 200),
    remote: /^rclone:([^:]+):/.exec(text(s.spec, 500))?.[1] ?? '',
  };
}
function field(x: unknown): Field | null {
  const f = obj(x), name = text(f.name, 40);
  if (!/^[a-z][a-z0-9_]{0,39}$/i.test(name)) return null;
  const kind = ['password', 'check', 'select', 'textarea'].includes(f.kind) ? f.kind : 'text';
  const choices = arr(f.choices)
    .map((c) => (typeof c === 'string' ? { value: c, label: c } : { value: text(obj(c).value ?? obj(c).key, 80), label: text(obj(c).label, 80) || text(obj(c).value ?? obj(c).key, 80) }))
    .filter((c) => c.value !== '' || c.label !== '')
    .slice(0, 100);
  return {
    name,
    label: text(f.label, 80) || name,
    kind: kind === 'select' && !choices.length ? 'text' : choices.length && kind === 'text' ? 'select' : kind,
    required: f.required === true,
    value: f.kind === 'check' ? (f.default === true ? 'true' : '') : text(f.default, 300),
    placeholder: text(f.placeholder, 120),
    help: text(f.help, 400),
    choices,
    secret: f.secret === true || kind === 'password',
  };
}

export function normalizeSources(raw: unknown): Sources {
  const r = obj(raw), d = obj(r.disclaimer), p = obj(r.providers);
  const providers: Record<string, Provider> = {};
  for (const [k, v] of Object.entries(p)) {
    if (!KEY.test(k)) continue;
    const x = obj(v);
    providers[k] = { label: text(x.label, 80) || k, fields: arr(x.fields).map(field).filter((f): f is Field => !!f).slice(0, 30), note: text(x.note, 500), tip: text(x.tip, 500), hostkey: x.hostkey === true, plain: /^[a-z]{2,8}$/.test(text(x.plain)) ? text(x.plain) : '' };
  }
  const seen = new Set<string>();
  const choices: Choice[] = arr(r.choices)
    .map(obj)
    .filter((c) => KEY.test(text(c.key)) && ['here', 'form', 'oauth'].includes(c.kind) && !seen.has(`${c.kind}:${c.key}`) && seen.add(`${c.kind}:${c.key}`))
    .filter((c) => c.kind !== 'form' || text(c.key) in providers)
    .slice(0, 40)
    .map((c) => ({ key: text(c.key), kind: c.kind, label: text(c.label, 80) || text(c.key), blurb: text(c.blurb, 300), group: text(c.group, 60) }));
  const version = count(d.version), points = arr(d.points).map((x) => text(x, 800)).filter(Boolean).slice(0, 20);
  return {
    currentText: text(r.current_text, 300),
    problem: text(obj(r.source_problem).message, 600) || text(r.source_problem, 600),
    error: text(r.error, 400),
    linkReminder: text(obj(r.share_link).reminder, 400),
    storages: arr(r.storages).map(storage).filter((s): s is Storage => !!s).slice(0, 50),
    remotes: arr(r.remotes)
      .map(obj)
      .filter((x) => NAME.test(text(x.name)))
      .slice(0, 50)
      .map((x) => ({ name: text(x.name), label: text(x.label, 120) || text(x.name), kind: x.edit === 'link' || x.share_link ? 'link' : x.edit === 'oauth' ? 'oauth' : x.edit === 'form' ? 'form' : 'other', connected: x.connected !== false, current: x.current === true, problem: text(obj(x.problem).message, 300) || text(x.problem, 300), needsAccept: x.share_link === true && x.accepted_ok === false, provider: KEY.test(text(x.provider)) ? text(x.provider) : '', hasPassword: x.has_password === true, ownApp: text(x.client_id, 300) !== '' })),
    choices,
    groups: arr(r.groups).map((g) => text(g, 60)).filter(Boolean).slice(0, 12),
    providers,
    disclaimer: version && points.length && text(d.accept) ? { version, title: text(d.title, 120) || 'Read this first', points, accept: text(d.accept, 300) } : null,
    localBase: typeof r.local_base === 'string' && r.local_base !== '',
    signInWaiting: KEY.test(text(obj(r.pending).provider)) ? text(obj(r.pending).provider) : r.pending ? 'yes' : '',
    revoke: Object.fromEntries(Object.entries(obj(r.revoke)).filter(([k, v]) => KEY.test(k) && typeof v === 'string').map(([k, v]) => [k, text(v, 500)])),
  };
}

/** The choices in the server's group order; "A folder on this server" and a share link are added by the page. */
export function choiceGroups(s: Sources): { group: string; choices: Choice[] }[] {
  const order = [...s.groups, ...s.choices.map((c) => c.group).filter((g) => !s.groups.includes(g))];
  return [...new Set(order)].map((group) => ({ group, choices: s.choices.filter((c) => c.group === group) })).filter((g) => g.choices.length);
}
export function storageLine(s: Storage): string {
  if (!s.reading) return 'Not read now';
  if (!s.ok) return s.error || 'Can’t be reached right now';
  return `${s.photos.toLocaleString('en-US')} ${s.photos === 1 ? 'photo' : 'photos'}${s.isDefault ? ' · default storage' : ''}`;
}

/** The values to send for a connection form, or the first thing that's missing. Check boxes go as true/false. */
export function formValues(p: Provider, typed: Record<string, string>, saved: string[] = []): { fields: Record<string, unknown> } | { problem: string } {
  const fields: Record<string, unknown> = {};
  for (const f of p.fields) {
    const v = typed[f.name] ?? '';
    if (f.kind === 'check') fields[f.name] = v === 'true';
    else {
      if (f.required && !v.trim() && !(f.secret && saved.includes(f.name))) return { problem: `Fill in “${f.label}”.` };
      if (v.length > 20000) return { problem: `“${f.label}” is too long.` };
      fields[f.name] = f.secret ? v : v.trim();
    }
  }
  return { fields };
}
/** A saved connection's values for its Change form: never a secret, only which ones are saved. */
export type EditForm = { provider: string; values: Record<string, string>; saved: string[] };
export function normalizeEdit(raw: unknown): EditForm | null {
  const r = obj(raw), provider = text(r.provider);
  if (!KEY.test(provider)) return null;
  const values: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj(r.values)).slice(0, 60)) {
    if (!KEY.test(k)) continue;
    values[k] = v === true ? 'true' : typeof v === 'number' && Number.isFinite(v) ? String(v) : typeof v === 'string' ? v.slice(0, 20000) : '';
  }
  return { provider, values, saved: arr(r.saved).map((x) => text(x)).filter((k) => KEY.test(k)).slice(0, 30) };
}
/** What changing a share link did. */
export type LinkChanged = { linkChanged: boolean; changed: boolean; start: string };
/** The host of an address typed with http:// (sent unencrypted: the server's warning is shown), '' when unreadable, null when it isn't one. */
export function plainHost(typed: Record<string, string>): string | null {
  const v = (typed.url || typed.endpoint || '').trim();
  if (!/^http:\/\//i.test(v)) return null;
  try {
    return new URL(v).hostname;
  } catch {
    return '';
  }
}

// ---------------------------------------------------------------- choosing the folder

export type Listing = { path: string; dirs: string[]; photos: number };
export function normalizeListing(raw: unknown): Listing {
  const r = obj(raw);
  const dirs = arr(r.dirs).filter((d) => typeof d === 'string' && d !== '' && d.length <= 255 && !d.includes('/') && d !== '..' && d !== '.');
  return { path: text(r.path, 1000).replace(/^\/+|\/+$/g, ''), dirs: [...new Set(dirs as string[])].slice(0, 500), photos: count(r.jpgs) };
}
/** The source spec for a folder: of a connection ("rclone:name:path"), or under the server's own photo folder. */
export const specFor = (remote: string, path: string, localBase = ''): string => (remote === 'local' ? `local:${localBase}${path ? `/${path}` : ''}` : `rclone:${remote}:${path}`);

export type Looked = { ok: boolean; error: string; cameras: string[]; more: boolean; wrapper: string; known: number; missing: number; canKeep: number };
export function normalizeTest(raw: unknown): Looked {
  const r = obj(raw), c = obj(r.change), m = obj(c.remap);
  return {
    ok: r.ok === true,
    error: text(r.error, 500),
    cameras: arr(r.camera_list).map((x) => text(obj(x).name, 80) || text(obj(x).id, 80)).filter(Boolean).slice(0, 30),
    more: r.cut === true,
    wrapper: text(obj(r.wrapper).folder, 255),
    known: count(c.processed),
    missing: count(c.missing),
    canKeep: count(m.photos) && !m.clash && !m.reason ? count(m.photos) : 0,
  };
}
export function lookedLine(t: Looked): string {
  if (!t.cameras.length) return 'No photos found in this folder or the folders inside it.';
  return `${t.cameras.length === 1 ? 'Camera found' : `${t.cameras.length} cameras found`}: ${t.cameras.join(', ')}${t.more ? ', and more' : ''}.`;
}

// ---------------------------------------------------------------- a share link

export type LinkLook = { ok: boolean; label: string; host: string; password: boolean; plain: boolean; message: string; service: string };
export function normalizeLink(raw: unknown): LinkLook {
  const r = obj(raw);
  return { ok: r.ok === true, label: text(r.label, 120), host: text(r.host, 253), password: r.password === true, plain: r.plain === true, message: text(r.message, 600), service: text(r.service, 80) };
}

// ---------------------------------------------------------------- folders and cameras

export type FolderRow = { storage: number; folder: string; name: string; photos: number; read: boolean; camera: string; cameraExists: boolean; newName: string; waiting: boolean; top: boolean; joinable: boolean };
export type Folders = { storages: { id: number; name: string; folders: FolderRow[]; more: number; error: string; short: string; topThere: boolean; tidy: Tidy | null }[]; cameras: { id: string; name: string }[]; note: string; waiting: string; fingerprints: { done: number; total: number } | null };
export const NEW_CAMERA = '+new';

export function normalizeFolders(raw: unknown): Folders {
  const r = obj(raw);
  return {
    storages: arr(r.storages)
      .map(obj)
      .filter((s) => count(s.id))
      .slice(0, 50)
      .map((s) => ({
        id: s.id,
        name: placeName(s) || `Storage ${s.id}`,
        more: count(s.folders_more),
        error: text(s.list_error, 300),
        short: text(s.short, 80) || placeName(s) || `Storage ${s.id}`,
        topThere: s.enabled !== false && s.top_there === true,
        tidy: s.enabled === false ? null : normalizeTidy(s.tidy),
        folders: arr(s.folders)
          .map(obj)
          .filter((f) => text(f.folder, 255))
          .slice(0, 500)
          .map((f) => ({ storage: s.id, folder: text(f.folder, 255), name: text(f.name, 255) || text(f.folder, 255), photos: count(f.photos), read: f.read !== false, camera: text(f.camera, 64), cameraExists: f.camera_exists === true, newName: text(f.new_camera_name, 64), waiting: f.waiting === true, top: f.top === true, joinable: f.top !== true && f.read !== false && f.in_storage !== false && f.waiting !== true })),
      })),
    cameras: arr(r.cameras).map(obj).filter((c) => text(c.camera, 64)).slice(0, 500).map((c) => ({ id: text(c.camera, 64), name: text(c.name, 80) || text(c.camera, 64) })),
    note: text(obj(r.default_note).message, 500),
    waiting: r.imports_waiting ? text(obj(r.imports_waiting).problem, 500) || (count(obj(r.imports_waiting).waiting) ? `${count(obj(r.imports_waiting).waiting).toLocaleString('en-US')} imported ${count(obj(r.imports_waiting).waiting) === 1 ? 'photo waits' : 'photos wait'} on this server to be sent to your storage.` : '') : '',
    fingerprints: count(obj(r.fingerprints).total) && obj(r.fingerprints).finished !== true ? { done: Math.min(count(obj(r.fingerprints).done), count(obj(r.fingerprints).total)), total: count(obj(r.fingerprints).total) } : null,
  };
}
export const folderKey = (f: { storage: number; folder: string }) => `${f.storage}|${f.folder}`;
/** What a folder's camera picker starts on: its camera when that exists, else a new camera named after the folder. */
export const firstCamera = (f: FolderRow): string => (f.cameraExists && f.camera ? f.camera : NEW_CAMERA);
/** Only the rows that changed, as the server wants them. */
export function folderPicks(o: Folders, picks: Record<string, { read: boolean; camera: string; name?: string }>): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  for (const f of o.storages.flatMap((s) => s.folders)) {
    const p = picks[folderKey(f)];
    const own = p?.camera === NEW_CAMERA ? text(p.name, 64) : ''; // a new camera's own name, when one was typed
    if (!p || (p.read === f.read && p.camera === firstCamera(f) && !(own && p.read && own !== (f.newName || f.name)) && !(f.waiting && p.read))) continue;
    const row: Record<string, unknown> = { storage: f.storage, folder: f.folder, read: p.read };
    if (p.camera === NEW_CAMERA) row.new_name = own || f.newName || f.name;
    else if (o.cameras.some((c) => c.id === p.camera)) row.camera = p.camera;
    out.push(row);
  }
  return out;
}

// ---------------------------------------------------------------- kept on this server, the SFTP inbox, SD cards

/** The drive photos are kept on: an external one when it's set up, else the server's own disk. */
export type Drive = { present: boolean; label: string; fs: string; free: number; total: number; low: boolean; ownLow: boolean; keepNote: string; /** Photos really are on this server's disk (the note is a warning), not only what would happen if. */ keepRisk: boolean; keepHowto: string; model: string; pi: boolean };
export const DRIVE_FORMATS = [
  { value: 'exfat', label: 'exFAT (most USB drives)' },
  { value: 'vfat', label: 'FAT32 (small or older sticks)' },
  { value: 'ntfs3', label: 'NTFS (many Windows hard drives)' },
  { value: 'ext4', label: 'ext4 (formatted on Linux)' },
] as const;
/** The lines for the server's .env file (or the stack's environment) that make it use a drive named CHFPHOTOS. */
export const driveLines = (fs: string): string[] => {
  const f = DRIVE_FORMATS.some((x) => x.value === fs) ? fs : 'exfat';
  return ['DRIVE=photo-drive', `DRIVE_FS=${f}`, ...(f === 'ext4' ? ['DRIVE_OPTIONS=noatime'] : [])];
};
export type Keeping = {
  usesLibrary: boolean;
  drive: Drive;
  health: string;
  healthOk: boolean;
  free: number;
  sftp: { enabled: boolean; running: boolean; port: number; user: string; hasPassword: boolean; keys: { fingerprint: string; label: string }[]; fingerprint: string; warning: string; error: string; readwrite: boolean };
  sd: { enabled: boolean; supported: boolean; reason: string; cards: { key: string; label: string }[] };
};
export function normalizeKeeping(raw: unknown): Keeping {
  const r = obj(raw), d = obj(r.drive), f = obj(r.sftp), s = obj(r.sd), hw = obj(r.hardware), size = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
  return {
    usesLibrary: d.uses_library === true,
    drive: {
      present: d.present === true,
      label: text(d.label, 60),
      fs: text(d.fs, 20),
      free: size(d.free_bytes),
      total: size(d.total_bytes),
      low: d.low_space === true,
      ownLow: d.where_low_space === true,
      keepNote: text(d.keeping_text, 300),
      keepRisk: text(d.keeping_text) !== '' && d.photos_here !== false,
      keepHowto: /^[a-z0-9-]{1,80}$/.test(text(d.keeping_howto)) ? text(d.keeping_howto) : '',
      model: text(hw.model, 80),
      pi: hw.is_pi === true,
    },
    health: text(d.health_text, 200),
    healthOk: d.health === 'ok' || d.health === undefined,
    free: typeof d.where_free_bytes === 'number' && d.where_free_bytes > 0 ? d.where_free_bytes : 0,
    sftp: {
      enabled: f.enabled === true,
      running: f.running === true,
      port: count(f.port) && f.port < 65536 ? f.port : 0,
      user: text(f.user, 40),
      hasPassword: f.has_password === true,
      keys: arr(f.keys).map(obj).filter((k) => text(k.fingerprint, 200)).slice(0, 30).map((k) => ({ fingerprint: text(k.fingerprint, 200), label: text(k.comment ?? k.label, 80) || text(k.type, 40) || 'Key' })),
      fingerprint: text(f.fingerprint, 200),
      warning: text(f.warning, 500),
      error: text(f.error, 300),
      readwrite: f.mode === 'readwrite',
    },
    sd: { enabled: s.enabled === true, supported: s.supported === true, reason: text(s.reason, 400), cards: arr(s.cards).map(obj).filter((c) => text(c.card_key ?? c.key, 120)).slice(0, 30).map((c) => ({ key: text(c.card_key ?? c.key, 120), label: text(c.label ?? c.camera ?? c.name, 80) || 'A card' })) },
  };
}
export const gb = (bytes: number): string => (bytes >= 1e12 ? `${(bytes / 1e12).toFixed(1).replace(/\.0$/, '')} TB` : bytes >= 1e9 ? `${(bytes / 1e9).toFixed(bytes >= 1e10 ? 0 : 1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);

// ---------------------------------------------------------------- the calls

export type PhotosHttp = { getJson: typeof getJson; postJson: typeof postJson; putJson: typeof putJson; deleteJson: typeof deleteJson };

export function createPhotosClient(base: string, http: PhotosHttp = { getJson, postJson, putJson, deleteJson }) {
  const at = (path: string) => base.replace(/\/+$/, '') + '/web/api/admin' + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  const SLOW = 300000;
  const enc = encodeURIComponent;
  return {
    sources: async () => normalizeSources(await http.getJson(at('/sources'), opts())),
    /** The server's own photo folder path, for a "local:" spec (not shown). */
    localBase: async () => text(obj(await http.getJson(at('/sources'), opts())).local_base, 400),
    folders: async (fresh = false) => normalizeFolders(await http.getJson(at(`/folders${fresh ? '?fresh=1' : ''}`), opts(SLOW))),
    saveFolders: async (folders: Record<string, unknown>[]) => normalizeFolders(obj(await http.postJson(at('/folders'), { folders }, opts(SLOW))).overview),
    keeping: async () => normalizeKeeping(await http.getJson(at('/storage'), opts())),
    keepHere: async () => void (await http.postJson(at('/storage/use-library'), {}, opts(60000))),
    // storages
    storageDo: async (id: number, what: 'stop' | 'start' | 'default') => void (await http.postJson(at(`/storages/${id}/${what}`), {}, opts(60000))),
    removeStorage: async (id: number, photos: 'keep' | 'remove') => void (await http.postJson(at(`/storages/${id}/remove`), { photos }, opts(SLOW))),
    addStorage: async (source: string) => void (await http.postJson(at('/storages'), { source }, opts(120000))),
    useSource: async (source: string, remap: boolean) => void (await http.postJson(at('/sources/use'), { source, remap }, opts(SLOW))),
    // connections
    hostKey: async (host: string, port: string) => {
      const r = obj(await http.postJson(at('/sources/sftp/hostkey'), { host, port: port || '22' }, opts(60000)));
      return { host: text(r.host, 253), port: count(r.port), fingerprint: text(r.fingerprint, 200), type: text(r.key_type, 40) };
    },
    plainWarning: async (kind: string, host: string) => text(obj(await http.getJson(at(`/sources/plain-warning?kind=${enc(kind)}&host=${enc(host)}`), opts())).warning, 800),
    connect: async (provider: string, fields: Record<string, unknown>) => {
      const r = obj(await http.postJson(at('/sources/remotes'), { provider, fields }, opts(SLOW)));
      return { name: text(r.name, 64), start: text(r.start, 1000) };
    },
    removeConnection: async (name: string) => void (await http.deleteJson(at(`/sources/remotes/${enc(name)}`), opts(60000))),
    // cloud sign-in: the server makes the address of the service's own sign-in page; this page never opens it by itself
    signInStart: async (provider: string, own: { id: string; secret: string } = { id: '', secret: '' }, replace = '') => text(obj(await http.postJson(at('/sources/oauth/start'), { provider, client_id: own.id.trim().slice(0, 300), client_secret: own.secret.slice(0, 300), replace }, opts(60000))).auth_url, 4000),
    signInFinish: async (url: string) => {
      const r = obj(await http.postJson(at('/sources/oauth/finish'), { url }, opts(120000)));
      return { name: text(r.name, 64), changed: r.changed === true };
    },
    // change a saved connection: tested by the server before it's kept
    editForm: async (name: string) => normalizeEdit(await http.getJson(at(`/sources/remotes/${enc(name)}`), opts())),
    saveConnection: async (name: string, provider: string, fields: Record<string, unknown>, clear: string[]) => void (await http.putJson(at(`/sources/remotes/${enc(name)}`), { provider, fields, clear }, opts(SLOW))),
    linkChange: async (name: string, url: string, password: string, version: number, accept: boolean, plainOk: boolean): Promise<LinkChanged> => {
      const r = obj(await http.postJson(at('/sources/sharelink/change'), { name, url, password, accept, disclaimer_version: version, plain_ok: plainOk }, opts(SLOW)));
      return { linkChanged: r.link_changed === true, changed: r.changed === true, start: text(r.start, 1000) };
    },
    signInCancel: async () => void (await http.postJson(at('/sources/oauth/cancel'), {}, opts())),
    // a share link
    linkCheck: async (url: string) => normalizeLink(await http.postJson(at('/sources/sharelink/check'), { url }, opts())),
    /** The warning about public links read and accepted again: a paused share link is read again. */
    linkAccept: async (name: string, version: number) => void (await http.postJson(at('/sources/sharelink/accept'), { name, accept: true, disclaimer_version: version }, opts(60000))),
    /** "The place uploads go to changed": read. */
    noteSeen: async () => void (await http.postJson(at('/storages/note/seen'), {}, opts())),
    linkAdd: async (url: string, password: string, version: number, plainOk: boolean) => {
      const r = obj(await http.postJson(at('/sources/sharelink'), { url, password, accept: true, disclaimer_version: version, plain_ok: plainOk }, opts(SLOW)));
      return { name: text(r.name, 64), start: text(r.start, 1000) };
    },
    // the folder
    browse: async (remote: string, path: string) => normalizeListing(await http.getJson(at(`/sources/browse?remote=${enc(remote)}&path=${enc(path)}`), opts(120000))),
    look: async (source: string) => normalizeTest(await http.postJson(at('/sources/test'), { source }, opts(SLOW))),
    // the SFTP inbox and SD cards
    // turned on for the first time, the server makes a password and says it once, here
    sftp: async (body: { enabled?: boolean; mode?: 'upload' | 'readwrite' }) => text(obj(await http.putJson(at('/sftp'), body, opts(60000))).password, 200),
    /** A new inbox password: shown once by the page, never stored. */
    sftpPassword: async () => text(obj(await http.postJson(at('/sftp/password'), {}, opts())).password, 200),
    sftpNoPassword: async () => void (await http.deleteJson(at('/sftp/password'), opts())),
    sftpAddKey: async (key: string) => void (await http.postJson(at('/sftp/keys'), { key }, opts())),
    sftpRemoveKey: async (fingerprint: string) => void (await http.postJson(at('/sftp/keys/remove'), { fingerprint }, opts())),
    sd: async (enabled: boolean) => void (await http.putJson(at('/sdcard'), { enabled }, opts(60000))),
    sdForget: async (key: string) => void (await http.postJson(at('/sdcard/forget'), { card_key: key }, opts())),
  };
}
