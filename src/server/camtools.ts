/**
 * Cameras & properties, the tools around a camera, in the new pages: which cameras watch the same spot (worked out
 * from the map, on its own, or a group picked by hand), files that are exact copies of photos already counted (the
 * list, then deleting them a few at a time), and the things the owner said are not animals (stumps, salt blocks),
 * remembered by camera. Owner only. Everything the server sends is cleaned here.
 */
import { COOKIE_SESSION, authHeaders } from '../lib/chf/transport';
import { normalizeSame, type SameOffer } from '../lib/sameThing';
import { deleteJson, getJson, postJson, putJson } from '../lib/platform/http';

/** Every server route these tools call (the server's contract test mirrors it). */
export const CAMTOOLS_ROUTES = [
  'GET /api/v1/camera-views',
  'PUT /api/v1/cameras/{camera}/view',
  'GET /api/v1/status',
  'GET /web/api/admin/copies',
  'POST /web/api/admin/copies/delete',
  'GET /web/api/photos/{pid}/thumb',
  'GET /web/api/photos/{pid}',
  'GET /api/v1/objects',
  'POST /api/v1/objects/offer',
  'POST /api/v1/objects/{object_id}/clear',
  'DELETE /api/v1/objects/cleared/{batch}',
  'DELETE /api/v1/objects/{object_id}',
  'POST /api/v1/objects/camera/{camera}/moved',
  'GET /web/api/teach/crop/{det_id}',
  'POST /api/v1/status/fixes-to-check/seen',
  'POST /api/v1/status/odd-times/seen',
] as const;

const obj = (x: unknown): Record<string, any> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, any>) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown, max = 300): string => (typeof x === 'string' ? x.slice(0, max) : '');
const count = (x: unknown): number => (typeof x === 'number' && Number.isInteger(x) && x > 0 ? x : 0);
const camId = (x: unknown): string => (typeof x === 'string' && x && x.length <= 200 ? x : '');
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- the same spot

export type ViewChoice = 'auto' | 'own' | 'same';
export type Views = {
  /** Camera id -> how it is set, and the cameras it counts as one with now. */
  cameras: Record<string, { view: ViewChoice; mates: string[]; placed: boolean }>;
  /** Each group in the server's words ("Creek and Ridge watch the same spot"). */
  lines: string[];
};
export function normalizeViews(raw: unknown): Views {
  const r = obj(raw);
  const groups = arr(r.groups).map((g) => ({ cameras: arr(obj(g).cameras).map(camId).filter(Boolean), text: text(obj(g).text, 400) }));
  const cameras: Views['cameras'] = {};
  for (const [id, v] of Object.entries(obj(r.cameras))) {
    if (!camId(id)) continue;
    const c = obj(v), g = Number.isInteger(c.group) ? groups[c.group as number] : undefined;
    cameras[id] = { view: c.view === 'own' ? 'own' : c.view === 'hand' ? 'same' : 'auto', mates: (g?.cameras ?? []).filter((x) => x !== id), placed: c.placed === true };
  }
  return { cameras, lines: groups.filter((g) => g.cameras.length > 1 && g.text).map((g) => g.text) };
}
/** What "Same spot as" shows first for a camera. */
export const viewOf = (v: Views | null, id: string): { view: ViewChoice; mates: string[] } => {
  const c = v?.cameras[id];
  return { view: c?.view ?? 'auto', mates: c?.view === 'same' ? [...c.mates] : [] };
};
/** The PUT body when the choice changed, null when it didn't, or what's missing. Only cameras that exist are sent. */
export function viewBody(v: Views | null, id: string, now: { view: ViewChoice; mates: string[] }, known: string[]): { body: Record<string, unknown> | null } | { problem: string } {
  const was = viewOf(v, id), mates = [...new Set(now.mates)].filter((m) => m !== id && known.includes(m)).sort();
  if (now.view === 'same' && !mates.length) return { problem: 'Check at least one camera that watches the same spot, or pick another choice.' };
  if (now.view === was.view && (now.view !== 'same' || JSON.stringify(mates) === JSON.stringify([...was.mates].sort()))) return { body: null };
  return { body: now.view === 'same' ? { view: 'same', with: mates } : { view: now.view } };
}

