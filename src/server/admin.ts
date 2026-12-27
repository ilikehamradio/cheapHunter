/**
 * The owner's settings in the server shell (Animals, Advanced, Connect your phone): typed calls and junk checks.
 * Only the server shell uses this: the phone app opens the server's own Settings and never rebuilds them.
 *
 * Every answer goes through a normalize function first, so a missing field, a wrong type or a value out of range
 * ends as a plain "not set" or is left out, never a crash, NaN or a silent wrong number. The routes are listed in
 * ADMIN_ROUTES; the server's tests check each one still exists and is owner-only (tests/test_one_ui.py).
 */
import { deleteJson, getJson, postJson, putJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';

/** Every admin route the shell calls, as "METHOD path" (kept in step with the server's contract test). */
export const ADMIN_ROUTES = [
  'GET /web/api/admin/species',
  'GET /web/api/admin/settings',
  'PUT /web/api/admin/settings',
  'POST /web/api/admin/recount',
  'GET /web/api/admin/timezones',
  'POST /web/api/pairing/code',
  'DELETE /web/api/pairing/code',
  'GET /web/api/devices',
  'DELETE /web/api/devices/{device_id}',
] as const;

export type AdminHttp = { getJson: typeof getJson; postJson: typeof postJson; putJson: typeof putJson; deleteJson: typeof deleteJson };
const defaultHttp: AdminHttp = { getJson, postJson, putJson, deleteJson };

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const count = (v: unknown): number => {
  const n = num(v);
  return n !== null && n >= 0 ? Math.floor(n) : 0;
};
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const n = (x: number) => x.toLocaleString('en-US');

// ---------------------------------------------------------------- Animals

/** A class name the server accepts in species_off (admin_web.py SettingsPatch). */
const SPECIES_KEY = /^[a-z][a-z0-9_]{0,31}$/;

export type Animal = { key: string; name: string; hint: string; on: boolean };
export type Animals = {
  /** The animals that can be turned off, in the server's order. */
  species: Animal[];
  /** Deer and "not an animal": listed, never switchable. */
  alwaysOn: { key: string; name: string }[];
  /** False while the animal models aren't installed: the choices are kept for when they are. */
  classified: boolean;
  /** The server is relabeling the stored photos with the new choices. */
  relabeling: boolean;
  /** What the last relabel did, or null. */
  last: { changed: number; photos: number } | null;
};

/** GET /web/api/admin/species, cleaned: rows without a usable key are dropped, a key listed twice counts once. */
export function normalizeAnimals(raw: unknown): Animals {
  const r = obj(raw);
  const seen = new Set<string>();
  const species: Animal[] = [];
  for (const x of Array.isArray(r.species) ? r.species : []) {
    const key = text(obj(x).key);
    if (!SPECIES_KEY.test(key) || seen.has(key)) continue;
    seen.add(key);
    species.push({ key, name: text(x.name) || key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), hint: text(x.hint), on: x.on !== false });
  }
  const alwaysOn: Animals['alwaysOn'] = [];
  for (const x of Array.isArray(r.always_on) ? r.always_on : []) {
    const key = text(obj(x).key), name = text(obj(x).name);
    if (key && name && !alwaysOn.some((a) => a.key === key)) alwaysOn.push({ key, name });
  }
  const l = r.last_reclassify && typeof r.last_reclassify === 'object' ? r.last_reclassify : null;
  return {
    species,
    alwaysOn,
    classified: r.classified !== false,
    relabeling: r.reclassify_pending === true,
    last: l ? { changed: count(l.changed), photos: count(l.photos_recounted) } : null,
  };
}

/** The animals turned off, sorted (what PUT /settings {species_off} takes). */
export const animalsOff = (list: Pick<Animal, 'key' | 'on'>[]): string[] => list.filter((a) => !a.on).map((a) => a.key).sort();

/** One line about relabeling, or '' when there is nothing to say. */
export function relabelLine(a: Pick<Animals, 'relabeling' | 'last' | 'classified'>): string {
  if (a.relabeling) return 'Relabeling your photos with these choices. The server keeps running.';
  if (!a.last) return '';
  return `Last relabel: ${n(a.last.changed)} ${a.last.changed === 1 ? "label" : "labels"} changed, ${n(a.last.photos)} ${a.last.photos === 1 ? 'photo' : 'photos'} recounted.`;
}

