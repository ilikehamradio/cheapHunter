/**
 * Teach in the server shell: label animals cut out of your own photos (deer first, the ones the server is least sure
 * of), then train on the server. The crops come from this server and stay on it. Owner only.
 * Everything the server sends is treated as untrusted: wrong types and junk become safe defaults.
 */
import { deleteJson, getImage, getJson, HttpError, postJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION, keyHeaders } from '../lib/chf/transport';
import { areaOf, type Area } from './teachPhoto';

export const TEACH_ROUTES = [
  'GET /web/api/teach',
  'GET /web/api/teach/next',
  'GET /web/api/teach/photo/{photo_id}',
  'GET /web/api/teach/crop/{det_id}',
  'POST /web/api/teach/label',
  'DELETE /web/api/teach/label/{det_id}',
  'POST /web/api/teach/train',
  'POST /web/api/teach/revert',
] as const;

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);
const KEY = /^[a-z][a-z0-9_]{0,39}$/;

export const NAMES: Record<string, string> = { buck: 'Buck', doe: 'Doe', fawn: 'Fawn', deer: 'Deer, can’t tell', notdeer: 'Not a deer', none: 'Not an animal', skip: 'Skip' };
export const nameOf = (k: string) => NAMES[k] ?? k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
/** The buttons, in order; the first two are the ones that matter most. */
export const BUTTONS = ['buck', 'doe', 'fawn', 'deer', 'notdeer', 'none', 'skip'] as const;

/** photo: the photo it is in (0: an older server didn't say). */
export type Crop = { id: number; photo: number; guess: string; sure: number | null; camera: string; ts: string; label: string };
export type Teach = {
  counts: Record<string, number>;
  need: number;
  good: number;
  min: number;
  ready: boolean;
  plenty: boolean;
  canTrain: boolean;
  /** Other species that can be picked (the ones turned off in Animals are left out). */
  species: string[];
  off: string[];
  head: 'starter' | 'own';
  taught: { at: string; labels: number; summary: string } | null;
  model: string;
  relabeling: boolean;
  relabeled: { changed: number; photos: number } | null;
  prepared: boolean;
  toPrepare: number;
};

export function normalizeTeach(raw: unknown): Teach | null {
  const r = obj(raw);
  if (!r.counts || typeof r.counts !== 'object' || Array.isArray(r.counts)) return null;
  const off = (Array.isArray(r.species_off) ? r.species_off : []).filter((k: unknown) => typeof k === 'string' && KEY.test(k)).slice(0, 100) as string[];
  const classes = (Array.isArray(r.classes) ? r.classes : []).filter((k: unknown) => typeof k === 'string' && KEY.test(k)) as string[];
  const t = obj(r.trained), head = text(r.head, 40), lr = obj(r.last_reclassify);
  return {
    counts: Object.fromEntries(Object.entries(obj(r.counts)).filter(([k]) => KEY.test(k)).map(([k, v]) => [k, count(v)])),
    need: count(r.recommend_per_class) || 30,
    good: count(r.good_per_class) || count(r.recommend_per_class) || 30,
    min: count(r.min_per_class) || 1,
    ready: r.ready === true,
    plenty: r.good === true,
    canTrain: r.can_train === true,
    species: [...new Set(classes)].filter((c) => !['buck', 'doe', 'fawn', 'deer', 'none'].includes(c) && !off.includes(c)).sort().slice(0, 100),
    off: [...off].sort(),
    head: head.startsWith('custom') ? 'own' : 'starter',
    taught: head.endsWith('+trained') && r.trained && typeof r.trained === 'object' ? { at: text(t.trained_at, 30).replace('T', ' ').slice(0, 16), labels: count(t.n), summary: text(t.summary, 300) } : null,
    model: text(r.model, 40) || 'BioCLIP',
    relabeling: r.reclassify_pending === true,
    relabeled: r.last_reclassify && typeof r.last_reclassify === 'object' ? { changed: count(lr.changed), photos: count(lr.photos_recounted) } : null,
    prepared: r.embedded === true || count(r.embedded) > 0,
    toPrepare: count(r.to_embed),
  };
}

export function normalizeCrops(raw: unknown): Crop[] {
  const list = obj(raw).crops;
  const seen = new Set<number>();
  return (Array.isArray(list) ? list : [])
    .map(obj)
    .filter((c: Record<string, any>) => count(c.det_id) && !seen.has(c.det_id) && seen.add(c.det_id))
    .slice(0, 50)
    .map((c: Record<string, any>) => ({
      id: c.det_id,
      photo: count(c.photo_id),
      guess: text(c.guess, 40),
      sure: typeof c.guess_prob === 'number' && c.guess_prob >= 0 && c.guess_prob <= 1 ? Math.round(c.guess_prob * 100) : null,
      camera: text(c.camera_name, 80) || text(c.camera, 80), // the owner's name for it; an older server sends the folder's
      ts: /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(text(c.ts)) ? text(c.ts).slice(0, 16) : '',
      label: KEY.test(text(c.label)) ? text(c.label) : '',
    }));
}

