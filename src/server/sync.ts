/**
 * Settings › Sync photos with storage in the server shell: the server compares its list of photos with what is in
 * your storage (it only lists the storage, never writes to it), says what it found, asks which camera each folder is,
 * and says exactly what Sync now will do before it does it. Everything the server sends is treated as untrusted.
 */
import { getJson, postJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';
import { normalizeSources } from './photos';

export const SYNC_ROUTES = ['GET /web/api/admin/photos/check', 'POST /web/api/admin/photos/check', 'POST /web/api/admin/photos/check/cancel', 'POST /web/api/admin/photos/sync', 'GET /web/api/admin/sources'] as const;

export const NEWCAM = '+new';
const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);
const n = (v: number) => v.toLocaleString('en-US');

export type SyncFolder = { folder: string; name: string; camera: string; files: number; found: number; new: number; changed: number; cameras: Record<string, number> };
export type SyncCamera = { camera: string; name: string; property: string; sdCard: boolean };
export type Check = {
  state: 'idle' | 'running' | 'done' | 'synced' | 'cancelled' | 'failed';
  /** While running: what it is doing, how far. */
  doing: string;
  percent: number | null;
  canStop: boolean;
  canSync: boolean;
  inStorage: number;
  found: number;
  new: number;
  changed: number;
  missing: number;
  checked: number;
  total: number;
  error: string;
  folders: SyncFolder[];
  foldersMore: number;
  cameras: SyncCamera[];
  synced: { removed: number; queued: number; moved: number; camerasRemoved: number };
  /** The place that was (or is being) checked; 0 when the server didn't say. */
  storage: number;
  /** The first of the photos no longer in storage and of the ones whose size changed (paths inside the storage). */
  missingPaths: string[];
  changedPaths: string[];
};

const RUNNING: Record<string, string> = { listing: 'Listing your storage…', comparing: 'Comparing with the server’s list…', thumbnails: 'Making thumbnails ahead…', syncing: 'Syncing…' };

const paths = (v: unknown): string[] => (Array.isArray(v) ? v : []).map((p) => text(p, 500)).filter(Boolean).slice(0, 200);

export function normalizeCheck(raw: unknown): Check {
  const r = obj(raw), s = text(r.state, 20);
  const running = s in RUNNING;
  const state: Check['state'] = running ? 'running' : s === 'done' || s === 'synced' || s === 'cancelled' || s === 'failed' ? s : 'idle';
  const cameras: SyncCamera[] = (Array.isArray(r.cameras) ? r.cameras : [])
    .map(obj)
    .filter((c: Record<string, any>) => text(c.camera))
    .slice(0, 500)
    .map((c: Record<string, any>) => ({ camera: text(c.camera), name: text(c.name) || text(c.camera), property: text(c.property), sdCard: c.sd_card === true }));
  const folders: SyncFolder[] = (Array.isArray(r.folders) ? r.folders : [])
    .map(obj)
    .filter((f: Record<string, any>) => text(f.folder))
    .slice(0, 500)
    .map((f: Record<string, any>) => ({
      folder: text(f.folder),
      name: text(f.name) || text(f.folder),
      camera: text(f.camera) || text(f.folder),
      files: count(f.files),
      found: count(f.found),
      new: count(f.new),
      changed: count(f.changed),
      cameras: Object.fromEntries(Object.entries(obj(f.cameras)).map(([k, v]) => [k, count(v)])),
    }));
  const y = obj(r.sync);
  const pct = typeof r.percent === 'number' && Number.isFinite(r.percent) ? Math.max(0, Math.min(100, Math.round(r.percent))) : null;
  return {
    state,
    doing: running ? RUNNING[s] : '',
    percent: running ? pct : null,
    canStop: s === 'listing' || s === 'comparing' || s === 'thumbnails',
    canSync: state === 'done' && r.can_sync === true,
    inStorage: count(r.in_storage),
    found: count(r.found),
    new: count(r.new),
    changed: count(r.changed),
    missing: count(r.missing),
    checked: count(r.checked),
    total: count(r.total),
    error: text(r.error, 300),
    folders,
    foldersMore: count(r.folders_more),
    cameras,
    synced: { removed: count(y.removed), queued: count(y.queued), moved: count(y.moved), camerasRemoved: Array.isArray(y.cameras_removed) ? y.cameras_removed.length : 0 },
    storage: count(r.storage),
    missingPaths: paths(r.missing_paths),
    changedPaths: paths(r.changed_paths),
  };
}

/** A camera name from a folder name ("north_ridge" → "North Ridge"; the top of the storage → "Main camera"). */
export const folderCamName = (f: string) =>
  f === '/'
    ? 'Main camera'
    : f
        .replace(/_/g, ' ')
        .split(' ')
        .map((w) => (w && w === w.toLowerCase() ? w[0].toUpperCase() + w.slice(1) : w))
        .join(' ');

/** The lines under "Storage checked": what the server found, the number on the right. */
export function found(c: Check): { label: string; value: string }[] {
  return [
    { label: 'Photos in your storage', value: n(c.inStorage) },
    { label: 'Already on the server', value: n(c.found) },
    { label: 'New', value: n(c.new) },
    { label: 'Changed size', value: n(c.changed) },
    { label: 'On the server, no longer in storage', value: n(c.missing) },
  ];
}

