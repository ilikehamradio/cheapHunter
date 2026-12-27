/**
 * First-run setup in the new pages: what the server says before it has an owner, the claim (the setup code, or the
 * home network), and what the steps need. Everything the server sends is cleaned here; the screen shows only that.
 * After the claim the server has signed this browser in with its cookie, so every later step is an ordinary owner call.
 */
import { COOKIE_SESSION, authHeaders } from '../lib/chf/transport';
import { getJson, patchJson, postJson, putJson } from '../lib/platform/http';

/** Every server route the setup screens call, beyond those of the screens it reuses (the server's contract test mirrors it). */
export const SETUP_ROUTES = [
  'GET /web/api/setup/status',
  'POST /web/api/setup/claim',
  'GET /web/api/setup/info',
  'GET /web/api/setup/check-url',
  'POST /web/api/setup/finish',
  'PUT /web/api/admin/settings',
  'PATCH /api/v1/properties/{property_id}',
  'POST /web/api/admin/sources/test',
  'GET /web/api/admin/species',
  'GET /web/api/pairing',
] as const;

const obj = (x: unknown): Record<string, any> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, any>) : {});
const text = (x: unknown, max = 400): string => (typeof x === 'string' ? x.slice(0, max) : '');
const ZONE = /^[A-Za-z_+\-0-9]+(\/[A-Za-z_+\-0-9]+){0,2}$/;

export type SetupStatus = {
  claimed: boolean;
  /** Claimed, and this browser is signed in as the owner. */
  signedIn: boolean;
  finished: boolean;
  /** Not claimed, and this browser is on the server's home network: no code is needed. */
  home: boolean;
  why: string;
  /** Minutes until a code can be tried again; 0 when not locked. */
  lockedMinutes: number;
};
export function normalizeSetupStatus(raw: unknown): SetupStatus {
  const r = obj(raw), s = typeof r.locked_seconds === 'number' && r.locked_seconds > 0 ? r.locked_seconds : 0;
  return { claimed: r.claimed !== false, signedIn: r.signed_in === true, finished: r.finished === true, home: r.claimed === false && r.home_network === true, why: text(r.why), lockedMinutes: Math.min(1440, Math.ceil(s / 60)) };
}

