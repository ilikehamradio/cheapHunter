/**
 * Settings › Detection models › Species model and re-check, in the new pages: which species model labels new photos,
 * installing your own (a classifier.json made with the export tools; it stays on this server), relabeling photos that
 * another model labeled, and the re-check that runs after the model changed (how far along, pause, which photos, what
 * changed, undo). Owner only. The file's contents are sent once and never kept or shown by the page.
 */
import { COOKIE_SESSION, authHeaders } from '../lib/chf/transport';
import { getJson, postJson, putJson } from '../lib/platform/http';

/** Every server route this screen calls (the server's contract test mirrors it). */
export const SPECIES_ROUTES = [
  'GET /web/api/admin/models',
  'POST /web/api/admin/models/classifier',
  'POST /web/api/admin/models/relabel',
  'GET /api/v1/recheck',
  'GET /api/v1/recheck/estimate',
  'POST /api/v1/recheck/pause',
  'POST /api/v1/recheck/resume',
  'GET /api/v1/recheck/changes',
  'POST /api/v1/recheck/undo',
  'POST /api/v1/recheck/notice/dismiss',
  'PUT /web/api/admin/settings',
  'GET /web/api/teach/crop/{det_id}',
] as const;

const obj = (x: unknown): Record<string, any> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, any>) : {});
const arr = (x: unknown): unknown[] => (Array.isArray(x) ? x : []);
const text = (x: unknown, max = 300): string => (typeof x === 'string' ? x.slice(0, max) : '');
const count = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);
const n = (x: number) => x.toLocaleString('en-US');
const s = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;

export const MAX_MODEL_BYTES = 8 * 1024 ** 2;

export type Labels = {
  /** What labels new photos, in words. */
  inUse: string;
  /** A file is in the models folder but isn't in use (it couldn't be loaded). */
  idle: string;
  relabeling: boolean;
  /** Photos labeled by a species model this server doesn't have, when the owner hasn't decided yet. */
  otherPhotos: number;
};
export function normalizeLabels(raw: unknown): Labels {
  const L = obj(obj(raw).labels), head = text(L.head, 80), base = head.split('+')[0];
  const own = base === 'custom' || (L.own_model === true && !base);
  const idle = L.own_model === true && base === 'starter';
  const err = text(L.own_model_error, 300);
  return {
    inUse: `${own ? 'Your own model' : 'The built-in species list'}${head.endsWith('+trained') ? ', plus what you taught it in Teach' : ''}`,
    idle: idle ? `There’s a species model file on this server, but it isn’t in use, so new photos are labeled with the built-in list${err ? ` (it couldn’t be loaded: ${err})` : ''}. Install it again below to check it.` : '',
    relabeling: L.relabel_pending === true,
    otherPhotos: L.classified === true && L.relabel_chosen !== true ? count(obj(L.other_model).photos) : 0,
  };
}

/** Why a chosen file can't be a species model, or '' when it can be sent. */
export function modelFileProblem(f: { name: string; size: number } | null | undefined): string {
  if (!f) return 'Choose the classifier.json file first.';
  if (!/\.json$/i.test(f.name)) return 'That isn’t a species model: the file is named classifier.json.';
  if (!f.size) return 'That file is empty.';
  if (f.size > MAX_MODEL_BYTES) return 'That file is too large for a species model.';
  return '';
}

export function minutes(m: unknown): string {
  if (typeof m !== 'number' || !Number.isFinite(m) || m < 0) return '';
  return m < 2 ? 'a minute or two' : m < 90 ? `about ${Math.round(m)} minutes` : `about ${(m / 60).toFixed(1).replace(/\.0$/, '')} hours`;
}

export type Run = { job: string; when: string; animals: number; photos: number; undone: boolean };
export type Recheck = {
  notice: { name: string; from: string } | null;
  job: { title: string; percent: number; line: string; paused: boolean; expert: boolean } | null;
  /** The threshold in percent, one of BELOW. */
  below: number;
  runs: Run[];
};
export const BELOW = [40, 50, 60, 70, 80, 90, 100] as const;
export const belowLabel = (v: number) => (v === 100 ? 'Every photo' : `Less than ${v}% sure`);

export function normalizeRecheck(raw: unknown): Recheck {
  const r = obj(raw), j = r.job && typeof r.job === 'object' ? obj(r.job) : null, nt = r.notice && typeof r.notice === 'object' ? obj(r.notice) : null;
  const pct = Math.round((typeof r.below === 'number' && r.below > 0 && r.below <= 1 ? r.below : 0.6) * 100);
  const below = BELOW.reduce((a, b) => (Math.abs(b - pct) < Math.abs(a - pct) ? b : a), 60 as number);
  let job: Recheck['job'] = null;
  if (j) {
    const total = Math.max(count(j.total), 1), done = Math.min(count(j.done), total), paused = j.paused === true;
    const what = j.embed === true ? (j.phase === 'owner' ? 'Reading the photos you labeled with the new model first' : 'Checking older photos with the new model') : 'Checking your photos again';
    const left = paused ? '' : minutes(j.minutes_left);
    job = {
      title: paused ? `Paused: ${what}` : `${what}…`,
      percent: Math.min(100, Math.floor((done * 100) / total)),
      line: [`${n(done)} of ${s(count(j.total), 'animal')}${count(j.photos_total) ? ` in ${s(count(j.photos_total), 'photo')}` : ''}`, count(j.changed) ? `${n(count(j.changed))} changed so far` : '', left ? `${left} left` : '', count(j.failed) ? `${s(count(j.failed), 'photo')} couldn’t be read` : ''].filter(Boolean).join(' · '),
      paused,
      expert: j.embed === true,
    };
  }
  const runs = arr(r.runs)
    .map(obj)
    .filter((x) => /^[\w.:-]{1,80}$/.test(text(x.job, 81)) && count(x.boxes))
    .slice(0, 50)
    .map((x) => ({ job: text(x.job, 80), when: text(x.at, 40).replace('T', ' ').slice(0, 16), animals: count(x.boxes), photos: count(x.photos), undone: x.undone === true }));
  return { notice: nt && text(nt.name) ? { name: text(nt.name, 80), from: text(nt.from_name, 80) || 'the old model' } : null, job, below, runs };
}
export const runLine = (r: Run) => `${s(r.animals, 'animal')} in ${s(r.photos, 'photo')} got a new label${r.undone ? ' (undone)' : ''}`;

