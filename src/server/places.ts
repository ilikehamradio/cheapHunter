/**
 * Settings › Cameras & properties in the server shell: typed calls and junk checks for properties (name, note,
 * the required location, the rut date), cameras (name, note, property, clock) and trips to the cameras.
 * Only the server shell uses this. A property is the owner's own label, note and location: nothing about anyone
 * else is asked for, kept or shown.
 *
 * Every answer goes through a normalize function first: a missing field, a wrong type or a value out of range ends
 * as "not set" or is dropped, never a crash, NaN or a silent wrong number.
 */
import { deleteJson, getJson, patchJson, postJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';
import type { VisitKind } from '../lib/forecastServer';

/** Every route this screen calls, as "METHOD path" (kept in step with the server's contract test). */
export const PLACES_ROUTES = [
  'GET /api/v1/properties',
  'POST /api/v1/properties',
  'PATCH /api/v1/properties/{property_id}',
  'DELETE /api/v1/properties/{property_id}',
  'GET /api/v1/cameras',
  'PATCH /api/v1/cameras/{camera}',
  'GET /api/v1/refills',
  'POST /api/v1/refills',
  'DELETE /api/v1/refills/{refill_id}',
] as const;

export type PlacesHttp = { getJson: typeof getJson; postJson: typeof postJson; patchJson: typeof patchJson; deleteJson: typeof deleteJson };
const defaultHttp: PlacesHttp = { getJson, postJson, patchJson, deleteJson };

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const coord = (v: unknown, max: number): number | null => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null);

// ---------------------------------------------------------------- month and day (the rut date), never typed

export const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map((m) => m.slice(0, 3));
const DAYS_IN = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** How many days the month (1-12) has; 0 for anything else. */
export const daysIn = (month: number) => (Number.isInteger(month) && month >= 1 && month <= 12 ? DAYS_IN[month - 1] : 0);