/** A setup code as typed or pasted (also a whole setup link): letters and digits in threes, or '' when it isn't one. */
export function cleanCode(v: unknown): string {
  const t = String(typeof v === 'string' ? v : '').trim();
  const from = /[?&]code=([^&#\s]+)/.exec(t)?.[1] ?? t;
  const c = from.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length >= 6 && c.length <= 12 ? (c.match(/.{1,3}/g) ?? []).join('-') : '';
}

export type SetupInfo = {
  spot: { lat: number; lon: number } | null;
  tz: string;
  /** The time zone is fixed by the server's own configuration. */
  tzFixed: boolean;
  tzSaved: boolean;
  zones: string[];
  address: string;
  homeAddresses: string[];
  source: string;
  /** The server reads a folder of its own (nothing connected yet). */
  local: boolean;
  spotsAnimals: boolean;
  /** Ask about a drive for the photos: only on a Raspberry Pi, or with a drive plugged in. */
  askDrive: boolean;
  finished: boolean;
};
export function normalizeSetupInfo(raw: unknown): SetupInfo {
  const r = obj(raw);
  const lat = typeof r.lat === 'number' ? r.lat : NaN, lon = typeof r.lon === 'number' ? r.lon : NaN;
  const ok = Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
  const zone = (x: unknown) => (ZONE.test(text(x, 80)) ? text(x, 80) : '');
  const source = text(r.source, 500);
  return {
    spot: ok ? { lat, lon } : null,
    tz: zone(r.tz_env) || zone(r.tz),
    tzFixed: !!zone(r.tz_env),
    tzSaved: r.tz_saved === true,
    zones: [...new Set((Array.isArray(r.zones) ? r.zones : []).filter((z): z is string => typeof z === 'string' && ZONE.test(z)))],
    address: /^https?:\/\/[^\s]+$/i.test(text(r.public_url, 300)) ? text(r.public_url, 300) : '',
    homeAddresses: (Array.isArray(r.home_addresses) ? r.home_addresses : []).filter((a): a is string => typeof a === 'string' && /^[0-9a-f.:]{3,45}$/i.test(a)).slice(0, 5),
    source,
    local: source.startsWith('local:'),
    spotsAnimals: r.detector_installed === true,
    askDrive: obj(r.hardware).is_pi === true || r.drive_present === true,
    finished: r.finished === true,
  };
}

/** The zone to offer first: the saved or fixed one, else this device's own when the server knows it, else the server's. */
export function firstZone(i: Pick<SetupInfo, 'tz' | 'tzFixed' | 'tzSaved' | 'zones'>, device: string): { zone: string; guessed: boolean } {
  if (i.tzFixed || i.tzSaved || !device || !i.zones.includes(device)) return { zone: i.tz, guessed: false };
  return { zone: device, guessed: true };
}

const LOOP = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|.*\.localhost)$/i;
const HOME = /^(10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[^.]+\.local|[^.]+\.lan|[^.]+\.home\.arpa|[a-z0-9-]+)$/i;
const hostOf = (u: string) => {
  try {
    return new URL(u).hostname;
  } catch {
    return '';
  }
};
/** A name only the computer itself can open (localhost). */
export const isLoopHost = (h: string) => LOOP.test(h);
export const isHomeHost = (h: string) => !!h && !LOOP.test(h) && HOME.test(h);
export const isAwayHost = (h: string) => !!h && !LOOP.test(h) && !HOME.test(h);

/** The addresses to offer on "Where will your phone use it?": the one for home Wi-Fi and the one for anywhere ('' = ask). */
export function phoneAddresses(i: Pick<SetupInfo, 'address' | 'homeAddresses'>, page: { origin: string; protocol: string; hostname: string; port: string }): { home: string; away: string; first: 'home' | 'away' } {
  const saved = hostOf(i.address);
  const home = isHomeHost(saved) ? i.address : isHomeHost(page.hostname) ? page.origin : i.homeAddresses[0] ? `${page.protocol}//${i.homeAddresses[0]}${page.port ? `:${page.port}` : ''}` : '';
  const away = isAwayHost(saved) ? i.address : page.protocol === 'https:' && isAwayHost(page.hostname) ? page.origin : '';
  return { home, away, first: isAwayHost(saved) || (!i.address && away) ? 'away' : 'home' };
}

export type Found = { ok: boolean; error: string; photos: number; cameras: { name: string; photos: number }[] };
export function normalizeFound(raw: unknown): Found {
  const r = obj(raw);
  const cameras = Object.entries(obj(r.cameras))
    .filter(([k, n]) => k && typeof n === 'number' && n >= 0)
    .slice(0, 200)
    .map(([name, photos]) => ({ name: name.slice(0, 80), photos: Math.floor(photos as number) }));
  return { ok: r.ok === true, error: text(r.error, 500), photos: typeof r.photos === 'number' && r.photos > 0 ? Math.floor(r.photos) : 0, cameras };
}

/** The ways photos get in, easiest first, and the screen each one opens when setup is done. */
export const WAYS = [
  { key: 'upload', title: 'Upload them from this phone or computer', body: 'Pick photos, or a whole SD card’s folder. They’re kept on this server.', to: '/forecast/upload' },
  { key: 'sd', title: 'Put the cameras’ SD cards into the server', body: 'It copies new photos by itself.', to: '/settings/photos' },
  { key: 'sftp', title: 'Copy them over my home network', body: 'With a file-copy app on a phone or computer.', to: '/settings/photos' },
  { key: 'source', title: 'They’re on a NAS or in the cloud', body: 'Your own NAS, Nextcloud, cloud storage or a share link. The server only reads them.', to: '/settings/photos/add' },
] as const;
export type Way = (typeof WAYS)[number]['key'] | '';
export const afterSetup = (way: string): string => WAYS.find((w) => w.key === way)?.to ?? '/forecast';

/** The words for the first property's rut date on the last screen, or null. */
export function rutWords(raw: unknown): { label: string; date: string } | null {
  const r = obj(obj(raw).rut), label = text(r.label, 200);
  return label ? { label: label[0].toUpperCase() + label.slice(1), date: text(r.peak_text, 40) } : null;
}

const KEY_TIP = 'Keep this somewhere safe, like a password manager, and share it with no one. It signs in a browser or the app as the owner.';

/** The text of the key file the owner saves: the key, the server it opens and what to do with it. No other data. */
export const keyFileText = (key: string, where: string) =>
  `CheapHunter Forecast\nAdmin access key: ${key}\nServer: ${where}\n\n${KEY_TIP}\n`;

/**
 * Print the key on a page of its own (SetupPage's print styles leave everything else out). The sheet is taken out of
 * the page once printing is over, or by the caller (the function it answers).
 */
export function printKey(key: string, where: string): () => void {
  document.getElementById('keyprint')?.remove();
  const sheet = document.createElement('div');
  sheet.id = 'keyprint';
  const add = (tag: string, text: string, cls = '') => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (cls) el.className = cls;
    sheet.appendChild(el);
  };
  add('h1', 'CheapHunter Forecast');
  add('h2', 'Admin access key');
  add('p', key, 'k');
  add('p', `Server: ${where}`);
  add('p', KEY_TIP);
  document.body.appendChild(sheet);
  document.body.classList.add('printkey');
  const done = () => {
    document.body.classList.remove('printkey');
    sheet.remove();
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
  return done;
}

export type SetupHttp = { getJson: typeof getJson; postJson: typeof postJson; putJson: typeof putJson; patchJson: typeof patchJson };

export function createSetupClient(base: string, http: SetupHttp = { getJson, postJson, putJson, patchJson }) {
  const at = (path: string) => base.replace(/\/+$/, '') + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  return {
    status: async () => normalizeSetupStatus(await http.getJson(at('/web/api/setup/status'), opts(8000))),
    /** With the code, or without one from the server's home network. The server signs this browser in (its cookie). */
    claim: async (code: string) => void (await http.postJson(at('/web/api/setup/claim'), code ? { code } : {}, opts())),
    info: async () => normalizeSetupInfo(await http.getJson(at('/web/api/setup/info'), opts())),
    /** The server's and the first property's location, rounded to about a kilometer; answers the rut words. */
    saveSpot: async (lat: number, lon: number) => {
      const body = { lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100 };
      await http.putJson(at('/web/api/admin/settings'), body, opts(60000));
      return rutWords(await http.patchJson(at('/api/v1/properties/1'), body, opts(60000)).catch(() => null));
    },
    saveZone: async (tz: string) => void (await http.putJson(at('/web/api/admin/settings'), { tz }, opts(60000))),
    checkAddress: async (url: string) => {
      const r = obj(await http.getJson(at(`/web/api/setup/check-url?url=${encodeURIComponent(url)}`), opts()));
      return { problem: text(r.problem, 600), warning: text(r.warning, 600) };
    },
    saveAddress: async (url: string) => void (await http.putJson(at('/web/api/admin/settings'), { public_url: url }, opts())),
    found: async (source: string) => normalizeFound(await http.postJson(at('/web/api/admin/sources/test'), { source }, opts(300000))),
    finish: async () => void (await http.postJson(at('/web/api/setup/finish'), {}, opts())),
  };
}