// ---------------------------------------------------------------- Advanced (detection and counting)

/** A choice in a drop-down: what is sent, and what it says. */
export type Choice = { value: number; label: string };

export type AdvancedKey = 'poll_minutes' | 'visit_gap_minutes' | 'min_animal_conf' | 'repeat_filter' | 'photo_reads' | 'thumb_warmup' | 'thumb_warmup_mb_s' | 'new_pages';

export type AdvancedField = {
  key: AdvancedKey;
  label: string;
  help: string;
  /** Shown folded under "For a slow NAS or cloud storage". */
  expert?: boolean;
  /** Shown under "These pages". */
  pages?: boolean;
} & ({ kind: 'switch' } | { kind: 'pick'; min: number; max: number; choices: number[]; say: (v: number) => string });

const minutes = (v: number) => (v < 60 ? `${v} min` : v % 60 ? `${Math.floor(v / 60)} h ${v % 60} min` : v === 60 ? '1 hour' : `${v / 60} hours`);

/**
 * The Advanced settings, in the server's order, with its own limits (admin_web.py SettingsPatch). Numbers are picked
 * from a list, never typed; a value the list doesn't have (set in .env or on the usual pages) is added to it.
 */
export const ADVANCED_FIELDS: AdvancedField[] = [
  { key: 'poll_minutes', label: 'Check for new photos', help: 'How often the server looks for new ones.', kind: 'pick', min: 1, max: 1440,
    choices: [1, 5, 10, 15, 30, 60, 120, 360, 720, 1440], say: (v) => `Every ${minutes(v)}` },
  { key: 'visit_gap_minutes', label: 'Visit gap', help: 'Photos closer together are one visit. Changing it regroups them all.', kind: 'pick', min: 1, max: 180,
    choices: [1, 2, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180], say: minutes },
  { key: 'min_animal_conf', label: 'How sure it must be', help: 'Less sure than this isn’t counted. Changing it recounts every photo.', kind: 'pick', min: 0.05, max: 0.95,
    choices: [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95], say: (v) => `${Math.round(v * 100)}% sure` },
  { key: 'repeat_filter', label: 'Ignore repeat detections', help: 'A bucket or stump the camera keeps taking for an animal isn’t counted.', kind: 'switch' },
  { key: 'photo_reads', label: 'Photos read at once', help: 'From connected storage. Lower it for a slow NAS.', kind: 'pick', min: 0, max: 16, expert: true,
    choices: [0, 1, 2, 3, 4, 6, 8, 12, 16], say: (v) => (v === 0 ? 'Automatic' : String(v)) },
  { key: 'thumb_warmup', label: 'Make small pictures ahead', help: 'So pages open fast. Off leaves your storage alone between checks.', kind: 'switch', expert: true },
  { key: 'thumb_warmup_mb_s', label: 'Small pictures speed', help: 'How fast they read from your storage.', kind: 'pick', min: 0, max: 100, expert: true,
    choices: [0, 0.5, 1, 2, 5, 10, 20, 50, 100], say: (v) => (v === 0 ? 'Automatic' : `${v} MB/s`) },
  { key: 'new_pages', label: 'Open these pages first', help: 'On: the server’s address opens these pages. Off: it opens the older ones, and these stay at /next/.', kind: 'switch', pages: true },
];

export type Recount = { pending: boolean; last: { at: string | null; photos: number; changed: number; requeued: number; full: boolean } | null };
export type Advanced = {
  /** Each setting's value: a number or true/false, or null when the server sent none it can use. */
  values: Record<AdvancedKey, number | boolean | null>;
  recount: Recount;
};

const isTs = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d/.test(v);

