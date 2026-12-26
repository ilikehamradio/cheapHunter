/**
 * Things that aren't animals: after a fix to "Not an animal", the server's answer lists older photos of that camera that
 * may show the same stump or salt block (`same`). The owner looks at them and picks which to clear; an Undo puts them
 * back. Admin key only, the owner's own server only; servers without it send nothing and nothing is shown.
 */
import { adminRequest } from './forecastServer';
import { deleteJson, postJson } from './platform/http';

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
