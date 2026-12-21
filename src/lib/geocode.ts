/**
 * Place search ("Springfield, IL", "Yellowstone") via OpenStreetMap Nominatim —
 * free, no key. Needs a connection; one request per button press (their usage policy).
 */
import { getJson } from './platform/http';
import { USER_AGENT } from './sources';

/** Results must credit OpenStreetMap (ODbL, Nominatim usage policy); this page explains the license. */
export const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';

export type Place = { label: string; lon: number; lat: number };

export async function searchPlaces(q: string, limit = 5): Promise<Place[]> {
  const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=us&limit=${limit}&q=${encodeURIComponent(q.trim())}`;
  const rows: any[] = await getJson(url, { timeoutMs: 15000, headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' } });
  return (rows ?? [])
    .map((r) => ({ label: String(r.display_name ?? ''), lat: Number(r.lat), lon: Number(r.lon) }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
}