/** GET or PUT /web/api/admin/settings, cleaned: a number out of the server's own range or of the wrong type is null. */
export function normalizeAdvanced(raw: unknown): Advanced {
  const r = obj(raw), v = obj(r.values);
  const values = {} as Advanced['values'];
  for (const f of ADVANCED_FIELDS) {
    const x = v[f.key];
    if (f.kind === 'switch') values[f.key] = typeof x === 'boolean' ? x : null;
    else {
      const k = num(x);
      values[f.key] = k !== null && k >= f.min && k <= f.max ? k : null;
    }
  }
  const rc = obj(r.recount), l = rc.last && typeof rc.last === 'object' ? rc.last : null;
  return {
    values,
    recount: {
      pending: rc.pending === true,
      last: l ? { at: isTs(l.at) ? l.at : null, photos: count(l.photos), changed: count(l.changed), requeued: count(l.requeued), full: l.full !== false } : null,
    },
  };
}

/** A drop-down's choices: the usual ones plus the value in use when it isn't one of them, in order. */
export function choicesFor(f: Extract<AdvancedField, { kind: 'pick' }>, current: number | null): Choice[] {
  const all = current !== null && !f.choices.includes(current) ? [...f.choices, current].sort((a, b) => a - b) : f.choices;
  return all.map((value) => ({ value, label: f.say(value) }));
}

/** One line about the recount, never empty. `when` words a time the server sent ("Dec 25, 6:49 PM"). */
export function recountLine(rc: Recount, when: (ts: string) => string): string {
  if (rc.pending) return 'Recount waiting: it runs after the photos being checked now.';
  const l = rc.last;
  if (!l) return 'Not run yet.';
  return (
    `Last run${l.at ? ' ' + when(l.at) : ''}: ${n(l.photos)} ${l.photos === 1 ? 'photo' : 'photos'} checked, ${n(l.changed)} changed` +
    (l.requeued ? `, ${n(l.requeued)} sent back to be checked again` : '') +
    (l.full ? '' : ' (new photos only)') +
    '.'
  );
}

// ---------------------------------------------------------------- Connect your phone (one-time codes, added devices)

/** A one-time pairing code, shown once. The QR picture is a data: address for an <img>, so nothing in it can run. */
export type PairCode = { code: string; expiresIn: number; url: string; qr: string | null };

const CODE_SHAPE = /^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}$/;
export const NO_CODE = "The server didn’t send a code. Try again in a minute.";