export function estimateLine(raw: unknown): string {
  const c = obj(raw);
  if (!count(c.boxes)) return 'No photos left to check at this setting.';
  const m = minutes(c.minutes);
  return `This would read ${s(count(c.photos), 'photo')} (${s(count(c.boxes), 'animal')})${m ? `, ${m} on a typical home server` : ''}.`;
}

const NAMES: Record<string, string> = { buck: 'Buck', doe: 'Doe', fawn: 'Fawn', deer: 'Deer', turkey: 'Turkey', bear: 'Black bear', coyote: 'Coyote', raccoon: 'Raccoon', rabbit: 'Rabbit', bird: 'Bird', squirrel: 'Squirrel', opossum: 'Opossum', fox: 'Fox', bobcat: 'Bobcat', hog: 'Feral hog', skunk: 'Skunk', armadillo: 'Armadillo', dog: 'Dog', cat: 'Cat', elk: 'Elk', other: 'Other animal', animal: 'Animal', none: 'Not an animal' };
const nm = (k: unknown) => NAMES[text(k, 40)] ?? (/^[a-z_]{1,40}$/.test(text(k, 41)) ? text(k).replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : '?');
const sure = (p: unknown) => (typeof p === 'number' && p >= 0 && p <= 1 ? ` (${Math.round(p * 100)}% sure)` : '');

export type Change = { det: number; was: string; now: string; note: string };
export function normalizeChanges(raw: unknown): { items: Change[]; total: number } {
  const r = obj(raw);
  const items = arr(r.items)
    .map(obj)
    .filter((x) => Number.isInteger(x.det_id) && x.det_id > 0)
    .slice(0, 100)
    .map((x) => ({ det: x.det_id as number, was: `${nm(x.old)}${sure(x.old_prob)}`, now: `${nm(x.new)}${sure(x.new_prob)}`, note: x.owner === true ? 'You fixed it since' : x.now && x.now !== x.new ? `Now ${nm(x.now)}` : '' }));
  return { items, total: Math.max(count(r.total), items.length) };
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export function createSpeciesClient(base: string, http = { getJson, postJson, putJson }, doFetch: Fetch = (...a) => fetch(...a)) {
  const at = (path: string) => base.replace(/\/+$/, '') + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  return {
    labels: async () => normalizeLabels(await http.getJson(at('/web/api/admin/models'), opts())),
    /** Send the chosen file as it is; answers what labels photos now, or throws the server's reason in plain words. */
    install: async (file: Blob): Promise<Labels> => {
      const r = await doFetch(at('/web/api/admin/models/classifier'), { method: 'POST', credentials: 'same-origin', headers: { ...authHeaders(COOKIE_SESSION), 'Content-Type': 'application/json' }, body: file });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) {
        const d = text(obj(body).detail, 400);
        throw new Error(d ? `Not installed: ${d}${/[.!?]$/.test(d) ? '' : '.'}` : r.status === 413 ? 'Not installed: that file is too large for a species model.' : 'Not installed. Try again in a minute.');
      }
      return normalizeLabels(body);
    },
    relabel: async () => normalizeLabels(await http.postJson(at('/web/api/admin/models/relabel'), {}, opts())),
    recheck: async () => normalizeRecheck(await http.getJson(at('/api/v1/recheck'), opts())),
    estimate: async (below: number) => estimateLine(await http.getJson(at(`/api/v1/recheck/estimate?below=${below / 100}`), opts())),
    pause: async (on: boolean) => void (await http.postJson(at(`/api/v1/recheck/${on ? 'pause' : 'resume'}`), {}, opts())),
    useBelow: async (below: number) => void (await http.putJson(at('/web/api/admin/settings'), { recheck_below: below / 100 }, opts())),
    changes: async (job: string) => normalizeChanges(await http.getJson(at(`/api/v1/recheck/changes?job=${encodeURIComponent(job)}&limit=100`), opts())),
    undo: async (job: string) => count(obj(await http.postJson(at('/api/v1/recheck/undo'), { job }, opts(120000))).photos),
    dismiss: async () => void (await http.postJson(at('/api/v1/recheck/notice/dismiss'), {}, opts())),
    cropUrl: (det: number) => at(`/web/api/teach/crop/${det}?view=small`),
    /** The whole photo, that animal outlined. */
    wholeUrl: (det: number) => at(`/web/api/teach/crop/${det}?view=photo`),
  };
}