// ---------------------------------------------------------------- copies

/** Camera id -> how many of its files are copies, and whether the server can delete them. */
export function normalizeCopyCounts(raw: unknown): Record<string, { copies: number; deletable: boolean }> {
  const out: Record<string, { copies: number; deletable: boolean }> = {};
  for (const x of arr(obj(raw).cameras).map(obj)) if (camId(x.camera) && count(x.copies)) out[x.camera] = { copies: count(x.copies), deletable: x.copies_deletable === true };
  return out;
}

/** Camera id -> how many photos the server has from it, and the newest one's time ('' when none). */
export function normalizeSeen(raw: unknown): Record<string, { photos: number; last: string }> {
  const out: Record<string, { photos: number; last: string }> = {};
  for (const x of arr(obj(raw).cameras).map(obj))
    if (camId(x.camera)) out[x.camera] = { photos: count(x.photos), last: typeof x.last_photo === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(x.last_photo) ? x.last_photo : '' };
  return out;
}

export type Warning = { version: number; title: string; points: string[]; accept: string };
export type Copy = { id: number; name: string; when: string; keptId: number; keptName: string };
export type Copies = {
  items: Copy[];
  more: number;
  total: number;
  waiting: string[];
  readOnly: { message: string; files: string[] }[];
  stays: { path: string; reason: string }[];
  /** The write warning to accept first, when this storage hasn't been written to before. */
  warning: Warning | null;
};
const when = (ts: unknown): string => {
  const d = new Date(`${text(ts, 40)}Z`);
  return Number.isNaN(+d) ? '' : d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC' });
};
export function normalizeWarning(raw: unknown): Warning | null {
  const w = obj(raw), points = arr(w.points).map((p) => text(p, 800)).filter(Boolean).slice(0, 20);
  return count(w.version) && points.length ? { version: w.version, title: text(w.title, 200) || 'Read this first', points, accept: text(w.accept, 300) || 'I’ve read this' } : null;
}
export function normalizeCopies(raw: unknown): Copies {
  const r = obj(raw);
  const items = arr(r.items)
    .map(obj)
    .filter((x) => count(x.id) && count(obj(x.kept).id) && text(x.name))
    .slice(0, 200)
    .map((x) => ({ id: x.id as number, name: text(x.name, 255), when: when(x.ts), keptId: obj(x.kept).id as number, keptName: text(obj(x.kept).name, 255) || 'the other copy' }));
  return {
    items,
    more: count(r.more),
    total: Math.max(count(r.total), items.length),
    waiting: arr(r.waiting).map((w) => text(w, 500)).filter(Boolean).slice(0, 10),
    readOnly: arr(r.read_only).map(obj).map((x) => ({ message: text(x.message, 500), files: arr(x.files).map((f) => text(f, 500)).filter(Boolean).slice(0, 200) })).filter((x) => x.message),
    stays: arr(r.stays).map(obj).map((x) => ({ path: text(x.path, 500), reason: text(x.reason, 500) })).filter((x) => x.path).slice(0, 200),
    warning: normalizeWarning(r.warning),
  };
}
export type Deleted = { gone: number; skipped: { name: string; reason: string }[]; problem: string };
export function normalizeDeleted(raw: unknown): Deleted {
  const r = obj(raw);
  return { gone: arr(r.deleted).length, skipped: arr(r.skipped).map(obj).map((x) => ({ name: text(x.name, 255) || 'A file', reason: text(x.reason, 500) })), problem: text(r.problem, 500) };
}
export const AT_ONCE = 5;

// ---------------------------------------------------------------- things that aren't animals

