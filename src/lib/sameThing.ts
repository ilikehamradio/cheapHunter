/**
 * Things that aren't animals: after a fix to "Not an animal", the server looks for older photos of that camera that may
 * show the same stump or salt block, behind the saved fix; the app asks for them (`same_id`) for a while. The owner looks at them and picks which to clear; an Undo puts them
 * back. Admin key only, the owner's own server only; servers without it send nothing and nothing is shown.
 */
import { adminRequest } from './forecastServer';
import { deleteJson, getJson, postJson } from './platform/http';

const TIMEOUT = 20000;

export type SamePhoto = { det_id: number; photo_id: number; object_id: number; ts: string; sure: boolean };
export type SameOffer = { total: number; photos: SamePhoto[] };

/** Null when there's nothing to offer, or it isn't a usable answer. Only sure: true is ever preselected. */
export function normalizeSame(raw: any): SameOffer | null {
  const id = (v: unknown) => Number.isInteger(v) && (v as number) > 0;
  const seen = new Set<number>();
  const photos: SamePhoto[] = (Array.isArray(raw?.photos) ? raw.photos : [])
    .filter((x: any) => x && id(x.det_id) && id(x.photo_id) && id(x.object_id) && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(String(x.ts)) && !seen.has(x.det_id) && seen.add(x.det_id))
    .map((x: any) => ({ det_id: x.det_id, photo_id: x.photo_id, object_id: x.object_id, ts: x.ts, sure: x.sure === true }));
  return photos.length ? { total: Math.max(photos.length, Number.isInteger(raw.total) ? raw.total : 0), photos } : null;
}

const EVERY = 1000;
const TRIES = 20;
/** The newest fix's: the wait for the one before ends. */
let asked = 0;
/** Another fix is on its way: no offer any more for the one before. */
export const cancelSame = () => void asked++;

/**
 * What the server offers after a fix to "Not an animal": in its answer already, or asked for every second, for 20 at
 * most. Null, quietly, when there's nothing, it takes too long, the server can't say, another fix came, or the owner
 * left the screen (still).
 */
export async function waitForSame(r: { same?: SameOffer; sameId?: number }, still: () => boolean): Promise<SameOffer | null> {
  const mine = ++asked;
  const on = () => mine === asked && still();
  if (r.same) return on() ? r.same : null;
  if (!r.sameId) return null;
  const end = Date.now() + EVERY * TRIES;
  try {
    while (Date.now() < end) {
      await new Promise((done) => setTimeout(done, EVERY));
      if (!on()) return null;
      const q = await adminRequest(`/objects/offers/${r.sameId}`);
      const a = await getJson(q.url, { headers: q.headers, timeoutMs: 5000 });
      if (!on()) return null;
      if (a?.state !== 'working') return a?.state === 'ready' ? normalizeSame(a.same) : null;
    }
  } catch {
    /* only an offer: the fix is saved */
  }
  return null;
}

/**
 * Clear the picked ones, one request per thing. What was cleared before a failure stays, and can be undone: the batches
 * and how many photos, with the error.
 */
export async function clearSame(picked: SamePhoto[]): Promise<{ batches: (string | number)[]; photos: number; error: unknown }> {
  const by = new Map<number, number[]>();
  for (const x of picked) by.set(x.object_id, [...(by.get(x.object_id) ?? []), x.det_id]);
  const out = { batches: [] as (string | number)[], photos: 0, error: null as unknown };
  try {
    for (const [id, det_ids] of by) {
      const r = await adminRequest(`/objects/${id}/clear`);
      const a = await postJson(r.url, { det_ids }, { headers: r.headers, timeoutMs: TIMEOUT });
      if (typeof a?.batch === 'string' || typeof a?.batch === 'number') out.batches.push(a.batch);
      out.photos += Number.isInteger(a?.photos) ? a.photos : det_ids.length;
    }
  } catch (e) {
    out.error = e;
  }
  return out;
}

export async function undoClear(batches: (string | number)[]) {
  for (const b of batches) {
    const r = await adminRequest(`/objects/cleared/${encodeURIComponent(String(b))}`);
    await deleteJson(r.url, { headers: r.headers, timeoutMs: TIMEOUT });
  }
}