/**
 * One photo's boxes. asked: the server had animals to ask about; boxes: the usable ones, with their place in the photo
 * (none from an older server, which sends no places).
 */
export function normalizeBoxes(raw: unknown): { asked: boolean; boxes: { crop: Crop; box: Area; same: number[] }[] } {
  const list = obj(raw).crops;
  const by = new Map((Array.isArray(list) ? list : []).map((c: unknown) => [obj(c).det_id, obj(c)]));
  const crops = normalizeCrops(raw);
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);
  return {
    asked: crops.length > 0,
    boxes: crops
      .map((crop) => {
        const c = by.get(crop.id) ?? {};
        const same = (Array.isArray(c.same) ? c.same : []).filter((x: unknown) => count(x));
        return { crop, box: { x: num(c.x), y: num(c.y), w: num(c.w), h: num(c.h) }, same };
      })
      .filter(({ box: b }) => b.x >= 0 && b.y >= 0 && b.w > 0 && b.h > 0 && b.x + b.w <= 1.001 && b.y + b.h <= 1.001),
  };
}

/** One line of advice under the counts. */
export function advice(t: Teach): string {
  if (t.plenty) return 'Plenty of bucks and does: more labels still help a little.';
  if (t.ready) return `Enough to train. Keep going: at ${t.good} of each it gets about 4 in 5 right, at ${t.need} about 3 in 4.`;
  return `Train when you have ${t.need} bucks and ${t.need} does labeled (it can train from ${t.min} of each, but expect mistakes).`;
}
/** Where species come from now. */
export function headLine(t: Teach): string {
  const base = t.head === 'own' ? 'your own species model' : `the built-in species list (${t.model})`;
  return `Species now come from ${base}${t.taught ? `, plus what you taught it on ${t.taught.at} (${t.taught.labels.toLocaleString('en-US')} ${t.taught.labels === 1 ? 'label' : 'labels'})` : ''}.`;
}
export const otherCounts = (t: Teach): string =>
  Object.keys(t.counts)
    .filter((k) => !['buck', 'doe', 'fawn', 'skip'].includes(k) && t.counts[k])
    .map((k) => `${nameOf(k)} ${t.counts[k]}`)
    .join(', ');
export const barWidth = (t: Teach, k: string) => Math.min(100, Math.round((100 * (t.counts[k] ?? 0)) / t.good));

export type TeachHttp = { getJson: typeof getJson; postJson: typeof postJson; deleteJson: typeof deleteJson; getImage: typeof getImage };

export function createTeachClient(base: string, http: TeachHttp = { getJson, postJson, deleteJson, getImage }) {
  const root = base.replace(/\/+$/, '') + '/web/api/teach';
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  const read = (raw: unknown) => {
    const t = normalizeTeach(raw);
    if (!t) throw new Error('The server’s answer couldn’t be read. Try again in a minute.');
    return t;
  };
  return {
    /** The whole photo, large, with the animal outlined by the server (an older one sends its close-up). */
    wholeUrl: (id: number) => `${root}/crop/${id}?view=photo`,
    /** One animal close up, not outlined: a small square, or large. */
    nearUrl: (id: number, large = false) => `${root}/crop/${id}?${large ? 'outline=0' : 'view=small'}`,
    /**
     * An animal's picture in memory. `clean`: every animal of its photo in view and no outline drawn (the page draws
     * them); else the close-up, outlined by the server. An answer that isn't a picture is an error.
     */
    picture: async (id: number, clean: boolean) => {
      const r = await http.getImage(`${root}/crop/${id}${clean ? '?view=all&outline=0' : ''}`, { headers: keyHeaders(COOKIE_SESSION), timeoutMs: 60000 });
      if (!r.blob.size || !/^image\//.test(r.blob.type)) throw new HttpError(503, 'The answer wasn\u2019t a picture.');
      return { blob: r.blob, area: areaOf(r.headers['x-chf-area']) };
    },
    boxes: async (photo: number) => normalizeBoxes(await http.getJson(`${root}/photo/${photo}`, opts())),
    get: async () => read(await http.getJson(root, opts())),
    /** Photos to ask about, one animal of each; skip: photos done with, passed over or not opened on this visit. */
    next: async (limit: number, skip: number[]) => normalizeCrops(await http.getJson(`${root}/next?limit=${limit}${skip.length ? `&skip_photos=${skip.slice(-500).join(',')}` : ''}`, opts())),
    label: async (id: number, label: string) => read(await http.postJson(`${root}/label`, { det_id: id, label }, opts())),
    unlabel: async (id: number) => read(await http.deleteJson(`${root}/label/${id}`, opts())),
    train: async () => read(await http.postJson(`${root}/train`, {}, opts(600000))),
    revert: async () => read(await http.postJson(`${root}/revert`, {}, opts())),
  };
}