/** "11-15" as {month, day}, or null for anything that isn't a real month and day (Feb 30, "abc", 13-01). */
export function parseMd(v: unknown): { month: number; day: number } | null {
  const m = /^(\d\d)-(\d\d)$/.exec(typeof v === 'string' ? v : '');
  if (!m) return null;
  const month = +m[1], day = +m[2];
  return day >= 1 && day <= daysIn(month) ? { month, day } : null;
}
export const toMd = (month: number, day: number) => `${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
/** "Nov 15", or '' when it isn't a date. */
export function mdText(v: unknown): string {
  const d = parseMd(v);
  return d ? `${SHORT[d.month - 1]} ${d.day}` : '';
}

// ---------------------------------------------------------------- the location: pasted "lat, lon" or this device's

export type Spot = { lat: number; lon: number };
export const SPOT_HINT = 'Paste “latitude, longitude” from a maps app, like 36.07, -84.87. A rough spot is fine.';

/** What was typed or pasted as a location: a spot, or the problem in plain words. '' is "nothing entered". */
export function parseSpot(v: string): { spot: Spot } | { problem: string } | { empty: true } {
  const t = String(v ?? '').trim().replace(/[()]/g, '');
  if (!t) return { empty: true };
  const m = /^(-?\d{1,3}(?:\.\d+)?)\s*°?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?$/.exec(t);
  if (!m) return { problem: 'That isn’t two numbers. Use latitude, then longitude, like 36.07, -84.87.' };
  const lat = parseFloat(m[1]), lon = parseFloat(m[2]);
  if (Math.abs(lat) > 90) return { problem: 'The first number (latitude) must be between -90 and 90. Did they get swapped?' };
  if (Math.abs(lon) > 180) return { problem: 'The second number (longitude) must be between -180 and 180.' };
  if (lat === 0 && lon === 0) return { problem: '0, 0 is in the ocean, not a hunting spot.' };
  return { spot: { lat: Math.round(lat * 1e5) / 1e5, lon: Math.round(lon * 1e5) / 1e5 } };
}
export const spotText = (s: Spot | null) => (s ? `${s.lat}, ${s.lon}` : '');

// ---------------------------------------------------------------- properties

export type Rut = {
  /** The date in use ("11-15"), or '' for none. */
  peak: string;
  /** 'manual': the owner's own date. */
  own: boolean;
  /** The typical date for where the property is, or ''. */
  typical: string;
  /** The server's words for where the date comes from ("typical for Tennessee, estimate"). */
  label: string;
  advice: string;
  /** The server-wide date used while the property has none, or ''. */
  fallback: string;
};
export type Property = {
  id: number;
  name: string;
  note: string;
  spot: Spot | null;
  rut: Rut;
  first: boolean;
  /** Why it can't be deleted now, or ''. */
  keep: string;
  cameras: number;
};

export function normalizeProperty(raw: unknown): Property | null {
  const p = obj(raw);
  if (!Number.isInteger(p.property_id) || p.property_id < 1) return null;
  const lat = coord(p.lat, 90), lon = coord(p.lon, 180);
  const r = obj(p.rut);
  const peak = parseMd(r.peak) ? r.peak : '';
  return {
    id: p.property_id,
    name: text(p.name) || `Property ${p.property_id}`,
    note: text(p.note),
    spot: lat !== null && lon !== null && !(lat === 0 && lon === 0) ? { lat, lon } : null,
    rut: {
      peak,
      own: !!peak && r.source === 'manual',
      typical: parseMd(r.preset) ? r.preset : '',
      label: text(r.label),
      advice: text(r.advice),
      fallback: parseMd(r.fallback) ? r.fallback : '',
    },
    first: p.default === true,
    keep: text(p.delete_blocked),
    cameras: Array.isArray(p.cameras) ? p.cameras.length : 0,
  };
}

/** GET /api/v1/properties (as the owner), cleaned: rows without a real id are dropped, an id listed twice once. */
export function normalizePlaces(raw: unknown): Property[] {
  const out: Property[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const p = normalizeProperty(x);
    if (p && !out.some((y) => y.id === p.id)) out.push(p);
  }
  return out;
}

/** The right-hand words of a property's row: what's missing first, else its rut date. */
export function propertyValue(p: Property): { text: string; warn: boolean } {
  if (!p.spot) return { text: 'Needs a location', warn: true };
  return { text: p.rut.peak ? `Rut ${mdText(p.rut.peak)}` : 'No rut date', warn: false };
}

/** What changed in a property form, as the PATCH body ({} when nothing did), or the problem in plain words. */
export function propertyPatch(p: Property, f: { name: string; note: string; spot: string; rut: string }): { body: Record<string, unknown> } | { problem: string } {
  const body: Record<string, unknown> = {};
  const name = f.name.trim();
  if (!name) return { problem: 'Give the property a name.' };
  if (name.length > 80) return { problem: 'That name is too long (80 letters at most).' };
  if (name !== p.name) body.name = name;
  if (f.note.trim() !== p.note) body.note = f.note.trim().slice(0, 500);
  const s = parseSpot(f.spot);
  if ('problem' in s) return s;
  if ('empty' in s) {
    if (!p.spot) return { problem: 'Add the location: sunrise, sunset, the weather and the rut date come from it.' };
    return { problem: 'A property needs its location. Put the numbers back, or paste new ones.' };
  }
  if (!p.spot || s.spot.lat !== p.spot.lat || s.spot.lon !== p.spot.lon) Object.assign(body, s.spot);
  if (f.rut !== p.rut.peak) {
    if (f.rut === '' || (f.rut === p.rut.typical && p.rut.own)) body.rut_reset = true;
    else if (parseMd(f.rut)) body.rut_peak = f.rut;
    else return { problem: 'Pick the month and the day of the rut peak.' };
  }
  return { body };
}

// ---------------------------------------------------------------- cameras

export const CLOCKS = [
  { value: 'local', label: 'Follows daylight saving' },
  { value: 'always_dst', label: 'Stays on daylight time' },
  { value: 'always_std', label: 'Stays on standard time' },
] as const;
export type Clock = (typeof CLOCKS)[number]['value'];

export type Camera = { id: string; name: string; note: string; clock: Clock; propertyId: number | null; placed: boolean };

/** GET /api/v1/cameras, cleaned and sorted by name. */
export function normalizeCameras(raw: unknown): Camera[] {
  const out: Camera[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const c = obj(x), id = typeof c.camera === 'string' ? c.camera : '';
    if (!id || id.length > 200 || out.some((y) => y.id === id)) continue;
    out.push({
      id,
      name: text(c.name) || id,
      note: text(c.note),
      clock: CLOCKS.some((k) => k.value === c.clock) ? c.clock : 'local',
      propertyId: Number.isInteger(c.property_id) && c.property_id > 0 ? c.property_id : null,
      placed: coord(c.lat, 90) !== null && coord(c.lon, 180) !== null,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export function cameraPatch(c: Camera, f: { name: string; note: string; clock: string; propertyId: number | null }): { body: Record<string, unknown> } | { problem: string } {
  const body: Record<string, unknown> = {};
  const name = f.name.trim();
  if (!name) return { problem: 'Give the camera a name.' };
  if (name.length > 80) return { problem: 'That name is too long (80 letters at most).' };
  if (name !== c.name) body.name = name;
  if (f.note.trim() !== c.note) body.note = f.note.trim().slice(0, 500);
  if (f.clock !== c.clock && CLOCKS.some((k) => k.value === f.clock)) body.clock = f.clock;
  if (f.propertyId !== null && f.propertyId !== c.propertyId) body.property_id = f.propertyId;
  return { body };
}

// ---------------------------------------------------------------- trips to the cameras

export type Trip = { id: number; ts: string; note: string; camera: string | null; propertyId: number | null; kind: VisitKind };
const KINDS: VisitKind[] = ['', 'card', 'refill', 'check', 'removed', 'other'];

/** GET /api/v1/refills, cleaned, newest first. */
export function normalizeTrips(raw: unknown): Trip[] {
  const out: Trip[] = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const t = obj(x);
    if (!Number.isInteger(t.refill_id) || t.refill_id < 1 || out.some((y) => y.id === t.refill_id)) continue;
    if (typeof t.ts !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(t.ts) || Number.isNaN(Date.parse(t.ts.slice(0, 10)))) continue;
    out.push({
      id: t.refill_id,
      ts: t.ts,
      note: text(t.note),
      camera: typeof t.camera === 'string' && t.camera ? t.camera : null,
      propertyId: Number.isInteger(t.property_id) ? t.property_id : null,
      kind: KINDS.includes(t.kind) ? t.kind : '',
    });
  }
  return out.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : b.id - a.id));
}

// ---------------------------------------------------------------- the calls

export type PlacesClient = ReturnType<typeof createPlacesClient>;

export function createPlacesClient(base: string, http: PlacesHttp = defaultHttp) {
  const at = (path: string) => base.replace(/\/+$/, '') + '/api/v1' + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  const made = (raw: unknown, what: string): Property => {
    const p = normalizeProperty(raw);
    if (!p) throw new Error(`The server saved it but didn’t send ${what} back. Reload this page.`);
    return p;
  };
  return {
    async properties(): Promise<Property[]> {
      return normalizePlaces(await http.getJson(at('/properties'), opts()));
    },
    async addProperty(name: string, spot: Spot): Promise<Property> {
      return made(await http.postJson(at('/properties'), { name, ...spot }, opts()), 'the property');
    },
    async saveProperty(id: number, body: Record<string, unknown>): Promise<Property> {
      return made(await http.patchJson(at(`/properties/${id}`), body, opts(60000)), 'the property');
    },
    async deleteProperty(id: number): Promise<void> {
      await http.deleteJson(at(`/properties/${id}`), opts());
    },
    async cameras(): Promise<Camera[]> {
      return normalizeCameras(await http.getJson(at('/cameras'), opts()));
    },
    async saveCamera(id: string, body: Record<string, unknown>): Promise<Camera | null> {
      return normalizeCameras([await http.patchJson(at(`/cameras/${encodeURIComponent(id)}`), body, opts(60000))])[0] ?? null;
    },
    async trips(): Promise<Trip[]> {
      return normalizeTrips(await http.getJson(at('/refills'), opts()));
    },
    async addTrip(t: { ts: string; note: string; propertyId?: number; camera?: string; kind: VisitKind }): Promise<void> {
      const body: Record<string, unknown> = { ts: t.ts, note: t.note };
      if (t.propertyId !== undefined) body.property_id = t.propertyId;
      if (t.camera) body.camera = t.camera;
      if (t.kind) body.kind = t.kind;
      await http.postJson(at('/refills'), body, opts());
    },
    async deleteTrip(id: number): Promise<void> {
      await http.deleteJson(at(`/refills/${id}`), opts());
    },
  };
}
