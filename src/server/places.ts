/**
 * Settings › Cameras & properties in the server shell: typed calls and junk checks for properties (name, note,
 * the required location, the rut date), cameras (name, note, property, clock) and trips to the cameras.
 * Only the server shell uses this. A property is the owner's own label, note and location: nothing about anyone
 * else is asked for, kept or shown.
 *
 * Every answer goes through a normalize function first: a missing field, a wrong type or a value out of range ends
 * as "not set" or is dropped, never a crash, NaN or a silent wrong number.
 */
import { deleteJson, getJson, patchJson, postJson, putJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';
import type { VisitKind } from '../lib/forecastServer';
import type { LocationUsed } from './admin';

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
  'GET /api/v1/feeder',
  'PUT /api/v1/feeder',
] as const;

export type PlacesHttp = { getJson: typeof getJson; postJson: typeof postJson; patchJson: typeof patchJson; deleteJson: typeof deleteJson; putJson: typeof putJson };
const defaultHttp: PlacesHttp = { getJson, postJson, patchJson, deleteJson, putJson };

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
export const SPOT_HINT = 'Paste “latitude, longitude” from a maps app, like 33.30, -108.45. A rough spot is fine.';

/** What was typed or pasted as a location: a spot, or the problem in plain words. '' is "nothing entered". */
export function parseSpot(v: string): { spot: Spot } | { problem: string } | { empty: true } {
  const t = String(v ?? '').trim().replace(/[()]/g, '');
  if (!t) return { empty: true };
  const m = /^(-?\d{1,3}(?:\.\d+)?)\s*°?\s*[,;\s]\s*(-?\d{1,3}(?:\.\d+)?)\s*°?$/.exec(t);
  if (!m) return { problem: 'That isn’t two numbers. Use latitude, then longitude, like 33.30, -108.45.' };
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
  /** What it uses with no location of its own, as the server says for this property; undefined: an older server doesn't. */
  from?: LocationUsed;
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
  const from = locationFrom(p.location_from);
  return {
    id: p.property_id,
    name: text(p.name) || `Property ${p.property_id}`,
    note: text(p.note),
    spot: lat !== null && lon !== null && !(lat === 0 && lon === 0) ? { lat, lon } : null,
    ...(from === undefined ? {} : { from }),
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

/** The server's `location_from`: null is none to use; missing or junk is not known (undefined). */
function locationFrom(v: unknown): LocationUsed | undefined {
  return v === 'default' ? 'server' : v === 'cameras' ? 'cameras' : v === null ? '' : undefined;
}

/** What a property with no location of its own uses: its own answer first, else (an older server) `used`, one for all. */
export const usedBy = (p: Property, used: LocationUsed = ''): LocationUsed => (p.spot ? '' : (p.from ?? used));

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
export function propertyValue(p: Property, used: LocationUsed = ''): { text: string; warn: boolean } {
  const u = usedBy(p, used);
  if (!p.spot) return u ? { text: u !== 'cameras' ? 'Uses the server’s location' : p.from ? 'Uses its cameras’ location' : 'Uses your cameras’ spots', warn: false } : { text: 'Needs a location', warn: true };
  return { text: p.rut.peak ? `Rut ${mdText(p.rut.peak)}` : 'No rut date', warn: false };
}

/** What changed in a property form, as the PATCH body ({} when nothing did), or the problem in plain words. */
export function propertyPatch(p: Property, f: { name: string; note: string; spot: string; rut: string }, used: LocationUsed = ''): { body: Record<string, unknown> } | { problem: string } {
  const body: Record<string, unknown> = {};
  const name = f.name.trim();
  if (!name) return { problem: 'Give the property a name.' };
  if (name.length > 80) return { problem: 'That name is too long (80 letters at most).' };
  if (name !== p.name) body.name = name;
  if (f.note.trim() !== p.note) body.note = f.note.trim().slice(0, 500);
  const s = parseSpot(f.spot);
  if ('problem' in s) return s;
  if ('empty' in s) {
    if (p.spot) return { problem: 'A property needs its location. Put the numbers back, or paste new ones.' };
    if (!usedBy(p, used)) return { problem: 'Add the location: sunrise, sunset, the weather and the rut date come from it.' };
  } else if (!p.spot || s.spot.lat !== p.spot.lat || s.spot.lon !== p.spot.lon) Object.assign(body, s.spot);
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

export type Camera = { id: string; name: string; note: string; clock: Clock; propertyId: number | null; placed: boolean; spot: Spot | null; facing: number | null; fov: number | null; /** How far it notices animals, in meters; null: the server's usual */ range: number | null; /** Hours added to its photo times */ offset: number; isDefault: boolean };

/** Which way a camera faces, picked from a list (degrees clockwise from north). */
export const DIRECTIONS = [
  { value: 0, label: 'North' },
  { value: 45, label: 'Northeast' },
  { value: 90, label: 'East' },
  { value: 135, label: 'Southeast' },
  { value: 180, label: 'South' },
  { value: 225, label: 'Southwest' },
  { value: 270, label: 'West' },
  { value: 315, label: 'Northwest' },
] as const;
/** How wide it sees, picked from a list (degrees). */
export const WIDTHS = [
  { value: 40, label: 'Narrow (about 40°)' },
  { value: 50, label: 'Typical (about 50°)' },
  { value: 60, label: 'Wide (about 60°)' },
  { value: 90, label: 'Very wide (about 90°)' },
  { value: 120, label: 'A third of a circle (120°)' },
  { value: 360, label: 'All around (360°)' },
] as const;
export const TYPICAL_FOV = 50;
const degrees = (v: unknown, min: number, max: number): number | null => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? v : null);
/** How far it notices animals, picked from a list (meters; the server takes 3 to 150). */
export const RANGES = [5, 10, 15, 20, 25, 30, 40, 50, 60, 80, 100, 150].map((m) => ({ value: m, label: rangeLabel(m) }));
function rangeLabel(m: number): string {
  const ft = m * 3.28084;
  return `${m} m (about ${ft < 20 ? Math.round(ft) : Math.round(ft / 5) * 5} ft)`;
}
/** What the server uses for a camera without its own distance (views.DEFAULT_RANGE_M). */
export const USUAL_RANGE = 30;
/** A camera clock that is off, as hours to add to its photo times ("Add 1 hour"); a value set elsewhere is kept. */
export function offsetChoices(own: number): { value: number; label: string }[] {
  const some = [0.25, 0.5, 0.75, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 24];
  const all = [...some.map((h) => -h), 0, ...some];
  if (!all.includes(own)) all.push(own);
  return all.sort((a, b) => a - b).map((h) => ({ value: h, label: offsetLabel(h) }));
}
export function offsetLabel(h: number): string {
  if (!h) return 'As on the photo';
  const min = Math.round(Math.abs(h) * 60), hours = Math.floor(min / 60), rest = min % 60;
  return `${h > 0 ? 'Add' : 'Take off'} ${[hours ? `${hours} hour${hours === 1 ? '' : 's'}` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ')}`;
}
/** The list for a picker, with the camera's own value added when it isn't one of the usual ones (set elsewhere). */
export function withOwn<T extends { value: number; label: string }>(list: readonly T[], own: number | null, say = (v: number) => `As set (${v}°)`): { value: number; label: string }[] {
  return own === null || list.some((x) => x.value === own) ? [...list] : [...list, { value: own, label: say(own) }].sort((a, b) => a.value - b.value);
}
/** The outline of what a camera sees, pointing up (north) before it is turned: as wide as fov, radius r. */
export function cone(fov: number, r: number): string {
  if (fov >= 360) return `M0,${-r} A${r},${r} 0 1 1 0,${r} A${r},${r} 0 1 1 0,${-r} Z`;
  const a = ((fov / 2) * Math.PI) / 180, x = r * Math.sin(a), y = (-r * Math.cos(a)).toFixed(2);
  return `M0,0 L${(-x).toFixed(2)},${y} A${r},${r} 0 ${fov > 180 ? 1 : 0} 1 ${x.toFixed(2)},${y} Z`;
}
export function facingWords(facing: number | null, fov: number | null): string {
  if (facing === null || !Number.isFinite(facing)) return 'Facing not set';
  const d = DIRECTIONS[Math.round((facing % 360) / 45) % 8].label.toLowerCase();
  return `Faces ${d}${fov === null ? '' : fov >= 360 ? ', sees all around' : `, sees ${fov}° wide`}`;
}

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
      spot: coord(c.lat, 90) !== null && coord(c.lon, 180) !== null && !(c.lat === 0 && c.lon === 0) ? { lat: c.lat, lon: c.lon } : null,
      facing: degrees(c.facing, 0, 359),
      fov: degrees(c.fov, 1, 360),
      range: degrees(c.range_m, 3, 150),
      offset: typeof c.offset_hours === 'number' && Math.abs(c.offset_hours) <= 24 ? c.offset_hours : 0,
      isDefault: c.default === true,
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export type CameraForm = { name: string; note: string; clock: string; propertyId: number | null; spot?: string; facing?: number | null; fov?: number | null; range?: number | null; offset?: number; isDefault?: boolean };
export function cameraPatch(c: Camera, f: CameraForm): { body: Record<string, unknown> } | { problem: string } {
  const body: Record<string, unknown> = {};
  const name = f.name.trim();
  if (!name) return { problem: 'Give the camera a name.' };
  if (name.length > 80) return { problem: 'That name is too long (80 letters at most).' };
  if (name !== c.name) body.name = name;
  if (f.note.trim() !== c.note) body.note = f.note.trim().slice(0, 500);
  if (f.clock !== c.clock && CLOCKS.some((k) => k.value === f.clock)) body.clock = f.clock;
  if (f.propertyId !== null && f.propertyId !== c.propertyId) body.property_id = f.propertyId;
  if (f.isDefault !== undefined && f.isDefault !== c.isDefault) body.default = f.isDefault;
  if (f.spot !== undefined) {
    const s = parseSpot(f.spot);
    if ('problem' in s) return { problem: s.problem };
    const now = 'spot' in s ? s.spot : null;
    if (spotText(now) !== spotText(c.spot)) (body.lat = now?.lat ?? null), (body.lon = now?.lon ?? null);
  }
  if (f.facing !== undefined) {
    const v = f.facing === null ? null : degrees(f.facing, 0, 359);
    if (f.facing !== null && v === null) return { problem: 'Pick which way it faces from the list.' };
    if (v !== c.facing) body.facing = v;
  }
  if (f.fov !== undefined) {
    const v = f.fov === null ? null : degrees(f.fov, 1, 360);
    if (f.fov !== null && v === null) return { problem: 'Pick how wide it sees from the list.' };
    if (v !== c.fov) body.fov = v;
  }
  if (f.range !== undefined) {
    const v = f.range === null ? null : degrees(f.range, 3, 150);
    if (f.range !== null && v === null) return { problem: 'Pick how far it sees from the list.' };
    if (v !== c.range) body.range_m = v;
  }
  if (f.offset !== undefined && f.offset !== c.offset) {
    if (typeof f.offset !== 'number' || !(Math.abs(f.offset) <= 24)) return { problem: 'Pick how far off its clock is from the list.' };
    body.offset_hours = f.offset;
  }
  return { body };
}

// ---------------------------------------------------------------- feeder (record keeping: when it drops feed)

export type Feeder = { enabled: boolean; since: string; times: string[]; seconds: number | null };
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_FEED_TIMES = 12;
export const SPIN_SECONDS = [1, 2, 3, 4, 5, 6, 8, 10, 15, 20, 30, 45, 60];

export function normalizeFeeder(raw: unknown): Feeder {
  const r = obj(raw);
  const times = [...new Set((Array.isArray(r.times) ? r.times : []).filter((t: unknown) => typeof t === 'string' && HHMM.test(t)) as string[])].sort().slice(0, MAX_FEED_TIMES);
  const since = typeof r.since === 'string' && /^\d{4}-\d\d-\d\d$/.test(r.since) && !Number.isNaN(Date.parse(r.since)) ? r.since : '';
  return { enabled: r.enabled === true, since, times, seconds: Number.isInteger(r.seconds) && r.seconds >= 0 && r.seconds <= 600 ? r.seconds : null };
}
/** "17:00" as "5:00 PM". */
export function clockText(t: string): string {
  if (!HHMM.test(t)) return t;
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
/** Add a time from the browser's time picker: the new list, or what's wrong. */
export function addFeedTime(times: string[], t: string): { times: string[] } | { problem: string } {
  if (!HHMM.test(t)) return { problem: 'Pick a time first.' };
  if (times.includes(t)) return { problem: `${clockText(t)} is in the list already.` };
  if (times.length >= MAX_FEED_TIMES) return { problem: `That’s the most it can keep (${MAX_FEED_TIMES} times).` };
  return { times: [...times, t].sort() };
}
export function feederLine(f: Feeder | null | undefined): string {
  if (!f || !f.enabled) return 'No feeder';
  return f.times.length ? f.times.map(clockText).join(', ') : 'In use, no times yet';
}

// ---------------------------------------------------------------- trips to the cameras

export type Trip = { id: number; ts: string; note: string; camera: string | null; propertyId: number | null; kind: VisitKind };
const KINDS: VisitKind[] = ['', 'card', 'refill', 'check', 'removed', 'off', 'on', 'moved', 'installed', 'awaiting', 'signal', 'feeder', 'other'];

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
    async feeder(propertyId: number): Promise<Feeder> {
      return normalizeFeeder(await http.getJson(at(`/feeder?property=${propertyId}`), opts()));
    },
    async saveFeeder(propertyId: number, f: Feeder): Promise<Feeder> {
      return normalizeFeeder(await http.putJson(at(`/feeder?property=${propertyId}`), { enabled: f.enabled, since: f.since || null, times: f.times, seconds: f.seconds }, opts()));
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

/** The "How long it spins" list, with the feeder's own value when it isn't one of the usual ones. */
export function spinChoices(own: number | null): { value: number; label: string }[] {
  const all = own === null || SPIN_SECONDS.includes(own) ? SPIN_SECONDS : [...SPIN_SECONDS, own].sort((a, b) => a - b);
  return all.map((v) => ({ value: v, label: `${v} ${v === 1 ? 'second' : 'seconds'}` }));
}