export type Thing = { id: number; det: number; night: boolean; seen: string; ended: boolean; more: number; leftOut: number };
export type ThingCamera = { camera: string; name: string; things: Thing[]; canMove: boolean };
const day = (ts: unknown): string => {
  const d = new Date(`${text(ts, 40)}Z`);
  return Number.isNaN(+d) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
};
export function normalizeThings(raw: unknown): ThingCamera[] {
  return arr(obj(raw).cameras)
    .map(obj)
    .filter((c) => camId(c.camera))
    .slice(0, 500)
    .map((c) => {
      const things = arr(c.objects)
        .map(obj)
        .filter((o) => count(o.object_id))
        .slice(0, 200)
        .map((o) => {
          const a = day(o.since), b = day(o.last);
          return { id: o.object_id as number, det: count(o.det_id), night: o.night === true, seen: a && b && a !== b ? `${a} to ${b}` : a || b, ended: !!o.ended_at, more: count(o.more), leftOut: count(o.left_out) + count(o.marked) };
        });
      return { camera: c.camera as string, name: text(c.name, 80) || (c.camera as string), things, canMove: things.some((t) => !t.ended) };
    })
    .filter((c) => c.things.length);
}

// ---------------------------------------------------------------- the two notices

export type Notices = { fixes: { note: string; photos: { id: number; path: string }[] } | null; odd: string };
export function normalizeNotices(raw: unknown): Notices {
  const r = obj(raw), f = obj(r.fixes_to_check);
  const photos = arr(f.list).map(obj).filter((x) => count(x.photo_id)).slice(0, 500).map((x) => ({ id: x.photo_id as number, path: text(x.path, 500) }));
  return { fixes: text(f.note, 600) && photos.length ? { note: text(f.note, 600), photos } : null, odd: text(obj(r.odd_times).note, 600) };
}

export function createCamToolsClient(base: string, http = { getJson, postJson, putJson, deleteJson }) {
  const at = (path: string) => base.replace(/\/+$/, '') + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  const enc = encodeURIComponent;
  return {
    views: async () => normalizeViews(await http.getJson(at('/api/v1/camera-views'), opts())),
    saveView: async (camera: string, body: Record<string, unknown>) => normalizeViews(await http.putJson(at(`/api/v1/cameras/${enc(camera)}/view`), body, opts(60000))),
    status: async () => {
      const s = await http.getJson(at('/api/v1/status'), opts());
      return { copies: normalizeCopyCounts(s), seen: normalizeSeen(s), notices: normalizeNotices(s) };
    },
    copies: async (camera: string) => normalizeCopies(await http.getJson(at(`/web/api/admin/copies?camera=${enc(camera)}`), opts(120000))),
    deleteCopies: async (ids: number[], warning: Warning | null) => normalizeDeleted(await http.postJson(at('/web/api/admin/copies/delete'), { ids, warning: warning ? { accept: true, version: warning.version } : null }, opts(900000))),
    thumbUrl: (photo: number) => at(`/web/api/photos/${photo}/thumb`),
    photoUrl: (photo: number) => at(`/web/api/photos/${photo}`),
    things: async () => normalizeThings(await http.getJson(at('/api/v1/objects'), opts())),
    offer: async (thing: number): Promise<SameOffer | null> => normalizeSame(await http.postJson(at('/api/v1/objects/offer'), { object_id: thing }, opts(60000))),
    removeThing: async (thing: number) => void (await http.deleteJson(at(`/api/v1/objects/${thing}`), opts())),
    cameraMoved: async (camera: string) => void (await http.postJson(at(`/api/v1/objects/camera/${enc(camera)}/moved`), {}, opts())),
    cropUrl: (det: number) => at(`/web/api/teach/crop/${det}?view=small`),
    /** The whole photo, that thing outlined. */
    wholeUrl: (det: number) => at(`/web/api/teach/crop/${det}?view=photo`),
    fixesSeen: async (ids: number[]) => normalizeNotices({ fixes_to_check: obj(await http.postJson(at('/api/v1/status/fixes-to-check/seen'), { photo_ids: ids }, opts())).fixes_to_check }).fixes,
    oddSeen: async () => void (await http.postJson(at('/api/v1/status/odd-times/seen'), {}, opts())),
  };
}