/** POST /web/api/pairing/code, cleaned. Throws a plain sentence when there is no usable code in the answer. */
export function normalizePairCode(raw: unknown): PairCode {
  const r = obj(raw), code = text(r.code).toUpperCase();
  if (!CODE_SHAPE.test(code)) throw new Error(NO_CODE);
  const left = num(r.expires_in);
  const svg = text(r.svg);
  return {
    code,
    expiresIn: left !== null && left >= 1 ? Math.min(Math.floor(left), 3600) : 600,
    url: /^https?:\/\/[^\s<>"']+$/i.test(text(r.url)) ? text(r.url) : '',
    qr: /^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(svg) && svg.length < 200000 ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}` : null,
  };
}

export type Device = { id: number; label: string; added: string | null; lastUsed: string | null; thisOne: boolean };
export type Devices = { devices: Device[]; /** Seconds the waiting code still works; 0 when none is waiting. */ codeLeft: number };

const dayOf = (v: unknown): string | null => (typeof v === 'string' && /^\d{4}-\d\d-\d\d/.test(v) && !Number.isNaN(Date.parse(v.slice(0, 10))) ? v.slice(0, 10) : null);

/** GET /web/api/devices, cleaned: rows without a real id are dropped, an id listed twice counts once. */
export function normalizeDevices(raw: unknown): Devices {
  const r = obj(raw);
  const devices: Device[] = [];
  for (const x of Array.isArray(r.devices) ? r.devices : []) {
    const d = obj(x);
    if (!Number.isInteger(d.device_id) || d.device_id < 1 || devices.some((y) => y.id === d.device_id)) continue;
    devices.push({ id: d.device_id, label: text(d.label).slice(0, 80) || 'A device', added: dayOf(d.created_at), lastUsed: dayOf(d.last_used_at), thisOne: d.this === true });
  }
  const left = num(r.code_left);
  return { devices, codeLeft: left !== null && left > 0 ? left : 0 };
}

/** "Added Dec 25 · last used Dec 27" (the day only; `day` words a YYYY-MM-DD). */
export function deviceLine(d: Pick<Device, 'added' | 'lastUsed'>, day: (ymd: string) => string): string {
  const parts = [];
  if (d.added) parts.push(`Added ${day(d.added)}`);
  if (d.lastUsed && d.lastUsed !== d.added) parts.push(`last used ${day(d.lastUsed)}`);
  else if (!d.lastUsed) parts.push('not used yet');
  return parts.join(' · ');
}

/** "9:05" left on a code. */
export const minSec = (s: number) => {
  const t = Number.isFinite(s) && s > 0 ? Math.floor(s) : 0;
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};

// ---------------------------------------------------------------- the calls

export type AdminClient = ReturnType<typeof createAdminClient>;

/** The owner's calls, on the page's own origin with the server's sign-in cookie (no key in the page). */
export function createAdminClient(base: string, http: AdminHttp = defaultHttp) {
  const at = (path: string) => base.replace(/\/+$/, '') + path;
  const opts = (timeoutMs = 20000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  return {
    async animals(): Promise<Animals> {
      return normalizeAnimals(await http.getJson(at('/web/api/admin/species'), opts()));
    },
    /** Save which animals are off; the server relabels the stored photos by itself. */
    async saveAnimalsOff(off: string[]): Promise<void> {
      await http.putJson(at('/web/api/admin/settings'), { species_off: off.filter((k) => SPECIES_KEY.test(k)) }, opts(30000));
    },
    async advanced(): Promise<Advanced> {
      return normalizeAdvanced(await http.getJson(at('/web/api/admin/settings'), opts()));
    },
    /** Save one Advanced setting; answers what the server has now. */
    async saveAdvanced(key: AdvancedKey, value: number | boolean): Promise<Advanced> {
      return normalizeAdvanced(await http.putJson(at('/web/api/admin/settings'), { [key]: value }, opts(60000)));
    },
    async recount(): Promise<Advanced> {
      return normalizeAdvanced(await http.postJson(at('/web/api/admin/recount'), {}, opts()));
    },
    /** A new one-time code for a phone or tablet (any older code stops working). The admin key is never asked for. */
    async pairCode(): Promise<PairCode> {
      return normalizePairCode(await http.postJson(at('/web/api/pairing/code'), {}, opts()));
    },
    async cancelPairCode(): Promise<void> {
      await http.deleteJson(at('/web/api/pairing/code'), opts());
    },
    async devices(): Promise<Devices> {
      return normalizeDevices(await http.getJson(at('/web/api/devices'), opts()));
    },
    async removeDevice(id: number): Promise<void> {
      if (!Number.isInteger(id) || id < 1) throw new Error('No such device.');
      await http.deleteJson(at(`/web/api/devices/${id}`), opts());
    },
  };
}

// ---------------------------------------------------------------- Location & time

export const US_ZONES: [string, string][] = [
  ['America/New_York', 'Eastern (New York)'],
  ['America/Chicago', 'Central (Chicago)'],
  ['America/Denver', 'Mountain (Denver)'],
  ['America/Phoenix', 'Arizona (no daylight saving)'],
  ['America/Los_Angeles', 'Pacific (Los Angeles)'],
  ['America/Anchorage', 'Alaska'],
  ['Pacific/Honolulu', 'Hawaii'],
];
export const CAMERA_CLOCKS = [
  { value: 'local', label: 'Follows daylight saving' },
  { value: 'always_dst', label: 'Stays on daylight time' },
  { value: 'always_std', label: 'Stays on standard time' },
];

export type LocationSettings = {
  /** The saved default location, or null. */
  spot: { lat: number; lon: number } | null;
  tz: string;
  cameraClock: string;
  weather: boolean | null;
  /** "MM-DD" or ''. */
  seasonOpener: string;
  rutPeak: string;
};

const md = (v: unknown): string => {
  const m = /^(\d\d)-(\d\d)$/.exec(typeof v === 'string' ? v : '');
  return m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][+m[1] - 1] ? (v as string) : '';
};

/** The Location & time part of GET or PUT /web/api/admin/settings, cleaned. */
export function normalizeLocation(raw: unknown): LocationSettings {
  const v = obj(obj(raw).values);
  const lat = num(v.lat), lon = num(v.lon);
  const ok = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  return {
    spot: ok ? { lat: lat as number, lon: lon as number } : null,
    tz: /^[A-Za-z_+\-0-9]+(\/[A-Za-z_+\-0-9]+){0,2}$/.test(text(v.tz)) ? text(v.tz) : '',
    cameraClock: CAMERA_CLOCKS.some((c) => c.value === v.camera_clock) ? v.camera_clock : 'local',
    weather: typeof v.weather_enabled === 'boolean' ? v.weather_enabled : null,
    seasonOpener: md(v.season_opener),
    rutPeak: md(v.rut_peak),
  };
}

export type LocationUsed = 'server' | 'cameras' | '';
/** The `location_used` part of GET /web/api/admin/settings; an older server without it: its saved location, if any. */
export function normalizeUsed(raw: unknown): LocationUsed {
  const u = obj(obj(raw).location_used);
  if (u.source === 'cameras') return 'cameras';
  return u.source === 'default' || normalizeLocation(raw).spot ? 'server' : '';
}

/** GET /web/api/admin/timezones, cleaned; the zone in use is always in the list. */
export function normalizeZones(raw: unknown, current = ''): string[] {
  const z = (Array.isArray(raw) ? raw : []).filter((x): x is string => typeof x === 'string' && /^[A-Za-z_+\-0-9]+(\/[A-Za-z_+\-0-9]+){0,2}$/.test(x));
  const out = [...new Set(z)];
  if (current && !out.includes(current)) out.unshift(current);
  return out;
}

/** The time zone list as groups for a drop-down: the United States by the names people use, then every zone. */
export function zoneGroups(zones: string[]): { label: string; zones: { value: string; label: string }[] }[] {
  const us = US_ZONES.filter(([z]) => zones.includes(z)).map(([value, label]) => ({ value, label }));
  const rest = zones.filter((z) => !us.some((u) => u.value === z)).map((z) => ({ value: z, label: z.replace(/_/g, ' ') }));
  return [...(us.length ? [{ label: 'United States', zones: us }] : []), { label: 'All time zones', zones: rest }];
}

/** What changed on the Location & time form, as the PUT body ({} when nothing did). */
export function locationPatch(was: LocationSettings, now: LocationSettings): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (now.spot && (!was.spot || was.spot.lat !== now.spot.lat || was.spot.lon !== now.spot.lon)) Object.assign(body, now.spot);
  if (now.tz && now.tz !== was.tz) body.tz = now.tz;
  if (now.cameraClock !== was.cameraClock) body.camera_clock = now.cameraClock;
  if (now.weather !== null && now.weather !== was.weather) body.weather_enabled = now.weather;
  if (now.seasonOpener !== was.seasonOpener) body.season_opener = now.seasonOpener;
  if (now.rutPeak !== was.rutPeak) body.rut_peak = now.rutPeak;
  return body;
}

export function createLocationClient(base: string, http: Pick<AdminHttp, 'getJson' | 'putJson'> = defaultHttp) {
  const at = (path: string) => base.replace(/\/+$/, '') + '/web/api/admin' + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  return {
    async load(): Promise<{ settings: LocationSettings; zones: string[]; used: LocationUsed }> {
      const [s, z] = await Promise.all([http.getJson(at('/settings'), opts()), http.getJson(at('/timezones'), opts())]);
      const settings = normalizeLocation(s);
      return { settings, zones: normalizeZones(z, settings.tz), used: normalizeUsed(s) };
    },
    /** What a property with no location of its own uses now: the server's, the middle of the camera spots, or none (''). */
    async used(): Promise<LocationUsed> {
      return normalizeUsed(await http.getJson(at('/settings'), opts()));
    },
    async save(body: Record<string, unknown>): Promise<LocationSettings> {
      return normalizeLocation(await http.putJson(at('/settings'), body, opts(60000)));
    },
  };
}