export type Effects = { removed: number; queued: number; moved: number; added: string[]; gone: string[] };

/** What Sync now would do with the picks (folder → camera id or NEWCAM) as they are. The server does the same. */
export function syncEffects(c: Check, picks: Record<string, string>): Effects {
  const known = new Set(c.cameras.map((x) => x.camera)), targets = new Set<string>();
  let moved = 0;
  const added: string[] = [];
  for (const f of c.folders) {
    const v = picks[f.folder] || f.camera, cam = v === NEWCAM ? f.folder : v;
    targets.add(cam);
    if (!known.has(cam)) added.push(folderCamName(f.folder));
    for (const [k, m] of Object.entries(f.cameras)) if (k !== cam) moved += m;
  }
  const gone = c.foldersMore ? [] : c.cameras.filter((x) => !targets.has(x.camera) && !x.sdCard).map((x) => x.name);
  return { removed: c.missing, queued: c.new + c.changed, moved, added, gone };
}

export function effectLines(e: Effects): string[] {
  const out: string[] = [];
  if (e.removed) out.push(`${n(e.removed)} ${e.removed === 1 ? 'photo that is' : 'photos that are'} no longer in your storage ${e.removed === 1 ? 'is' : 'are'} removed from the server, with ${e.removed === 1 ? 'its' : 'their'} sightings.`);
  if (e.queued) out.push(`${n(e.queued)} new or changed ${e.queued === 1 ? 'photo is' : 'photos are'} added and checked for animals.`);
  if (e.moved) out.push(`${n(e.moved)} ${e.moved === 1 ? 'photo moves' : 'photos move'} to another camera. Results stay; nothing is checked again.`);
  if (e.added.length) out.push(`New cameras: ${e.added.join(', ')}.`);
  if (e.gone.length) out.push(`Cameras left with no photos are removed: ${e.gone.join(', ')}.`);
  return out;
}

/** The options for one folder's camera: a new camera named like the folder (unless one is), then the cameras by name. */
export function folderChoices(c: Check, f: SyncFolder): { value: string; label: string }[] {
  const props = new Set(c.cameras.map((x) => x.property)).size > 1;
  const cams = [...c.cameras].sort((a, b) => a.name.localeCompare(b.name)).map((x) => ({ value: x.camera, label: props && x.property ? `${x.name} (${x.property})` : x.name }));
  return c.cameras.some((x) => x.camera === f.folder) ? cams : [{ value: NEWCAM, label: `New camera “${folderCamName(f.folder)}”` }, ...cams];
}
/** What each folder's picker starts on. */
export const firstPicks = (c: Check): Record<string, string> => Object.fromEntries(c.folders.map((f) => [f.folder, c.cameras.some((x) => x.camera === f.camera) ? f.camera : NEWCAM]));

/** The storage has none of the photos the server knows: Sync now needs a deliberate yes. */
export const removesAll = (c: Check) => c.missing > 0 && c.found === 0 && c.changed === 0;

export function lastLine(c: Check): string {
  if (c.state === 'synced') {
    const s = c.synced;
    return `Synced: ${n(s.removed)} removed, ${n(s.queued)} added to be checked for animals, ${n(s.moved)} moved to another camera${s.camerasRemoved ? `, ${n(s.camerasRemoved)} ${s.camerasRemoved === 1 ? 'camera' : 'cameras'} with no photos left removed` : ''}.`;
  }
  if (c.state === 'cancelled') return c.checked ? `Stopped. ${n(c.checked)} of ${n(c.total)} photos checked. Nothing was changed.` : 'Stopped. Nothing was changed.';
  if (c.state === 'failed') return `Couldn’t finish: ${c.error || 'it stopped'}${/[.!?]$/.test(c.error) ? '' : '.'} Nothing was changed.`;
  return '';
}

export type SyncPlace = { id: number; name: string; isDefault: boolean };
export type SyncHttp = { getJson: typeof getJson; postJson: typeof postJson };

export function createSyncClient(base: string, http: SyncHttp = { getJson, postJson }) {
  const at = (path: string) => base.replace(/\/+$/, '') + '/web/api/admin/photos' + path;
  const opts = () => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs: 30000 });
  return {
    get: async () => normalizeCheck(await http.getJson(at('/check'), opts())),
    start: async (storage = 0, thumbnails = true) => void (await http.postJson(at('/check'), { ...(storage > 0 ? { storage } : {}), ...(thumbnails ? {} : { prebuild: false }) }, opts())),
    /** The places the server reads now, to pick which one to check: the default (uploads go there) first. */
    places: async (): Promise<SyncPlace[]> =>
      normalizeSources(await http.getJson(`${base.replace(/\/+$/, '')}/web/api/admin/sources`, opts()))
        .storages.filter((s) => s.reading)
        .map((s) => ({ id: s.id, name: s.name, isDefault: s.isDefault }))
        .sort((a, b) => +b.isDefault - +a.isDefault),
    stop: async () => void (await http.postJson(at('/check/cancel'), {}, opts())),
    sync: async (cameras: Record<string, string>, removeAll: boolean) => void (await http.postJson(at('/sync'), { cameras, remove_all: removeAll }, opts())),
  };
}
