/**
 * The Gallery by animal: the choices of its animal filter with how many photos each has, and what the open photo counts
 * as, for "Wrong animal?". The server decides both from what the Season log counts, with the owner's fixes in it.
 *
 *   GET /api/v1/gallery/animals          the choices: only animals that key's photos really have
 *   GET /api/v1/gallery/{id}/animals     one photo (the admin key only)
 */
import { canFixAnimals } from './fixAnimal';
import { galleryRequest } from './gallery';
import { getJson, HttpError } from './platform/http';
import { nounOf } from './serverPhotos';
import type { PhotoLabel } from './visitPhotos';

export type GalleryAnimal = { key: string; name: string; photos: number };
const whole = (v: unknown) => Number.isInteger(v) && (v as number) > 0;

/** The choices for these cameras, in the server's order; null: a server from before the filter. */
export async function getAnimals(cameras: string[] = []): Promise<GalleryAnimal[] | null> {
  const r = await galleryRequest('/animals');
  try {
    const raw = await getJson(cameras.length ? `${r.url}?${cameras.map((c) => `camera=${encodeURIComponent(c)}`).join('&')}` : r.url, { headers: r.headers, timeoutMs: 30000 });
    const seen = new Set<string>();
    return (Array.isArray(raw?.animals) ? raw.animals : [])
      .filter((a: any) => a && typeof a.key === 'string' && a.key && typeof a.name === 'string' && a.name && whole(a.photos) && !seen.has(a.key) && seen.add(a.key))
      .map((a: any) => ({ key: a.key, name: a.name, photos: a.photos }));
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) return null;
    throw e;
  }
}

/** Nothing of the picked animal: "No buck photos". */
export const noneOf = (a: { key: string; name: string }) =>
  a.key === 'none' ? 'No photos without an animal' : a.key === 'people' ? 'No photos of people or vehicles' : `No ${a.key === 'deer_all' ? 'deer' : nounOf(a.name)} photos`;

/**
 * What a photo counts as. said: what the owner said it is when that isn't counted ("Not an animal"). fixable: a fix has
 * something to go on (the server found something there). visit: its Season log visit, when that has more photos.
 */
export type PhotoAnimals = { labels: PhotoLabel[]; said: string | null; fixable: boolean; visit: { group: string; start: string; end: string; cameras: string[] } | null };
const isTs = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v);

export function normalizePhotoAnimals(raw: any): PhotoAnimals {
  const labels: PhotoLabel[] = [];
  for (const a of Array.isArray(raw?.animals) ? raw.animals : []) {
    if (!a || typeof a.label !== 'string' || !a.label || labels.some((x) => x.label === a.label)) continue;
    labels.push({
      label: a.label,
      name: typeof a.name === 'string' && a.name ? a.name : a.label,
      count: whole(a.count) ? a.count : 1,
      confidence: typeof a.confidence === 'number' && Number.isFinite(a.confidence) ? a.confidence : 0,
      checked: typeof a.id_source === 'string' && a.id_source !== 'model' && a.id_source !== 'zero-shot',
    });
  }
  const v = raw?.visit;
  const cameras = Array.isArray(v?.cameras) ? v.cameras.filter((c: unknown) => typeof c === 'string' && c) : [];
  return {
    labels,
    said: typeof raw?.said === 'string' && raw.said ? raw.said : null,
    fixable: raw?.fixable === true,
    visit: v && typeof v.group === 'string' && v.group && isTs(v.start) && isTs(v.end) && cameras.length ? { group: v.group, start: v.start, end: v.end, cameras } : null,
  };
}

export async function getPhotoAnimals(id: number): Promise<PhotoAnimals> {
  if (!canFixAnimals()) throw new Error('This takes the admin access key.');
  const r = await galleryRequest(`/${id}/animals`);
  return normalizePhotoAnimals(await getJson(r.url, { headers: r.headers, timeoutMs: 20000 }));
}
