/**
 * Your own CheapHunter Forecast server (self-hosted; see its README): pairing, the API client and the
 * offline copy of the last forecast.
 *
 * Nothing here talks to any server until you pair one. A new server's first-run setup link (/setup?code=...) is
 * recognized and opened in the browser, never fetched (see parseSetupLink). Pairing data is the JSON in the server's QR code
 * ({v, kind, url, token, role, fp?}), or the URL and key typed by hand. The key is sent as
 * `Authorization: Bearer <key>` (the server also takes `X-API-Token`).
 *
 * The server is the source of truth for what a key may do: after pairing, GET /api/v1/whoami says whether it's
 * the admin token or a read-only share key, and the server refuses anything else anyway. The QR's role is only a
 * hint used until whoami answers.
 *
 * Connections: https is always tried first, at pairing and quietly in the background once per launch for a server
 * reached over http. Plain http is used only with the user's agreement, asked once when pairing (or when the
 * address changes) and kept in the database for that exact origin; nothing is sent with the key over http before
 * that. A server that has worked over https never falls back to http: if https breaks and plain http answers,
 * the server is blocked until https works again (or you pair again).
 *
 * Photos: only on the Season log screen (lib/serverPhotos.ts), and only for the admin access key or a share key the server
 * gave the opt-in "photos" scope. The server decides which photos a key may open; the app keeps them in memory only.
 */
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { reactive } from 'vue';
import { kvDeletePrefix, kvGet, kvKeys, kvRename, kvSet, kvTrimPrefix } from './db';
import { inspectUrl, riskOf } from './platform/homeNetwork';
import { deleteJson, getJson, HttpError, InsecureRefused, patchJson, postJson, putJson, setInsecureOriginCheck } from './platform/http';
import { clearServerPage, openServerPage } from './platform/serverPage';
import { normalizeFacing, normalizeFov } from './facing';
import { cap, hourSpan, oddsLead, oddsWords, qOfRatio, weatherWords } from './plainWords';
import { authHeaders, keyHeaders } from './chf/transport';

export type Role = 'admin' | 'share';

/** What the server's pairing QR code holds. */
export type PairingPayload = {
  v: 1;
  kind: 'cheaphunter-forecast';
  url: string;
  token: string;
  role?: Role;
  /** Certificate fingerprint for self-signed servers. Not supported: https needs a real certificate. */
  fp?: string;
  /** The scheme written in the address, if any. An explicit https:// never falls back to http. */
  explicit?: 'https' | 'http';
  /**
   * A one-time pairing code (the server's Add another device, XXXX-XXXX-XXXX) instead of a key: pair() swaps it for
   * this device's own key (POST /api/v1/pair/redeem). token is '' until then.
   */
  code?: string;
};

export type WhoAmI = {
  role: Role;
  key_id?: number;
  label?: string;
  scopes?: string[];
  /** Share keys: 'privileged', one step below the admin (lib/shareAccess); anything else is a Standard key. */
  tier?: string;
  /** Share keys limited to some properties (newer servers); null: no property limit. */
  properties?: number[] | null;
  /** null: every camera. */
  cameras?: string[] | null;
};

/** The pairing saved on this phone. */
export type ServerPairing = {
  url: string;
  token: string;
  role: Role;
  /** Share keys: the label the admin gave it, and what it may read. */
  label?: string;
  scopes?: string[];
  tier?: string;
  properties?: number[] | null;
  cameras?: string[] | null;
  pairedAt: number;
  /** When whoami last confirmed the role. */
  checkedAt?: number;
  /** Plain http: the warning level shown and when the user agreed (the agreement itself is in the database). */
  insecure?: { level: 'home' | 'public'; agreedAt: number };
};

// ---------------------------------------------------------------- the forecast response (GET /api/v1/forecast)

export type ForecastWindow = {
  start: string;
  end: string;
  /**
   * Chance of at least one visit in the window, 0..1. null (newer servers): not checked against enough of the
   * owner's photos for a percentage yet; ratio still ranks it.
   */
  p: number | null;
  /** How many times better than a usual 2-hour sit (newer servers, with what the server's own check found). */
  ratio?: number;
  /** The chance as a whole percentage, 1..99, or null like p (newer servers). */
  pct?: number | null;
  /** An honest range around pct ("about 15–43%"), whole percentages, when the server sends one (newer servers). */
  pct_low?: number | null;
  pct_high?: number | null;
  /** The past record (newer servers): how many of the past sits like this one had a visit, of how many. */
  record_hits?: number | null;
  record_sits?: number | null;
  /** What the card's right column leads with (newer servers): the %, the past record or the reason. */
  headline?: 'pct' | 'record' | 'reason' | null;
  /** The past record in full ("Seen on 4 of the 12 past days your cameras ran 6–8 AM this season"), or why there is none. */
  record_basis?: string | null;
  record_reason?: string | null;
  /**
   * Newer servers: what record_hits/record_sits count. "recent": the last 4 weeks through record_through; "season":
   * the whole season so far (too few recent days); null: no record. Never call a season count "the last 4 weeks".
   */
  record_period?: 'recent' | 'season' | null;
  record_through?: string | null;
  /** Newer servers: the whole-season count, for the small print, and the same in words. */
  season_hits?: number | null;
  season_sits?: number | null;
  season_basis?: string | null;
  /** Newer servers: this sit's own reason there's no % (only a sit at a property without a location says no_location). */
  pct_reason?: 'no_location' | 'checking' | 'more_weeks' | 'part' | 'not_reliable' | null;
  /** Multi-property servers only. */
  property_id?: number;
  property?: string;
};

/** How often the animal came in a part of the day (newer servers). Shown through partLines (deerTimes.ts), which checks every field. */
export type OddsPart = {
  start: string;
  end: string;
  /** A visit on `hits` of the last `days` days a camera ran in these hours: the share shown is this count's. */
  hits: number;
  days: number;
  /** hits out of days in whole percent, and where the real share lies about 8 times out of 10. */
  pct?: number;
  low?: number;
  high?: number;
  basis?: string | null;
  trend?: 'up' | 'down' | 'steady' | null;
  before_hits?: number | null;
  before_days?: number | null;
  trend_basis?: string | null;
  property_id?: number;
  property?: string;
};
/** One of the last 14 days: the clock hours any camera ran ([from, to), [] for none), its shooting light and its visits. */
export type RecentDay = { date: string; light_start?: string | null; light_end?: string | null; running?: [number, number][]; visits?: { ts: string; daylight?: boolean; property_id?: number }[]; /** Absent on older servers */ moon?: FactDay['moon'] };
/** One of the coming days: weather, wind and shooting light only. */
export type FactDay = {
  date: string;
  light_start?: string | null;
  light_end?: string | null;
  temp?: number | null;
  temp_low?: number | null;
  temp_high?: number | null;
  sky?: string | null;
  wind?: number | null;
  wind_mph?: number | null;
  wind_dir?: string | number | null;
  flag?: string | null;
  /** 1 = best by the server's own model: only for the "Best first" order. Absent on older servers. */
  rank?: number | null;
  /** The day's best 2 hours by the same model, inside shooting light; null: none. Absent on older servers. */
  best?: { start?: string | null; end?: string | null } | null;
  /** When the moon is overhead, underfoot, rises and sets that day (null: it doesn't). Absent on older servers. */
  moon?: { phase?: string | null; overhead?: string | null; underfoot?: string | null; rise?: string | null; set?: string | null } | null;
};
/** What the cameras saw, and the week's weather (newer servers; older ones send no `odds`). */
export type ForecastFacts = {
  odds?: { morning?: OddsPart | null; midday?: OddsPart | null; evening?: OddsPart | null } | null;
  odds_note?: string | null;
  odds_reason?: string | null;
  odds_through?: string | null;
  days?: FactDay[];
  /** Newest first; [] for a share key that may not see when animals came (and last_daylight null). */
  recent?: RecentDay[] | null;
  last_daylight?: { ts: string; property_id?: number } | null;
  /** By clock hour, over the same 3 weeks as `odds`: a visit on `hits` of the `days` days a camera ran through that hour. */
  by_hour?: { hour: number; hits: number; days: number }[] | null;
  /** How often it came with the moon and weather each way (moonWeather.ts). Absent on older servers. */
  conditions?: unknown;
};

export type Heat = 'cold' | 'usual' | 'warm' | 'hot';

export type AnimalForecast = ForecastFacts & {
  name: string;
  n_visits?: number;
  /** Usual hourly chance in shooting light. */
  usual?: number;
  /** Visits in the season, as the Season log counts them (servers from QA round 2 on). */
  visits?: number;
  /** Visits a day over the season and the last 2 weeks (older servers: hours with a visit a day). */
  season_per_day?: number;
  recent_per_day?: number;
  /** p: null when the server has no reliable percentage yet; ratio (times usual) and q (the web's color band, 1-5) still rank and color it. */
  hours?: { ts: string; p: number | null; ratio?: number; q?: number; heat?: Heat }[];
  windows: ForecastWindow[];
  /** Newer servers: a usual 2-hour sit's chance, how the 2 hours of a sit are linked, and the "times better" shrink. */
  usual_sit?: number;
  sit_k?: number;
  ratio_power?: number;
  /** Newer servers: false while its percentages aren't reliable yet (then p is null), with pct_note saying why. */
  show_pct?: boolean;
  pct_note?: string | null;
  /**
   * Newer servers: why there's no percentage in a word (no_location, checking, more_weeks, not_reliable); null when
   * shown. no_location: no location is set for sunrise, sunset and weather (the owner fixes it in Location & time).
   */
  pct_reason?: 'no_location' | 'checking' | 'more_weeks' | 'part' | 'not_reliable' | null;
  /** Newer servers: "how often it was right" from the self-check's replay; null without enough checked data. */
  accuracy_note?: string | null;
  /** Newer servers: the chance of a visit in a day (lib/accuracy.ts dayChanceOf), and why there's none. */
  day_chance?: unknown;
  day_note?: unknown;
};

export type ForecastHour = {
  ts: string;
  light?: string;
  shooting_light?: boolean;
  temp_f?: number | null;
  wind_mph?: number | null;
  /** Where the wind blows from (newer servers): "NW". */
  wind_dir?: string | number | null;
  precip_in?: number | null;
  cloud_pct?: number | null;
  pressure_inhg?: number | null;
  moon?: string | number | null;
};

export type PropertyForecast = {
  property_id: number;
  name: string;
  location_set?: boolean;
  /** Newer servers: this property's own "checked through" hour and what waits (see ForecastResponse). */
  fit_through?: string | null;
  fit_hours_left_out?: number;
  cameras_left_out?: number;
  cameras?: { camera: string; name: string }[];
  notes?: string[];
  hours?: ForecastHour[];
  animals?: Record<string, ForecastFacts & { hours?: AnimalForecast['hours']; windows: ForecastWindow[] }>;
};

export type ForecastResponse = {
  /** ok | building | no_data | not_enough_visits (others may come later). */
  status?: string;
  built_at?: string;
  data_as_of?: string;
  animals: Record<string, AnimalForecast>;
  hours: ForecastHour[];
  notes?: string[];
  /** Newer servers: one block per property in the selection. */
  properties?: PropertyForecast[];
  /** Newer servers: what the forecast covers. */
  selection?: { all?: boolean; cameras?: string[]; properties?: number[] };
  /** Newer servers: the forecast's own check against the photos; pending while the first one runs. */
  self_check?: { pending?: boolean; checked_at?: string | null; eta_minutes?: number };
  /** Newer servers: some property in the selection has no location (no sunrise, sunset, weather or week forecast). */
  location_missing?: boolean;
  /**
   * Newer servers, when a camera's newer photos aren't in yet (often a card not pulled): the hour the forecast
   * learns from and is checked through (null: nothing waits), how many running hours and cameras are left out for
   * now, and the same in a plain sentence to show as sent. Dates and counts only. Older servers send none of these.
   */
  fit_through?: string | null;
  fit_hours_left_out?: number;
  cameras_left_out?: number;
  fit_note?: string | null;
  /** Newer servers, admin access key only: the cameras that are behind and the day of each one's newest photo, to show as sent. */
  behind_note?: string | null;
  /**
   * Newer servers, admin access key only, beside fit_note: what the owner can do when that card will never come ("Took
   * that camera down? Log it and the check catches up."), to show as sent with a way to the visit form.
   * null: nothing to do. A share key always gets null. Servers that send the field at all (even null) also take the
   * visit kind "removed" (Took the camera down); older ones send neither.
   */
  fit_hint?: string | null;
  /** Newer servers: a camera moved or put up, or a feeder started, in the last 2 weeks: {date, kind, text}; null: none. */
  setup_changed?: unknown;
  /** Newer servers: the camera and feeder events it takes (see eventKinds). */
  event_kinds?: unknown;
};

/**
 * A camera in GET /api/v1/properties. The admin access key also gets where it is and which way it faces (lat, lon, facing:
 * null when not set; servers older than the facing field leave `facing` out). The app keeps those for the admin access key
 * only: they're dropped for share keys whatever a server sends (normalizeProperties).
 */
export type ServerCamera = { camera: string; name: string; lat?: number | null; lon?: number | null; facing?: number | null; fov?: number | null; range_m?: number | null };

/** GET /api/v1/properties (newer servers only). */
export type ServerProperty = {
  property_id: number;
  name: string;
  cameras: ServerCamera[];
  default?: boolean;
};

export type ServerStatus = {
  /** false: the animal models aren't on the server, so no photo is checked. Missing on older servers. */
  detector_installed?: boolean;
  version?: string;
  data_as_of?: string | null;
  forecast_built_at?: string | null;
  queue?: { pending?: number; done?: number; errors?: number; duplicates?: number };
  cameras?: { camera: string; name: string; photos?: number; last_photo?: string | null }[];
  location_set?: boolean;
  /**
   * Photos at the top of a storage (no camera folder) the server won't read until the owner picks their camera:
   * {total, storages: [{storage, photos}]}. Newer servers only.
   */
  waiting_for_camera?: { total?: number; storages?: { storage: number; photos: number }[] } | number;
  [k: string]: unknown;
};

export type Selection = { properties?: number[]; cameras?: string[] };

// ---------------------------------------------------------------- pairing payload

const KIND = 'cheaphunter-forecast';

export class PairingError extends Error {}
/** The user said no to plain http, or wasn't asked: nothing was sent with the key, nothing was saved. */
export class PairingCanceled extends Error {}
/** The address answered, but not as a CheapHunter Forecast server. */
export class NotForecastServer extends Error {}

/** The forecast server's step-by-step setup guide (its own GitHub repo), linked from the forecast screens. */
export const FORECAST_SETUP_GUIDE_URL = 'https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/setup-guide.md';

export const BAD_SCHEME = 'The server address must start with https:// or http://, or leave the prefix out.';
export const MISTYPED_SCHEME =
  'The start of the address is mistyped: write https:// (a colon and two slashes), e.g. https://forecast.example.com, or leave the prefix out.';

/**
 * Check a server address and tidy it: https:// or http:// or no prefix (read as https://, and tried that way
 * first); no user name; no trailing slash. Disguised hosts (hex or integer IPv4, user@host, backslashes) are
 * refused. `explicit` says which scheme was written, if any: an explicit https:// never falls back to http.
 */
export function parseServerAddress(raw: string): { url: string; explicit?: 'https' | 'http' } {
  let s = String(raw ?? '').trim();
  if (!s) throw new PairingError('Enter the server address.');
  if (/^[^/?#]*@/.test(s.replace(/^[a-z][a-z0-9+.-]*:\/\//i, ''))) throw new PairingError('Leave the user name and password out of the address.');
  // a colon followed by digits is a port (host:8443), not a scheme
  const scheme = /^([a-z][a-z0-9+.-]*):(?!\d)/i.exec(s)?.[1]?.toLowerCase();
  if (scheme !== undefined && scheme !== 'https' && scheme !== 'http') throw new PairingError(BAD_SCHEME);
  // a mistyped prefix (http//host, https:/host, http:host) would otherwise be read as a host named "http"
  if (scheme === undefined ? /^https?\/\/?/i.test(s) : !/^[a-z]+:\/\//i.test(s)) throw new PairingError(MISTYPED_SCHEME);
  if (scheme === undefined) s = `https://${s}`;
  const r = inspectUrl(s);
  if (!r.ok) {
    if (r.problem === 'user-info') throw new PairingError('Leave the user name and password out of the address.');
    if (r.problem === 'disguised-host') throw new PairingError('Write the address as a name or a normal IP address (four numbers with dots).');
    if (r.problem === 'scheme') throw new PairingError(BAD_SCHEME);
    throw new PairingError("That isn't a web address.");
  }
  const url = `${r.url.origin}${r.url.pathname.replace(/\/+$/, '')}`;
  return scheme ? { url, explicit: scheme as 'https' | 'http' } : { url };
}

/** The tidied address (see parseServerAddress). */
export const normalizeServerUrl = (raw: string) => parseServerAddress(raw).url;

function checkToken(raw: unknown): string {
  const t = String(raw ?? '').trim();
  if (!t) throw new PairingError('Enter the access key.');
  if (t.length > 512 || /\s/.test(t)) throw new PairingError("That key doesn't look right: copy it again.");
  return t;
}

const withAddress = (p: Omit<PairingPayload, 'url' | 'explicit'>, raw: unknown): PairingPayload => {
  const a = parseServerAddress(String(raw ?? ''));
  return a.explicit ? { ...p, url: a.url, explicit: a.explicit } : { ...p, url: a.url };
};

/**
 * Read pairing data: the QR code's JSON (scanned or pasted), or a pasted line with the address and key
 * separated by a space or new line. Throws a PairingError saying what's wrong.
 */
export function parsePairing(text: string): PairingPayload {
  let s = String(text ?? '').trim();
  if (!s) throw new PairingError('Nothing to read.');
  // a whole message from the Share sheet ("Here's a read-only key... {json}"): read the pairing data in it
  const at = s.indexOf('{');
  if (at > 0 && s.includes(`"${KIND}"`) && s.lastIndexOf('}') > at) s = s.slice(at, s.lastIndexOf('}') + 1);
  if (s.startsWith('{')) {
    let d: any;
    try {
      d = JSON.parse(s);
    } catch {
      throw new PairingError("That isn't valid pairing data: copy the whole code again.");
    }
    if (!d || typeof d !== 'object' || d.kind !== KIND) throw new PairingError("That isn't a CheapHunter Forecast pairing code.");
    if (d.v !== 1) throw new PairingError('This pairing code is from a newer server version. Update Cheap Hunter.');
    if (d.role !== undefined && d.role !== 'admin' && d.role !== 'share') throw new PairingError('Unknown key type in the pairing code.');
    if (d.token === undefined && typeof d.code === 'string') {
      const code = normalizePairCode(d.code);
      if (!code) throw new PairingError(BAD_PAIR_CODE);
      return withAddress({ v: 1, kind: KIND, token: '', code, role: 'admin' }, d.url);
    }
    const out = withAddress({ v: 1, kind: KIND, token: checkToken(d.token) }, d.url);
    if (d.role) out.role = d.role;
    if (typeof d.fp === 'string' && d.fp) out.fp = d.fp;
    return out;
  }
  const parts = s.split(/\s+/);
  if (parts.length === 2 && !parts[0].startsWith('{')) return manualPairing(parts[0], parts[1]);
  throw new PairingError("That isn't a CheapHunter Forecast pairing code.");
}

/** Pairing from an address and key typed by hand (or a pairing code). The role comes from the server (whoami). */
export function manualPairing(url: string, token: string): PairingPayload {
  const code = normalizePairCode(token);
  if (code) return withAddress({ v: 1, kind: KIND, token: '', code, role: 'admin' }, url);
  return withAddress({ v: 1, kind: KIND, token: checkToken(token) }, url);
}

// ---------------------------------------------------------------- pairing codes (the server's Add another device)

/**
 * A one-time pairing code: 12 characters of Crockford's base32 shown as XXXX-XXXX-XXXX. Dashes, spaces and case
 * don't matter; O reads as 0, I and L as 1 (as the server does). Works once, for 10 minutes. The server gives this
 * device its own key for it, never the admin key.
 */
export function normalizePairCode(raw: string): string | null {
  const s = String(raw ?? '').trim();
  if (s.length > 40) return null;
  const c = s.toUpperCase().replace(/[-\s]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (c.length !== 12 || [...c].some((x) => !SETUP_ALPHABET.includes(x))) return null;
  return `${c.slice(0, 4)}-${c.slice(4, 8)}-${c.slice(8)}`;
}

export const BAD_PAIR_CODE = "That pairing code doesn't look right. It's 12 letters and numbers, like XXXX-XXXX-XXXX: make a new one on the server.";
/** Device keys (from a pairing code) start with this; the app forgets its key on the server when it disconnects. */
const DEVICE_PREFIX = 'chd_';

/** Swap a pairing code for this device's own key, once. Throws the server's words when it's used, ran out or wrong. */
async function redeemCode(url: string, code: string): Promise<string> {
  const r = await postJson(apiBase(url) + '/pair/redeem', { code, name: 'CheapHunter app' }, { headers: { Accept: 'application/json' }, timeoutMs: TIMEOUT });
  const token = typeof r?.token === 'string' ? r.token : '';
  if (!token) throw new Error("The server didn't send a key for this device.");
  return token;
}

/**
 * What the Disconnect box says. A device paired with a pairing code has its own key, and disconnecting removes that
 * key on the server (forgetDevice), so the box must not say the server is left alone. Any other key (the admin
 * access key, a share key) is only forgotten by the app and keeps working.
 */
export function disconnectWords(p: Pick<ServerPairing, 'token'> | null | undefined): string {
  const forgets = 'Cheap Hunter forgets the address, the key and the saved forecast.';
  if (typeof p?.token === 'string' && p.token.startsWith(DEVICE_PREFIX))
    return `${forgets} This device's key is also removed from your server, so connecting again needs a new pairing code. Nothing else on the server changes. If the server can't be reached right now, remove this device there later (Settings → Connect your phone).`;
  return `${forgets} Nothing on the server changes and the key still works, so you can connect again with it later.`;
}

/** Best effort, quickly: a device key from a pairing code stops working when the app disconnects from it. */
async function forgetDevice(p: ServerPairing | null | undefined) {
  if (!p || hosted || !p.token.startsWith(DEVICE_PREFIX)) return;
  try {
    await deleteJson(apiBase(p.url) + '/pair', { headers: authHeaders(p.token), timeoutMs: DOWNGRADE_TIMEOUT });
  } catch {
    // offline or an older server: the owner can remove it under Connect your phone
  }
}

// ---------------------------------------------------------------- first-run setup links

/**
 * A new server is unclaimed until its owner opens the one-time setup link it prints (container log, installer):
 * `https://<host>/setup?code=XXX-XXX-XXX`. That's for the browser, not for pairing: the app only recognizes it,
 * explains, and opens it in the system browser. It never fetches it and never sends a key to it.
 *
 * The code is 9 characters of Crockford's base32 (no I, L, O or U), shown in groups of three; dashes and spaces
 * are optional, case doesn't matter, and O is read as 0, I and L as 1 (as the server does).
 */
export const SETUP_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

export const SETUP_MESSAGE = "This server isn't set up yet. Finish setup in your browser, then scan the pairing code it shows.";
/** For a server whose API answers "setup not finished": the user has no link in hand. */
export const SETUP_REQUIRED_MESSAGE = `${SETUP_MESSAGE} Open the setup link from the server's log or the installer.`;
/**
 * Plain-http setup links are refused, not opened. The code in the link makes whoever uses it first the server's
 * admin, so it shouldn't cross the network unencrypted, and the app's http agreements are only for sending the
 * pairing key to one origin: borrowing them for a browser link would blur what the user agreed to.
 */
export const SETUP_HTTP_MESSAGE =
  "This setup link uses plain http, which isn't encrypted, so Cheap Hunter won't open it: anyone on the network could " +
  'read the one-time setup code and take over the server. On your home network you can type the link into your ' +
  "browser yourself, or set up https first (see the server's docs/reverse-proxy.md).";
export const SETUP_PLACEHOLDER_MESSAGE = "Replace YOUR-SERVER-ADDRESS in the setup link with your server's address, then try again.";
export const SETUP_BAD_CODE =
  "The setup code in that link doesn't look right. It's 9 letters and numbers, like XXX-XXX-XXX: copy the link again from the server's log or the installer.";

export type SetupLink = {
  /** What gets opened: rebuilt from the parts that matter (origin, path, code), nothing else from the input. */
  url: string;
  host: string;
  /** XXX-XXX-XXX; absent for a bare /setup link (the server's setup page then works only from its home network). */
  code?: string;
  /** Plain http: refused (SETUP_HTTP_MESSAGE). */
  http: boolean;
};

/** A setup code in its canonical form (XXX-XXX-XXX), or null if it isn't one. */
export function normalizeSetupCode(raw: string): string | null {
  const s = String(raw ?? '')
    .toUpperCase()
    .replace(/[-\s]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (s.length !== 9 || [...s].some((c) => !SETUP_ALPHABET.includes(c))) return null;
  return `${s.slice(0, 3)}-${s.slice(3, 6)}-${s.slice(6)}`;
}

/** Whether the text is meant as a setup link: an address whose path ends in /setup. */
const looksLikeSetup = (s: string) => !/\s/.test(s) && !s.startsWith('{') && /^[^?#]*[^/?#]\/setup\/?(?:[?#]|$)/i.test(s);

/**
 * Read a setup link (scanned, pasted or typed). Returns null when the text isn't one at all (so it can be read
 * as pairing data instead); throws a PairingError when it's a setup link that can't be used (a bad address, a
 * malformed code, the installer's placeholder address).
 */
export function parseSetupLink(text: string): SetupLink | null {
  const s = String(text ?? '').trim();
  if (!looksLikeSetup(s)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):(?!\d)/i.exec(s)?.[1]?.toLowerCase();
  if (scheme !== undefined && scheme !== 'https' && scheme !== 'http') return null;
  const q = s.indexOf('?');
  const { url: base } = parseServerAddress(q < 0 ? s.replace(/#.*$/, '') : s.slice(0, q)); // throws on a bad address
  const u = new URL(base);
  if (u.hostname.toLowerCase() === 'your-server-address') throw new PairingError(SETUP_PLACEHOLDER_MESSAGE);
  const params = new URLSearchParams(q < 0 ? '' : s.slice(q + 1).replace(/#.*$/, ''));
  let code: string | undefined;
  if (params.has('code')) {
    const c = normalizeSetupCode(params.get('code') ?? '');
    if (!c) throw new PairingError(SETUP_BAD_CODE);
    code = c;
  }
  return { url: `${base}${code ? `?code=${code}` : ''}`, host: u.host, http: u.protocol === 'http:', ...(code ? { code } : {}) };
}

/** What the pairing screen was given: a setup link to open in the browser, or pairing data. */
export type PairingInput = { kind: 'setup'; link: SetupLink } | { kind: 'pairing'; payload: PairingPayload };

/** A scanned or pasted text: a setup link first, else pairing data. Throws a PairingError saying what's wrong. */
export function readPairingInput(text: string): PairingInput {
  const link = parseSetupLink(text);
  return link ? { kind: 'setup', link } : { kind: 'pairing', payload: parsePairing(text) };
}

/** The address and key typed by hand: a setup link in the address box is recognized too (the key is ignored). */
export function readManualInput(url: string, token: string): PairingInput {
  const link = parseSetupLink(url);
  return link ? { kind: 'setup', link } : { kind: 'pairing', payload: manualPairing(url, token) };
}

/** The server's API while it's unclaimed: 503 (or 403) with {"setup_required": true}. */
export const isSetupRequired = (e: unknown) =>
  e instanceof HttpError && (e.status === 503 || e.status === 403) && e.body?.setup_required === true;

// ---------------------------------------------------------------- replacing a pairing

/** The same server, whatever the scheme: same host, port and path. */
export function sameServer(a: string, b: string): boolean {
  try {
    const x = new URL(a),
      y = new URL(b);
    return x.host.toLowerCase() === y.host.toLowerCase() && x.pathname.replace(/\/+$/, '') === y.pathname.replace(/\/+$/, '');
  } catch {
    return false;
  }
}

/** The question before pairing over an existing pairing, worded for what actually changes. */
export function replaceQuestion(current: Pick<ServerPairing, 'url' | 'token'>, next: Pick<PairingPayload, 'url' | 'token'>): { header: string; message: string; ok: string } {
  if (!sameServer(current.url, next.url))
    return { header: 'Replace the paired server?', message: `Cheap Hunter is paired with ${current.url}. Pair with ${next.url} instead?`, ok: 'Replace' };
  if (current.token !== next.token)
    return { header: 'Use the new key?', message: `Use this new key for ${current.url}? Cheap Hunter stops using the old one on ${thisDevice()}.`, ok: 'Use new key' };
  return { header: 'Pair again?', message: `Cheap Hunter is already paired with ${current.url} using this key. Check it and pair again?`, ok: 'Pair again' };
}

/** The server decides; the QR's role is a fallback; with neither, assume the least: read-only. */
export function resolveRole(who: Partial<WhoAmI> | null | undefined, hint?: Role): Role {
  if (who?.role === 'admin' || who?.role === 'share') return who.role;
  return hint ?? 'share';
}

// ---------------------------------------------------------------- plain-http agreements

/**
 * The user's agreement to send the key over plain http, kept in the database and tied to one exact origin
 * (scheme, host and port). Asked only when pairing, or when the address changes; never again for the same origin,
 * whatever happens to the connection. The HTTP client refuses to send a key to any other http origin.
 */
export type HttpAgreement = { origin: string; level: Risk; agreedAt: number };
export type Risk = 'home' | 'public';

const CONSENT_PREFIX = 'forecast-http-consent:';

export async function getHttpAgreement(origin: string): Promise<HttpAgreement | null> {
  const r = await kvGet<HttpAgreement>(CONSENT_PREFIX + origin);
  return r?.value && r.value.origin === origin ? r.value : null;
}

async function saveHttpAgreement(origin: string, level: Risk): Promise<HttpAgreement> {
  const a = { origin, level, agreedAt: Date.now() };
  await kvSet(CONSENT_PREFIX + origin, a);
  return a;
}

/** Forget every agreement except the one for `keep`. */
async function clearHttpAgreements(keep?: string) {
  const kept = keep ? await getHttpAgreement(keep) : null;
  await kvDeletePrefix(CONSENT_PREFIX);
  if (kept) await kvSet(CONSENT_PREFIX + kept.origin, kept);
}

setInsecureOriginCheck(async (origin) => !!(await getHttpAgreement(origin)));

/** What the warning before using plain http says: mild on a home network, strong anywhere else. */
export type InsecurePrompt = { origin: string; host: string; level: Risk; httpsError: string };
export type ConfirmInsecure = (p: InsecurePrompt) => Promise<boolean>;

export function insecureWarning(p: InsecurePrompt): { header: string; message: string; steps: 1 | 2 } {
  if (p.level === 'home')
    return {
      header: 'Use an unencrypted connection?',
      message: `${p.host} didn't answer over https, but it does over plain http. This connection isn't encrypted. That's usually fine on your home network.`,
      steps: 1,
    };
  return {
    header: 'Unencrypted connection: not safe on the internet',
    message:
      `${p.host} only answers over plain http. Over http, anyone between you and the server (public Wi-Fi, ` +
      'your carrier, the hosting network) can read your access key and your forecast data, and use the key ' +
      "themselves. Set up https on the server instead: see the reverse-proxy guide in the server's docs " +
      '(docs/reverse-proxy.md). Use http only if you understand and accept this.',
    steps: 2,
  };
}

// ---------------------------------------------------------------- saved pairing

const KEY = 'cheaphunter-forecast-server';

/**
 * notice: why a saved pairing was dropped (shown once, until the next pairing).
 * blocked: why the paired server isn't used right now (an https server that only answers over http). Cleared when
 * https works again, or on pairing.
 */
export const forecastServer = reactive<{ loaded: boolean; pairing: ServerPairing | null; notice: string | null; blocked: string | null }>({
  loaded: false,
  pairing: null,
  notice: null,
  blocked: null,
});

/**
 * The server shell (the app served by the forecast server from its own origin, src/server): the session comes from the
 * page's origin, not from a saved pairing. Set once at start-up by src/server/host.ts; nothing about it is saved in
 * this browser (the owner is signed in by the server's httpOnly cookie, COOKIE_SESSION; a guest's share key is kept
 * by the shell in its own slot). null: the phone app, paired as usual.
 */
let hosted: { onSignOut: () => Promise<void>; openSettings?: (section: string) => void } | null = null;

export const isHosted = () => hosted !== null;
/** Where a server setting is: this page's own Settings, or, in the app, the Server settings it opens. */
const settingsPath = (section: string) => (hosted ? `Settings › ${section}` : `Server settings → ${section}`);

/** What the words call what this page is open on: the app on a phone, else (a browser, maybe on a computer) "this device". */
export const thisDevice = () => (!hosted && Capacitor.isNativePlatform() ? 'this phone' : 'this device');

export function useHostSession(p: ServerPairing | null, onSignOut: () => Promise<void> = async () => {}, openSettings?: (section: string) => void) {
  hosted = { onSignOut, openSettings };
  forecastServer.pairing = p;
  forecastServer.notice = null;
  forecastServer.blocked = null;
  forecastServer.loaded = true;
}

/** Tests: back to the phone app's saved pairing. */
export function endHostSessionForTests() {
  hosted = null;
}

export async function loadPairing(): Promise<ServerPairing | null> {
  if (hosted) return forecastServer.pairing;
  try {
    const { value } = await Preferences.get({ key: KEY });
    const p = value ? (JSON.parse(value) as ServerPairing) : null;
    if (p && !inspectUrl(String(p.url)).ok) {
      // an address no version should have saved: start over
      await Preferences.remove({ key: KEY });
      await clearForecastCache();
      await clearHttpAgreements();
      forecastServer.notice = "The saved server address couldn't be used. Pair again.";
      forecastServer.pairing = null;
    } else forecastServer.pairing = p && p.url && p.token ? p : null;
  } catch {
    forecastServer.pairing = null;
  }
  forecastServer.loaded = true;
  return forecastServer.pairing;
}

async function savePairing(p: ServerPairing | null) {
  if (hosted) {
    // the server shell: in memory only; signing out ends the server's session (its cookie) or forgets the guest key
    forecastServer.pairing = p;
    forecastServer.loaded = true;
    if (!p) await hosted.onSignOut();
    return;
  }
  if (p && !inspectUrl(p.url).ok) throw new PairingError("That isn't a web address.");
  const old = forecastServer.pairing;
  // unpairing or pairing another key ends the old one's in-app Settings session (the same key at a new address, such
  // as the quiet move from http to https, only forgets the old address's cookies: nothing more goes over http)
  if (old && (!p || p.token !== old.token)) await endServerSettings(old);
  else if (old && p && p.url !== old.url) await clearServerPage(old.url);
  // a different address (or token: re-paired) is a fresh start
  if (!p || p.url !== forecastServer.pairing?.url || p.token !== forecastServer.pairing?.token) forecastServer.blocked = null;
  forecastServer.pairing = p;
  if (p) forecastServer.notice = null;
  forecastServer.loaded = true;
  if (p) await Preferences.set({ key: KEY, value: JSON.stringify(p) });
  else await Preferences.remove({ key: KEY });
}

async function current(): Promise<ServerPairing> {
  const p = forecastServer.loaded ? forecastServer.pairing : await loadPairing();
  if (!p) throw new Error('No forecast server is paired.');
  return p;
}

export const isAdmin = () => forecastServer.pairing?.role === 'admin';
export const usesHttp = (p: ServerPairing | null | undefined = forecastServer.pairing) => !!p && p.url.startsWith('http:');

// ---------------------------------------------------------------- API

const API = '/api/v1';
const TIMEOUT = 20000;
/** Pairing probes: long enough for a slow server, short enough not to hang on a firewall that drops packets. */
const PROBE_TIMEOUT = 8000;
/** The quiet background check whether an http server now has https. */
const UPGRADE_TIMEOUT = 2500;
/** Asking plain http (no key) whether an unreachable https server is still there. */
const DOWNGRADE_TIMEOUT = 3000;

/** The API address for a server (disguised or non-http(s) addresses are refused). */
export function apiBase(url: string): string {
  if (!inspectUrl(url).ok) throw new PairingError("That isn't a web address.");
  return url + API;
}

/**
 * The server's 422 in plain words: it answers one line per problem, "field: what's wrong" (e.g. "label: can't be
 * empty" for a blank name). A name field reads as "The name ...", other fields keep the server's words.
 */
function plainInvalid(detail: string): string {
  const parts = detail.split(/;\s*/).map((p) => {
    const m = /^(?:[\w.]*\.)?(label|name):\s*(.+)$/.exec(p.trim());
    return m ? `The name ${m[2]}` : p.trim();
  });
  const s = [...new Set(parts)].join('. ');
  return /[.!?]$/.test(s) ? s : `${s}.`;
}

/** Turn an HTTP failure into something a person can act on. */
export function explainError(e: unknown): string {
  if (isSetupRequired(e)) return SETUP_REQUIRED_MESSAGE;
  if (e instanceof HttpError) {
    if (e.status === 401) return "The server didn't accept this key. It may have been changed or revoked: pair again.";
    const words = typeof e.detail === 'string' && /[\p{L}\p{N}]/u.test(e.detail) ? e.detail.trim() : '';
    if (e.status === 403) return words ? `Not allowed: ${words.replace(/[.!?]+$/, '')}.` : "This key isn't allowed to do that.";
    if (e.status === 404) return words || 'The server has no such page. Is this a CheapHunter Forecast server?';
    if (e.status >= 500) return `The server had a problem (HTTP ${e.status}).`;
    if (e.status === 422 && words) return plainInvalid(words);
    // the server words its own answers for people (an expired pairing code, a bad name): no "(HTTP 400)" after them
    // (words, that is: a detail of only spaces or dots is no answer)
    if (words) return /[.!?]$/.test(words) ? words : `${words}.`;
    return `The server said HTTP ${e.status}.`;
  }
  const m = String((e as any)?.message ?? e ?? '').trim();
  // nothing said at all (an error with no words): still say what to do
  if (!m || m === 'undefined' || m === 'null' || m === '[object Object]') return "Something went wrong talking to the server. Try again; if it keeps happening, check the server's Settings.";
  if (/abort|timeout|timed out/i.test(m)) return "The server didn't answer in time.";
  // Android's certificate check: a self-signed certificate, or one for another name
  if (/trust anchor|certpath|certification path|self.signed|hostname .* not verified|SSLHandshake|SSLPeerUnverified|ERR_CERT/i.test(m))
    return `The server's https certificate isn't one ${thisDevice()} trusts (self-signed, expired or for another name). Cheap Hunter needs a real certificate: see the server's setup guide.`;
  // Android's own HTTP stack (okhttp) words a dropped connection its own way ("unexpected end of stream on …"); a
  // desktop runtime's fetch (Electron, Node's undici) says "fetch failed"
  if (/failed to fetch|fetch failed|network|load failed|unable to resolve|connect|certificate|ssl|tls|end of stream|connection reset|broken pipe|socket|EOF/i.test(m)) return UNREACHABLE;
  return m;
}

/** explainError's words for no answer at all (no signal, server off, or a wrong address while pairing). */
export const UNREACHABLE = "Couldn't reach the server. Check your signal and the address.";

/** Couldn't connect at all (refused, TLS failure, timeout, no network), as opposed to an answer we didn't like. */
export function isConnectionFailure(e: unknown): boolean {
  return !(
    e instanceof HttpError ||
    e instanceof NotForecastServer ||
    e instanceof PairingError ||
    e instanceof InsecureRefused ||
    e instanceof PairingCanceled ||
    e instanceof DowngradeBlocked
  );
}


/** While the server is blocked (an https server answering only over http), nothing is sent with the key until https answers again. */
async function unlessBlocked(p: ServerPairing) {
  if (!forecastServer.blocked || forecastServer.pairing?.url !== p.url) return;
  try {
    await checkHealth(p.url, DOWNGRADE_TIMEOUT); // https, no key
    forecastServer.blocked = null;
  } catch {
    throw new DowngradeBlocked(DOWNGRADE_MESSAGE);
  }
}

export async function apiGet<T>(path: string, p?: ServerPairing, timeoutMs = TIMEOUT): Promise<T> {
  const pr = p ?? (await current());
  await unlessBlocked(pr);
  return getJson(apiBase(pr.url) + path, { headers: authHeaders(pr.token), timeoutMs });
}

/** GET /api/v1/health: no key sent. Checks the address answers as a CheapHunter Forecast server. */
export async function checkHealth(url: string, timeoutMs = TIMEOUT): Promise<{ ok: true; version?: string; api_version: number }> {
  const r = await getJson(apiBase(url) + '/health', { headers: { Accept: 'application/json' }, timeoutMs });
  if (!r || r.ok !== true || typeof r.api_version !== 'number') throw new NotForecastServer("That address answered, but it isn't a CheapHunter Forecast server.");
  return r;
}

export function whoami(p?: ServerPairing, timeoutMs?: number): Promise<WhoAmI> {
  return apiGet<WhoAmI>('/whoami', p, timeoutMs);
}

const fromWho = (who: WhoAmI, hint?: Role) => ({
  role: resolveRole(who, hint),
  label: who.label,
  scopes: who.scopes,
  tier: who.tier,
  properties: who.properties,
  cameras: who.cameras,
  checkedAt: Date.now(),
});

const withScheme = (url: string, scheme: 'https' | 'http') => `${scheme}${url.slice(url.indexOf(':'))}`;

export type Probe =
  | { scheme: 'https'; url: string; health: { api_version: number } }
  | { scheme: 'http'; url: string; health: { api_version: number }; prompt: InsecurePrompt };

/**
 * Find how to reach a server, sending no key: https first; plain http only if https couldn't connect at all and
 * https wasn't asked for explicitly, and only if http answers as a real forecast server.
 */
export async function probeServer(url: string, explicit?: 'https' | 'http'): Promise<Probe> {
  const httpsUrl = withScheme(url, 'https');
  let httpsError: unknown;
  try {
    return { scheme: 'https', url: httpsUrl, health: await checkHealth(httpsUrl, PROBE_TIMEOUT) };
  } catch (e) {
    if (explicit === 'https' || !isConnectionFailure(e)) throw e;
    httpsError = e;
  }
  const httpUrl = withScheme(url, 'http');
  let health;
  try {
    health = await checkHealth(httpUrl, PROBE_TIMEOUT);
  } catch (e) {
    if (e instanceof NotForecastServer) throw e;
    throw new Error(unreachableBoth(explainError(httpsError), explainError(e)));
  }
  const u = new URL(httpUrl);
  return { scheme: 'http', url: httpUrl, health, prompt: { origin: u.origin, host: u.host, level: riskOf(u.hostname), httpsError: explainError(httpsError) } };
}

/** Neither https nor http answered: one plain sentence when both failed the same way (no signal, wrong address). */
export function unreachableBoth(httpsWhy: string, httpWhy: string): string {
  if (httpsWhy === httpWhy) return httpsWhy;
  return `Couldn't reach the server. Over https: ${httpsWhy} Over plain http: ${httpWhy}`;
}

/** Ask before plain http. Returns the agreement, or throws PairingCanceled. */
async function agree(prompt: InsecurePrompt, confirm?: ConfirmInsecure): Promise<HttpAgreement> {
  if (!confirm || !(await confirm(prompt))) throw new PairingCanceled('Not paired: the connection would not be encrypted.');
  return saveHttpAgreement(prompt.origin, prompt.level);
}

/**
 * Pair with a server: find how to reach it (https first; plain http only with the user's agreement, asked through
 * `confirmInsecure`), confirm the key with whoami, save it. The key is sent only after that. Returns the saved
 * pairing and any warnings to show.
 */
export async function pair(payload: PairingPayload, opts: { confirmInsecure?: ConfirmInsecure } = {}): Promise<{ pairing: ServerPairing; warnings: string[] }> {
  const warnings: string[] = [];
  if (payload.fp)
    warnings.push(
      "The pairing code includes a certificate fingerprint for a self-signed certificate. Cheap Hunter doesn't use it: the server needs a real (free) certificate to be reached over https.",
    );
  const found = await probeServer(payload.url, payload.explicit);
  if (found.health.api_version > 1) warnings.push('This server is newer than this version of Cheap Hunter. Some things may not show.');
  const before = forecastServer.pairing;
  // asked every time you pair, even with the same server: re-pairing voids an earlier agreement
  const agreement = found.scheme === 'http' ? await agree(found.prompt, opts.confirmInsecure) : null;
  let token = payload.token;
  if (payload.code) {
    try {
      token = await redeemCode(found.url, payload.code);
    } catch (e) {
      if (agreement && (!before || new URL(before.url).origin !== agreement.origin)) await kvDeletePrefix(CONSENT_PREFIX + agreement.origin);
      throw e;
    }
  }
  const base: ServerPairing = {
    url: found.url,
    token,
    role: payload.role ?? 'share',
    pairedAt: Date.now(),
    ...(agreement ? { insecure: { level: agreement.level, agreedAt: agreement.agreedAt } } : {}),
  };
  let who: WhoAmI;
  try {
    who = await whoami(base);
  } catch (e) {
    // not paired: drop the new agreement, unless the current pairing uses that same origin
    if (agreement && (!before || new URL(before.url).origin !== agreement.origin)) await kvDeletePrefix(CONSENT_PREFIX + agreement.origin);
    throw e;
  }
  const pairing: ServerPairing = { ...base, ...fromWho(who, payload.role) };
  if (before && before.token !== pairing.token) await forgetDevice(before);
  if (payload.role && payload.role !== pairing.role) warnings.push(`The code said ${payload.role}, but the server says this is ${pairing.role === 'admin' ? 'the admin access key' : 'a read-only share key'}.`);
  await savePairing(pairing);
  await clearHttpAgreements(agreement?.origin);
  await clearForecastCache();
  upgradeRun = null;
  return { pairing, warnings };
}

/**
 * Look at the connection again (the Re-check button).
 * - A server saved as https: https only, ever. If https can't connect but the host answers over plain http, the
 *   server is blocked (see checkDowngrade): no option to use http. Otherwise it's an ordinary offline error.
 * - A server saved as http (or an older pairing) with an agreement for its origin: just checks it, never asks.
 * - A server saved as http with no agreement for that origin (an older version's pairing): https if it has it
 *   now, else the usual first-setup question.
 */
export async function recheckConnection(opts: { confirmInsecure?: ConfirmInsecure } = {}): Promise<ServerPairing> {
  const p = await current();
  let next: ServerPairing;
  if (!usesHttp(p)) {
    try {
      await checkHealth(p.url, PROBE_TIMEOUT);
    } catch (e) {
      if (isConnectionFailure(e) && (await checkDowngrade(p))) throw new DowngradeBlocked(DOWNGRADE_MESSAGE);
      throw e;
    }
    next = p;
  } else if (await getHttpAgreement(new URL(p.url).origin)) {
    next = p;
  } else {
    const found = await probeServer(p.url);
    if (found.scheme === 'https') {
      const { insecure: _drop, ...rest } = p;
      next = { ...rest, url: found.url };
    } else {
      const a = await agree(found.prompt, opts.confirmInsecure);
      next = { ...p, url: found.url, insecure: { level: a.level, agreedAt: a.agreedAt } };
    }
  }
  const who = await whoami(next);
  next = { ...next, ...fromWho(who, p.role) };
  await savePairing(next);
  if (!usesHttp(next)) forecastServer.blocked = null;
  await clearHttpAgreements(usesHttp(next) ? new URL(next.url).origin : undefined);
  return next;
}

/** An https server that now only answers over plain http. */
export class DowngradeBlocked extends Error {}

export const DOWNGRADE_MESSAGE =
  'This server used to work over a secure (https) connection, but now only answers over plain http. Its https ' +
  "setup may be broken, or someone may be interfering with the connection. Cheap Hunter won't use it until https " +
  'works again.';

/**
 * https to a server saved as https couldn't connect: does the same address answer over plain http (asked without
 * the key)? If so, block the server and say why. Returns whether it's blocked. http answering is never used.
 */
export async function checkDowngrade(p: ServerPairing | null = forecastServer.pairing): Promise<boolean> {
  if (!p || usesHttp(p) || hosted) return false;
  try {
    await checkHealth(withScheme(p.url, 'http'), DOWNGRADE_TIMEOUT);
  } catch {
    return false; // http down too: just offline
  }
  if (forecastServer.pairing?.url === p.url) forecastServer.blocked = DOWNGRADE_MESSAGE;
  return true;
}
/**
 * Stop using plain http: forget the agreement, then use https if the server has it now, else unpair.
 */
export async function withdrawHttp(): Promise<'https' | 'unpaired'> {
  const p = await current();
  await clearHttpAgreements();
  try {
    const httpsUrl = withScheme(p.url, 'https');
    await checkHealth(httpsUrl, PROBE_TIMEOUT);
    const who = await whoami({ ...p, url: httpsUrl });
    const { insecure: _drop, ...rest } = p;
    await savePairing({ ...rest, url: httpsUrl, ...fromWho(who, p.role) });
    return 'https';
  } catch {
    await unpair();
    return 'unpaired';
  }
}

let upgradeRun: Promise<boolean> | null = null;

/**
 * At most once per app launch, in the background: if a server reached over plain http now answers over https as
 * the same server (it accepts this key there), switch to https quietly and forget the http agreement. Never
 * blocks or slows normal requests: callers don't wait for it, and it gives up after a couple of seconds.
 */
export function upgradeToHttpsInBackground(): Promise<boolean> {
  if (upgradeRun) return upgradeRun;
  const p = forecastServer.pairing;
  // the server shell is the page's own origin: the browser's address bar decides http or https there
  if (!p || !usesHttp(p) || hosted) return Promise.resolve(false);
  upgradeRun = (async () => {
    try {
      const httpsUrl = withScheme(p.url, 'https');
      await checkHealth(httpsUrl, UPGRADE_TIMEOUT);
      const who = await whoami({ ...p, url: httpsUrl }, UPGRADE_TIMEOUT);
      const now = forecastServer.pairing;
      if (!now || now.url !== p.url || now.token !== p.token) return false; // re-paired meanwhile
      const { insecure: _drop, ...rest } = now;
      await savePairing({ ...rest, url: httpsUrl, ...fromWho(who, now.role) });
      await clearHttpAgreements();
      return true;
    } catch {
      return false;
    }
  })();
  return upgradeRun;
}

/** Tests: act as a fresh app launch. */
export function resetLaunchStateForTests() {
  upgradeRun = null;
  clearPick();
  legacyAdopted = false;
}

/** Ask the server again which kind of key this is (keys can be changed or revoked on the server). */
export async function refreshRole(): Promise<ServerPairing> {
  const p = await current();
  const who = await whoami(p);
  const next = { ...p, ...fromWho(who, p.role) };
  await savePairing(next);
  return next;
}

export async function unpair() {
  await forgetDevice(forecastServer.pairing);
  await savePairing(null);
  await clearForecastCache();
  await clearHttpAgreements();
  upgradeRun = null;
}

/** Query string for a forecast selection; empty = what the server shows by default. */
export function selectionQuery(sel?: Selection): string {
  const q = new URLSearchParams();
  if (sel?.properties?.length) q.set('properties', sel.properties.join(','));
  if (sel?.cameras?.length) q.set('cameras', sel.cameras.join(','));
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Check the shape enough that the screen can't break; extra fields are kept, missing optional ones are fine. */
export function normalizeForecast(raw: any): ForecastResponse {
  if (!raw || typeof raw !== 'object') throw new Error('The server sent something that isn\'t a forecast.');
  const animals: Record<string, AnimalForecast> = Object.create(null); // keyed by a species label, which can be any text
  for (const [k, a] of Object.entries<any>(raw.animals && typeof raw.animals === 'object' ? raw.animals : {})) {
    if (!a || typeof a !== 'object') continue;
    animals[k] = { ...a, name: String(a.name ?? k), windows: Array.isArray(a.windows) ? a.windows.filter(isWindow) : [] };
  }
  // an animal seen too few times for hourly odds still has its counts (newer servers)
  for (const [k, a] of Object.entries<any>(raw.skipped && typeof raw.skipped === 'object' ? raw.skipped : {})) {
    if (animals[k] || !a || typeof a !== 'object' || !a.odds || typeof a.odds !== 'object' || !Object.values(a.odds).some(Boolean)) continue;
    const { odds, odds_note, odds_reason, odds_through, days, recent, last_daylight, by_hour, day_chance, day_note } = a;
    animals[k] = { name: String(a.name ?? k), windows: [], hours: [], odds, odds_note, odds_reason, odds_through, days, recent, last_daylight, by_hour, day_chance, day_note };
  }
  const out: ForecastResponse = { ...raw, animals, hours: Array.isArray(raw.hours) ? raw.hours : [] };
  if (raw.properties !== undefined) out.properties = Array.isArray(raw.properties) ? raw.properties.filter((p: any) => p && typeof p === 'object') : undefined;
  // the "checked through" fields: only values the screens can show; anything else is as if the server sent none
  const through = fitThroughOf(raw.fit_through);
  if (through) out.fit_through = through;
  else if (raw.fit_through === null) out.fit_through = null;
  else delete out.fit_through;
  for (const k of ['fit_hours_left_out', 'cameras_left_out'] as const) {
    const n = raw[k];
    if (typeof n === 'number' && Number.isFinite(n) && n >= 0) out[k] = Math.round(n);
    else delete out[k];
  }
  const note = typeof raw.fit_note === 'string' ? raw.fit_note.replace(/\s+/g, ' ').trim() : '';
  if (note) out.fit_note = note.length > FIT_NOTE_MAX ? `${note.slice(0, FIT_NOTE_MAX - 1).trimEnd()}…` : note;
  else if (raw.fit_note === null) out.fit_note = null;
  else delete out.fit_note;
  const behind = typeof raw.behind_note === 'string' ? raw.behind_note.replace(/\s+/g, ' ').trim() : '';
  if (/[\p{L}\p{N}]/u.test(behind)) out.behind_note = behind.length > FIT_NOTE_MAX ? `${behind.slice(0, FIT_NOTE_MAX - 1).trimEnd()}…` : behind;
  else delete out.behind_note;
  // the owner's hint: words the screen can show, or null. The field being there at all (see takenDownSupported) is kept
  if ('fit_hint' in raw) {
    const hint = typeof raw.fit_hint === 'string' ? raw.fit_hint.replace(/\s+/g, ' ').trim() : '';
    out.fit_hint = /[\p{L}\p{N}]/u.test(hint) ? (hint.length > FIT_HINT_MAX ? `${hint.slice(0, FIT_HINT_MAX - 1).trimEnd()}…` : hint) : null;
  }
  // only a real yes or no counts (junk falls back to each property's own location_set)
  if (typeof raw.location_missing !== 'boolean') delete out.location_missing;
  // Released servers (through v0.1.42) never say "no_location": with no location on any property they call the
  // percentages "not reliable". The cause is known, so name it: the banner says how to fix it.
  const props = out.properties ?? [];
  if (out.location_missing === undefined && props.length && props.every((p) => p.location_set === false)) {
    for (const a of Object.values(animals)) {
      if (a.show_pct === false && a.pct_reason !== 'checking' && a.pct_reason !== 'no_location') a.pct_reason = 'no_location';
    }
  }
  if (raw.selection !== undefined && (typeof raw.selection !== 'object' || raw.selection === null)) delete out.selection;
  if (raw.notes !== undefined && !Array.isArray(raw.notes)) delete out.notes;
  return out;
}

/** The longest "checked through" note shown: a few sentences (one per property), never a screen of text. */
const FIT_NOTE_MAX = 600;
const FIT_HINT_MAX = 300;

/**
 * Whether this server takes "Took the camera down" (visit kind `removed`). There is no version to ask: the servers
 * that take it are the ones that send `fit_hint` with the forecast (a string or null). An older server refuses the
 * kind, so the choice is hidden for it.
 */
export function takenDownSupported(fc: unknown): boolean {
  return !!fc && typeof fc === 'object' && 'fit_hint' in fc;
}

/** Whether this server takes the camera events (stopped, runs again, moved, put up) and has the coverage and the check: it sends `setup_changed` (an object or null). */
export function cameraEventsSupported(fc: unknown): boolean {
  return !!fc && typeof fc === 'object' && 'setup_changed' in fc;
}

/**
 * The events this server says it takes ("event_kinds"), those this app knows: a card still in its camera, a lost signal
 * and a serviced feeder are offered only when they're listed. [] for an older server.
 */
export function eventKinds(fc: unknown): VisitKind[] {
  const k = fc && typeof fc === 'object' ? (fc as { event_kinds?: unknown }).event_kinds : null;
  return Array.isArray(k) ? EVENT_KINDS.filter((x) => k.includes(x)) : [];
}

/**
 * The server's hint for the owner under its "checked through" note, as sent; null: none, or not the owner (a share
 * key can't log a visit, so it never sees it whatever a server sends), or no note for it to sit under.
 */
export function fitHint(fc: Pick<ForecastResponse, 'fit_hint' | 'fit_note'> | null | undefined, admin: boolean): string | null {
  if (!admin || !fitNote(fc)) return null;
  return typeof fc?.fit_hint === 'string' && fc.fit_hint.trim() ? fc.fit_hint.trim() : null;
}

/**
 * The server's "checked through" hour when it is a time the screens can show and isn't ahead of now (a day's leeway:
 * the server's clock is the camera's, not the phone's); otherwise null. A forecast can't have been checked through
 * a day that hasn't happened.
 */
export function fitThroughOf(v: unknown, now = new Date()): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  const t = parseLocal(v.trim()).getTime();
  if (Number.isNaN(t) || t > now.getTime() + 86400e3) return null;
  // a day from years ago is a camera whose clock was never set (Jan 1, 2000), not a day the forecast was checked
  if (t < now.getTime() - FIT_THROUGH_OLDEST_MS) return null;
  return v.trim();
}
/** Older than this, a "checked through" day isn't believed (about two years). */
export const FIT_THROUGH_OLDEST_MS = 2 * 366 * 86400e3;

/** The server's plain sentence about photos that aren't in yet, to show as sent under the best sits; null: none. */
export function fitNote(fc: Pick<ForecastResponse, 'fit_note'> | null | undefined): string | null {
  return typeof fc?.fit_note === 'string' && fc.fit_note.trim() ? fc.fit_note.trim() : null;
}

/**
 * The forecast's notes as the Notes section lists them: the server repeats its "checked through" sentence there,
 * and it is already shown under the best sits, so it isn't said twice.
 */
export function notesWithoutFit(fc: Pick<ForecastResponse, 'fit_note' | 'notes'> | null | undefined): string[] {
  const said = fitNote(fc);
  const squash = (s: string) => s.replace(/\s+/g, ' ').trim();
  // a note too long for the line under the sits is cut there ("…"): the whole one in Notes is still the same sentence
  const cut = said?.endsWith('…') ? said.slice(0, -1).trimEnd() : null;
  const same = (n: string) => !!said && (squash(n) === said || (!!cut && cut.length >= 40 && squash(n).startsWith(cut)));
  return (Array.isArray(fc?.notes) ? fc.notes : []).filter((n): n is string => typeof n === 'string' && n.trim() !== '' && !same(n));
}

// a window without a percentage (p null, newer servers) is kept when it has its ratio
const isWindow = (w: any): w is ForecastWindow =>
  !!w && isTime(w.start) && isTime(w.end) && (isNum(w.p) || (w.p === null && isNum(w.ratio)));
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** A server time the screens can show (not "Invalid Date"). */
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(parseLocal(v).getTime());
/** What a window or hour is ranked by: its chance, or (no percentage yet) how it compares with usual. */
const rank = (x: { p: number | null; ratio?: number }) => (typeof x.p === 'number' ? x.p : (x.ratio ?? 0));

export async function getForecast(sel?: Selection, p?: ServerPairing): Promise<ForecastResponse> {
  return normalizeForecast(await apiGet('/forecast' + selectionQuery(sel), p));
}

/**
 * The property list as kept and shown: ids, names, the default flag and the cameras' ids and names. The cameras'
 * location and facing are kept for the admin access key only (and facing only when the server sends the field, so an older
 * server's list says it has none, see supportsFacing); for a share key they're dropped whatever a server sends.
 */
export function normalizeProperties(raw: unknown, role: Role): ServerProperty[] | null {
  if (!Array.isArray(raw)) return null;
  const coord = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= max ? v : null);
  const out: ServerProperty[] = [];
  for (const p of raw as any[]) {
    if (!p || typeof p !== 'object' || typeof p.property_id !== 'number') continue;
    const cameras: ServerCamera[] = [];
    for (const c of Array.isArray(p.cameras) ? p.cameras : []) {
      if (!c || typeof c.camera !== 'string') continue;
      const cam: ServerCamera = { camera: c.camera, name: typeof c.name === 'string' ? c.name : c.camera };
      if (role === 'admin') {
        cam.lat = coord(c.lat, 90);
        cam.lon = coord(c.lon, 180);
        if (cam.lat === null || cam.lon === null) cam.lat = cam.lon = null;
        if ('facing' in c) cam.facing = normalizeFacing(c.facing);
        if ('fov' in c) cam.fov = normalizeFov(c.fov);
        if ('range_m' in c) cam.range_m = normalizeRange(c.range_m);
      }
      cameras.push(cam);
    }
    out.push({ property_id: p.property_id, name: String(p.name ?? ''), cameras, ...(typeof p.default === 'boolean' ? { default: p.default } : {}) });
  }
  return out;
}

/** Properties this key can see, or null on a server without properties (older than the multi-property release). */
export async function getProperties(): Promise<ServerProperty[] | null> {
  const p = await current();
  let out: ServerProperty[] | null;
  try {
    const r = await apiGet<unknown>('/properties', p);
    out = normalizeProperties(r, p.role);
  } catch (e) {
    if (e instanceof HttpError && (e.status === 404 || e.status === 405)) out = null;
    else {
      await forgetIfRefused(e, p);
      throw e;
    }
  }
  // kept with the offline forecast, so the property and camera pickers still show offline (null: no properties)
  if (stillPaired(p)) await kvSet(propertiesKey(p), out);
  return out;
}

/** The last property list the server sent (names and camera names only), for showing the pickers offline. */
export async function cachedProperties(): Promise<ServerProperty[] | null> {
  const p = forecastServer.loaded ? forecastServer.pairing : await loadPairing();
  if (!p) return null;
  await adoptLegacyCopies(p);
  const r = await kvGet<ServerProperty[] | null>(propertiesKey(p));
  // cleaned again: a copy saved by an older version kept whatever the server sent
  return normalizeProperties(r?.value, p.role);
}

/** Admin only. */
export function getStatus(): Promise<ServerStatus> {
  return apiGet<ServerStatus>('/status');
}

/**
 * Admin only: the address and headers for an admin API call (path under /api/v1), after the same checks as every
 * other call (no pairing, a share key, or a server answering only over http: nothing is sent).
 */
export const adminRequest = (path: string) => keyRequest(path, (p) => p.role === 'admin', 'This needs the admin access key.');
/** The same for what some share keys may do too: `may` says which key, `sorry` what the others are told. */
export async function keyRequest(path: string, may: (p: ServerPairing) => boolean, sorry: string): Promise<{ url: string; headers: Record<string, string> }> {
  const p = await current();
  if (!may(p)) throw new PairingError(sorry);
  await unlessBlocked(p);
  return { url: apiBase(p.url) + path, headers: authHeaders(p.token) };
}

/**
 * The address and headers for a GET of the server's web data (path under /web/api: the season log and its photos),
 * after the same checks as every other call (no pairing, or a server answering only over http: nothing is sent).
 * The key goes in the Authorization header, never in the address. The server decides what each key may read.
 */
export async function webRequest(path: string): Promise<{ url: string; headers: Record<string, string>; role: Role }> {
  const p = await current();
  await unlessBlocked(p);
  return { url: webBase(p.url) + path, headers: keyHeaders(p.token), role: p.role };
}

/** The server's web-data address (/web/api), with the same address checks as apiBase. */
export function webBase(url: string): string {
  return apiBase(url).slice(0, -API.length) + '/web/api';
}

// ---------------------------------------------------------------- Server settings (admin)

const SIGNIN = '/admin/web-signin';

/** Thrown when this phone can't show the server's Settings (a server older than this feature). */
export class ServerSettingsUnavailable extends Error {}

/**
 * Admin only: show the server's own web Settings inside the app, already signed in. The app asks the server for a
 * one-time code (the key goes in the Authorization header of that request, as for every other call, and under the
 * same https and http-agreement rules); the page gets only the code, in a POST body, never in a web address. The key
 * is never given to the page, and the server doesn't show it there. When the in-app screen closes, its session is
 * ended on the server and its cookie is cleared on the phone.
 */
export async function openServerSettings(section = ''): Promise<boolean> {
  // the server shell: this page is the server. Its own Settings, same origin, already signed in by its cookie
  if (hosted) {
    if (forecastServer.pairing?.role !== 'admin') throw new PairingError('This needs the admin access key.');
    if (hosted.openSettings) hosted.openSettings(section);
    else location.assign(/^[a-z]+$/.test(section) ? `/#settings/${section}` : '/#settings');
    return false;
  }
  const { url, headers } = await adminRequest(SIGNIN);
  const p = await current();
  let r: any;
  try {
    r = await postJson(url, {}, { headers, timeoutMs: TIMEOUT });
  } catch (e) {
    if (e instanceof HttpError && (e.status === 404 || e.status === 405))
      throw new ServerSettingsUnavailable('This server is too old to open its settings here. Update it, or open Settings in a browser.');
    throw e;
  }
  const code = typeof r?.code === 'string' ? r.code : '';
  if (!code) throw new Error("The server didn't send a sign-in code.");
  const closed = await openServerPage(p.url + '/app-signin', code, 'Server settings', section);
  if (closed) await endServerSettings(p);
  // true: the in-app screen was shown and is closed again; false: the settings opened in a new tab and are still open
  return closed;
}

/**
 * End the server's in-app Settings sessions for this pairing and forget the page's cookies. Best effort, quickly:
 * called when the screen closes, on unpairing and when another key or server is paired.
 */
export async function endServerSettings(p: ServerPairing | null | undefined = forecastServer.pairing): Promise<void> {
  if (!p || hosted) return;
  await clearServerPage(p.url);
  if (p.role !== 'admin') return;
  try {
    await deleteJson(apiBase(p.url) + SIGNIN, { headers: authHeaders(p.token), timeoutMs: 4000 });
  } catch {
    // offline or an older server: the session runs out on its own within the hour
  }
}

/** What was done on a trip to a camera (the server's refills `kind`): '' = not said. */
/** removed: "Took the camera down" (newer servers only, see takenDownSupported; a camera must be picked). */
/** off, on, moved, installed: what happened to a camera (servers from the coverage screen on, see cameraEventsSupported). */
/** awaiting, signal, feeder: its card is still in it, it lost its signal, the feeder was serviced (see eventKinds). */
export type VisitKind = '' | 'card' | 'refill' | 'check' | 'removed' | 'off' | 'on' | 'moved' | 'installed' | 'awaiting' | 'signal' | 'feeder' | 'other';
/** Every camera and feeder event there is, for a server known to take them all. */
export const EVENT_KINDS: VisitKind[] = ['off', 'on', 'moved', 'installed', 'removed', 'awaiting', 'signal', 'feeder'];

/**
 * Admin only: "I was at a camera": a trip to the cameras (a card pull, a refill, a check), which the forecast uses.
 * ts is local time. `camera` and `kind` are newer fields; send the camera's property along too, so a server from
 * before them (which ignores both) still puts the visit on the right property.
 */
export async function logVisit(ts: string, note = '', propertyId?: number, more: { camera?: string; kind?: VisitKind } = {}) {
  const p = await current();
  await unlessBlocked(p);
  const body: Record<string, unknown> = { ts, note };
  if (propertyId !== undefined) body.property_id = propertyId;
  if (more.camera) body.camera = more.camera;
  if (more.kind) body.kind = more.kind;
  return postJson(apiBase(p.url) + '/refills', body, { headers: authHeaders(p.token), timeoutMs: TIMEOUT });
}

/** Local time as the server's ISO form (YYYY-MM-DDTHH:MM:SS, no zone). */
export function localIso(d = new Date()): string {
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
}

// ---------------------------------------------------------------- share keys (admin only)
//
// The admin can make a read-only key for someone else (GET/POST/PATCH/DELETE /api/v1/share-keys, and POST
// .../{id}/revoke, /restore and /rotate on newer servers). The server
// enforces it: a share key gets 403 on all of these. The server keeps only a hash of each key, so the key itself
// is in the POST answer only: it's shown once on screen and never saved on this phone.

/**
 * forecast: Best times to hunt; activity: Which days animals came; photos: Trail-camera photos. Before any key gets
 * photos the owner accepts the server's short photos note once (photos_disclaimer, word for word from the server),
 * on this page or the web page; after that photos are a plain checkbox. An older server, with a per-key warning
 * instead, has photos turned on only on its own web page: the app keeps them on a key that has them, never turns them on.
 */
export type ShareScope = 'forecast' | 'activity' | 'photos';

/** What a buddy can see, in the forecast web page's words (its Settings → Sharing & access): a title, one line under it. */
export const SHARE_SCOPE_WORDS: Record<ShareScope, [string, string]> = {
  forecast: ['Best times to hunt', 'When animals are moving, and the coming days'],
  activity: ['Which days animals came', 'The season log, without photos'],
  photos: ['Trail-camera photos', 'Only if you trust them: some states limit sharing these. Also turns on the row above.'],
};

/** The two kinds of share key: Standard (a hunting buddy), Privileged (a property's owner, one step below the admin). */
export type ShareTier = 'standard' | 'privileged';
/** One thing a Privileged key can be given, in the server's words. needs: it only works with one of these checked. */
export type ShareItem = { id: string; name: string; text: string; default: boolean; needs: string[] };
/** What this server offers for the kind of key (GET /share-keys: tiers), or null: an older server, Standard keys only. */
export type ShareTiers = {
  standard: { name: string; text: string };
  privileged: { name: string; text: string; items: ShareItem[] };
  /** The line under Photos with people or vehicles. */
  peopleNotice: string;
  /** Suggestions for "Who are they?". */
  relations: string[];
  /** The note a Privileged key needs once per server, and whether the server has the owner's acceptance. */
  note: PhotosNote;
  accepted: boolean;
};
/** What waits for that acceptance (access.NOTED). */
export const PRIVILEGED_NOTED = ['activity', 'photos', 'gallery', 'save', 'people'];
export const RELATION_MAX = 80;

/** A share key as listed: never the key itself (the server can't show it again). */
export type ShareKey = {
  key_id: number;
  label: string;
  tier?: ShareTier;
  /** "Who are they?": the owner's own words. Shown to the owner only; it changes nothing. */
  relation?: string;
  /** The key's last 4 characters, to tell keys apart. */
  hint?: string;
  scopes: string[];
  /** null: no limit (with cameras null too: every camera). */
  properties: number[] | null;
  cameras: string[] | null;
  created_at: string;
  last_used_at: string | null;
  /** Set: revoked (it no longer works) but kept, to restore or delete. Older servers delete on revoke instead. */
  revoked_at?: string | null;
};

/** The server's short photos note, accepted once for the server (its access.PHOTOS_DISCLAIMER): shown word for word. */
export type PhotosNote = { version: number; title: string; text: string; accept: string; once: string; points: string[] };
/** The server's one acceptance of the photos note, when it has one. */
export type PhotosAccepted = { version: number; at: string };

export type ShareKeyList = {
  keys: ShareKey[];
  scopes: Record<string, string>;
  activity_notice?: string;
  /**
   * How photos are turned on here. "plain": the server has the owner's acceptance, photos are a checkbox. "note": the
   * server takes it once, so photosNote is shown with its box first. "web": an older server (a warning per key,
   * accepted only on its own web page).
   */
  photos: 'plain' | 'note' | 'web';
  photosNote: PhotosNote | null;
  photosAccepted: PhotosAccepted | null;
  tiers: ShareTiers | null;
};

/** What a key may read. properties and cameras both null: every camera, including ones added later. */
export type ShareKeyDraft = {
  label: string;
  scopes: string[];
  /** Sent only to a server that has them (ShareKeyList.tiers). */
  tier?: ShareTier;
  relation?: string;
  properties: number[] | null;
  cameras: string[] | null;
  /** The owner checked the photos note's box: sent with the key, and the server records it once for itself. */
  photos_ack?: { accept: true; version: number };
  /** The same for the note a Privileged key needs. */
  privileged_ack?: { accept: true; version: number };
};

const str = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
/** The note in the server's once-per-server shape, or null (an older server's per-key warning, or anything else). */
export function photosNoteOf(d: any): PhotosNote | null {
  if (!d || typeof d !== 'object' || !Number.isInteger(d.version) || !str(d.title) || !str(d.text) || !str(d.accept)) return null;
  const points = Array.isArray(d.points) ? d.points.filter(str).slice(0, 20) : [];
  return { version: d.version, title: d.title, text: d.text, accept: d.accept, once: str(d.once) ? d.once : '', points };
}
function photosAcceptedOf(a: any): PhotosAccepted | null {
  return a && typeof a === 'object' && Number.isInteger(a.version) && str(a.at) ? { version: a.version, at: a.at } : null;
}

/** Just made: the only time the key exists outside the server. */
export type NewShareKey = ShareKey & {
  token: string;
  /** The pairing data for the QR code; null when the server has no public address set. */
  pairing: PairingPayload | null;
  /** The server's QR code of `pairing`, as SVG. */
  qr_svg: string | null;
  pairing_error?: string | null;
  pairing_warning?: string | null;
};

async function adminCall<T>(f: (base: string, opts: { headers: Record<string, string>; timeoutMs: number }) => Promise<T>): Promise<T> {
  const p = await current();
  await unlessBlocked(p);
  return f(apiBase(p.url) + '/share-keys', { headers: authHeaders(p.token), timeoutMs: TIMEOUT });
}

export async function listShareKeys(): Promise<ShareKeyList> {
  const r = await adminCall((u, o) => getJson(u, o));
  return {
    keys: Array.isArray(r?.keys) ? r.keys.filter((k: any) => k && typeof k.key_id === 'number').map(scrubKey) : [],
    scopes: r?.scopes && typeof r.scopes === 'object' ? r.scopes : {},
    activity_notice: typeof r?.activity_notice === 'string' ? r.activity_notice : undefined,
    ...photosState(r),
    tiers: tiersOf(r),
  };
}

/** The kinds of key this server offers; null when it doesn't (an older server), or when its answer isn't whole. */
export function tiersOf(r: any): ShareTiers | null {
  const list: any[] = Array.isArray(r?.tiers) ? r.tiers : [];
  const std = list.find((t) => t?.id === 'standard'), priv = list.find((t) => t?.id === 'privileged');
  const note = photosNoteOf(r?.privileged_note);
  if (!std || !priv || !note || !Array.isArray(priv.items)) return null;
  const items = priv.items
    .filter((i: any) => str(i?.id) && str(i?.name))
    .map((i: any): ShareItem => ({ id: i.id, name: i.name, text: str(i.text) ? i.text : '', default: i.default === true, needs: Array.isArray(i.needs) ? i.needs.filter(str) : [] }));
  if (!items.length) return null;
  const words = (t: any, name: string) => ({ name: str(t.name) ? t.name : name, text: str(t.text) ? t.text : '' });
  return {
    standard: words(std, 'Standard'), privileged: { ...words(priv, 'Privileged'), items }, note,
    peopleNotice: str(r.people_notice) ? r.people_notice : '',
    relations: Array.isArray(r.relations) ? r.relations.filter(str).slice(0, 6) : [],
    accepted: !!photosAcceptedOf(r.privileged_accepted),
  };
}

/** Which way photos are turned on with this server (ShareKeyList.photos). */
function photosState(r: any): Pick<ShareKeyList, 'photos' | 'photosNote' | 'photosAccepted'> {
  const note = photosNoteOf(r?.photos_disclaimer);
  // a once-per-server server always sends photos_accepted (null until accepted) with the short note
  if (!note || !r || !('photos_accepted' in r)) return { photos: 'web', photosNote: null, photosAccepted: null };
  const accepted = photosAcceptedOf(r.photos_accepted);
  return { photos: accepted ? 'plain' : 'note', photosNote: note, photosAccepted: accepted };
}

/** A listed key without anything secret, whatever a server sends. */
function scrubKey(k: any): ShareKey {
  const { token: _t, pairing: _p, qr_svg: _q, ...rest } = k;
  // the lists the screens read, as lists (or null: everything), whatever an older or damaged answer has
  const list = <T,>(v: unknown, ok: (x: unknown) => x is T): T[] | null => (Array.isArray(v) ? v.filter(ok) : null);
  rest.scopes = list(k.scopes, (x): x is string => typeof x === 'string') ?? [];
  rest.tier = k.tier === 'privileged' ? 'privileged' : 'standard';
  rest.relation = typeof k.relation === 'string' ? k.relation.slice(0, RELATION_MAX) : '';
  // null is the server's "every place"; a missing or damaged list is never read as that
  rest.properties = k.properties === null ? null : list(k.properties, (x): x is number => typeof x === 'number') ?? [];
  rest.cameras = k.cameras === null ? null : list(k.cameras, (x): x is string => typeof x === 'string') ?? [];
  return rest as ShareKey;
}

/** The body the server takes: a trimmed label, known scopes, and limits only when something is picked. */
export function shareKeyBody(d: ShareKeyDraft): ShareKeyDraft {
  const label = d.label.trim();
  if (!label) throw new PairingError("Type your buddy's name, e.g. Hunting buddy.");
  const priv = d.tier === 'privileged';
  const asked = new Set(d.scopes);
  // a Privileged key: the owner's checklist, as the server listed it. Standard: photos only with activity (they're the photos of its visits); the server refuses them without the acceptance
  const scopes = priv ? [...asked] : (['forecast', 'activity', 'photos'] as ShareScope[]).filter((s) => asked.has(s) && (s !== 'photos' || asked.has('activity')));
  if (priv && !scopes.length) throw new PairingError('Check at least one thing they can look at.');
  if (!priv && !scopes.some((s) => s !== 'photos')) throw new PairingError('Check what they can see: at least Best times to hunt or Which days animals came.');
  const props = d.properties?.length ? [...new Set(d.properties)] : null;
  const cams = d.cameras?.length ? [...new Set(d.cameras)] : null;
  if ((d.properties !== null || d.cameras !== null) && !props && !cams) throw new PairingError('Check at least one camera or place, or pick All my places.');
  const body: ShareKeyDraft = { label: label.slice(0, 80), scopes, properties: props, cameras: cams };
  if (d.tier) Object.assign(body, { tier: d.tier, relation: (d.relation ?? '').trim().slice(0, RELATION_MAX) });
  if (priv && d.privileged_ack?.accept === true && Number.isInteger(d.privileged_ack.version))
    body.privileged_ack = { accept: true, version: d.privileged_ack.version };
  if (!priv && scopes.includes('photos') && d.photos_ack?.accept === true && Number.isInteger(d.photos_ack.version))
    body.photos_ack = { accept: true, version: d.photos_ack.version };
  return body;
}

export async function createShareKey(d: ShareKeyDraft): Promise<NewShareKey> {
  const body = shareKeyBody(d);
  return adminCall((u, o) => postJson(u, body, o));
}

export async function updateShareKey(keyId: number, d: ShareKeyDraft): Promise<ShareKey> {
  const body = shareKeyBody(d);
  return scrubKey(await adminCall((u, o) => patchJson(`${u}/${encodeURIComponent(keyId)}`, body, o)));
}

/** Not on this server (an older one): 404 without the server's own "no such share key", or 405. */
const missingRoute = (e: unknown) => e instanceof HttpError && (e.status === 405 || (e.status === 404 && !/share key/i.test(e.detail ?? '')));

/**
 * Cut a key off at once. Newer servers keep it listed (revoked_at set) to restore or delete; older ones have no
 * revoke and delete it instead.
 */
export async function revokeShareKey(keyId: number): Promise<void> {
  try {
    await adminCall((u, o) => postJson(`${u}/${encodeURIComponent(keyId)}/revoke`, {}, o));
  } catch (e) {
    if (!missingRoute(e)) throw e;
    await deleteShareKey(keyId);
  }
}

/** A revoked key works again: the same key the person already has. */
export async function restoreShareKey(keyId: number): Promise<ShareKey> {
  return scrubKey(await adminCall((u, o) => postJson(`${u}/${encodeURIComponent(keyId)}/restore`, {}, o)));
}

/** Remove a key for good. */
export async function deleteShareKey(keyId: number): Promise<void> {
  await adminCall((u, o) => deleteJson(`${u}/${encodeURIComponent(keyId)}`, o));
}

/**
 * A lost key: a new key for the same person, label and access; the old one stops working at once. Like a new key,
 * it's in this answer only (shown once, never saved here).
 */
export async function rotateShareKey(keyId: number): Promise<NewShareKey> {
  try {
    return await adminCall((u, o) => postJson(`${u}/${encodeURIComponent(keyId)}/rotate`, {}, o));
  } catch (e) {
    if (missingRoute(e)) throw new PairingError('This forecast server is too old to make a new key for someone. Update it, or revoke this key and make a new one.');
    throw e;
  }
}

/**
 * The pairing data to hand over: the server's own (its public address), or, when the server has no public address
 * set, this phone's address for it.
 */
export function sharePairing(k: Pick<NewShareKey, 'token' | 'pairing'>, serverUrl: string): PairingPayload {
  if (k.pairing && k.pairing.kind === KIND && k.pairing.token === k.token) return k.pairing;
  return { v: 1, kind: KIND, url: serverUrl, token: k.token, role: 'share' };
}

/**
 * The message for the phone's Share sheet: plain steps, then the pairing data the guest pastes. Word for word the
 * forecast server's own message (app.js shareMessage), so a buddy gets the same steps from either.
 */
export function shareMessage(p: PairingPayload): string {
  return (
    "Here's a read-only key for my CheapHunter Forecast server. In the CheapHunter app, tap Forecast " +
    "(if it's connected to a server already, tap Server at the top right or in the ☰ menu there), then Someone sent me a key, " +
    'and paste this whole message. Or open ' +
    (p.url || "the server's address") +
    ' in a web browser and sign in with the key (the part starting with chs_). ' +
    'Keep it to yourself: anyone who has it can read what I shared.\n\n' +
    JSON.stringify(p)
  );
}

/** The server's QR code as an image source. An <img> never runs scripts, so the SVG can't do anything but show. */
export function qrImageSrc(svg: string | null | undefined): string | null {
  const s = String(svg ?? '').trim();
  if (!/^(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(s)) return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
}

/** What a key can see, in the words it was made with: "Best times to hunt and Which days animals came". */
export function scopeWords(scopes: readonly string[]): string {
  const names = (['forecast', 'activity', 'photos'] as ShareScope[]).filter((s) => scopes.includes(s)).map((s) => SHARE_SCOPE_WORDS[s][0]);
  return names.length ? (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]) : 'Nothing';
}

/** What a Privileged key can look at, short: what's missing when that's less to say. */
const PRIV_WORDS: Record<string, string> = {
  forecast: 'Forecast', activity: 'Season log', photos: 'Photos in the season log', gallery: 'Gallery', save: 'Save and share photos', patterns: 'Patterns', places: 'Camera places',
  people: 'Photos with people or vehicles',
};
export function privilegedWords(scopes: readonly string[]): string {
  const on = Object.keys(PRIV_WORDS).filter((s) => scopes.includes(s)), all = Object.keys(PRIV_WORDS).length;
  if (on.length === all) return 'Everything, with photos of people or vehicles';
  if (on.length === all - 1 && !on.includes('people')) return 'Everything except photos with people or vehicles';
  return on.length ? on.map((s) => PRIV_WORDS[s]).join(', ') : 'Nothing';
}

/** What a key can see, in plain words. */
export function describeShareKey(k: Pick<ShareKey, 'scopes' | 'properties' | 'cameras'> & { tier?: string }, props?: ServerProperty[] | null): string {
  const what = k.tier === 'privileged' ? privilegedWords(k.scopes) : scopeWords(k.scopes);
  if (k.properties === null && k.cameras === null) return `${what} · all my places`;
  const pname = (id: number) => props?.find((p) => p.property_id === id)?.name ?? `property ${id}`;
  const cname = (c: string) => camerasIn(props).find((x) => x.camera === c)?.name ?? c;
  const parts = [...(k.properties ?? []).map(pname), ...(k.cameras ?? []).map(cname)];
  return `${what} · ${parts.join(', ')}`;
}

// ---------------------------------------------------------------- offline copy
//
// The last good forecast for each selection (all, a property, a camera) and the last property list are kept in
// the app's database, under the paired server's address (host, port and path: the same server over http or https),
// so one server's copy can never show for another. Only the forecast text and numbers the server sent: no key, no
// photos. Bounded to the newest MAX_SAVED_FORECASTS selections. Cleared on unpair, on pairing again, and when the
// server refuses the key (401/403) or has been reset to first-run setup.

const CACHE_PREFIX = 'forecast-server:';
/** Saved selections kept per server; the oldest go first. */
export const MAX_SAVED_FORECASTS = 12;

/** The server part of a cache key: host, port and path, any scheme. */
export function serverCacheId(url: string): string {
  try {
    const u = new URL(url);
    return `${u.host.toLowerCase()}${u.pathname.replace(/\/+$/, '')}`;
  } catch {
    return url;
  }
}

const serverPrefix = (p: Pick<ServerPairing, 'url'>) => `${CACHE_PREFIX}${serverCacheId(p.url)}|`;
const forecastPrefix = (p: Pick<ServerPairing, 'url'>) => `${serverPrefix(p)}forecast|`;
/**
 * The forecast as kept on the phone: without when animals came (the 14-day chart and the last one in daylight). Like
 * the season log, those are only shown while the server answers, and never saved.
 */
function withoutVisits(f: ForecastResponse): ForecastResponse {
  const strip = <T extends ForecastFacts>(all: Record<string, T> | undefined) =>
    Object.fromEntries(Object.entries(all ?? {}).map(([k, a]) => {
      if (!a || typeof a !== 'object') return [k, a];
      const { recent: _r, last_daylight: _l, ...rest } = a;
      return [k, rest as T];
    }));
  const { skipped: _s, ...rest } = f as ForecastResponse & { skipped?: unknown }; // its counts are in animals already
  return { ...rest, animals: strip(f.animals), ...(f.properties ? { properties: f.properties.map((p) => (p.animals ? { ...p, animals: strip(p.animals) } : p)) } : {}) };
}
const cacheKey = (p: Pick<ServerPairing, 'url'>, sel?: Selection) => `${forecastPrefix(p)}${selectionQuery(sel)}`;
const propertiesKey = (p: Pick<ServerPairing, 'url'>) => `${serverPrefix(p)}properties`;

/** Still the paired server? (A pairing can change while a request is out.) */
const stillPaired = (p: ServerPairing) => !!forecastServer.pairing && serverCacheId(forecastServer.pairing.url) === serverCacheId(p.url);

/** Copies saved by v1.2.18 and older, before keys had the server in them: moved under the current server, once per launch. */
let legacyAdopted = false;
async function adoptLegacyCopies(p: ServerPairing) {
  if (legacyAdopted) return;
  legacyAdopted = true;
  for (const k of await kvKeys(CACHE_PREFIX)) {
    if (k.includes('|')) continue;
    const rest = k.slice(CACHE_PREFIX.length);
    if (rest === 'properties') await kvRename(k, propertiesKey(p));
    else if (rest === 'default') await kvRename(k, forecastPrefix(p));
    else if (rest.startsWith('?')) await kvRename(k, `${forecastPrefix(p)}${rest}`);
  }
}

/** Refused (a changed or revoked key), or a server reset to first-run setup: its saved data mustn't show as if fine. */
export const isRefused = (e: unknown) => (e instanceof HttpError && (e.status === 401 || e.status === 403)) || isSetupRequired(e);

async function forgetIfRefused(e: unknown, p: ServerPairing) {
  if (isRefused(e)) await kvDeletePrefix(serverPrefix(p));
}

async function saveCopy(p: ServerPairing, sel: Selection | undefined, forecast: ForecastResponse) {
  if (!stillPaired(p)) return;
  await kvSet(cacheKey(p, sel), withoutVisits(forecast));
  await kvTrimPrefix(forecastPrefix(p), MAX_SAVED_FORECASTS);
}

export type ForecastResult = {
  forecast: ForecastResponse;
  /** Shown from the saved copy because the server couldn't be reached. */
  stale: boolean;
  /** When the copy was fetched (ms). */
  fetched: number;
  /** Why the server couldn't be reached, when stale. */
  error?: string;
  /** The error itself (DowngradeBlocked, InsecureRefused, a connection failure...). */
  cause?: unknown;
};

/**
 * The forecast, saving every good answer so the last one still shows offline: no signal, a timeout, the server
 * down or erroring, or blocked (https broken). Throws only when there's nothing saved, or when the key was refused
 * (401/403) or the server was reset: then that server's saved copies are deleted too, so a revoked key never keeps
 * showing old data as if fine.
 */
export async function loadForecast(sel?: Selection): Promise<ForecastResult> {
  const p = await current();
  try {
    const forecast = await getForecast(sel, p);
    await saveCopy(p, sel, forecast);
    forecastServer.blocked = null; // https works (again)
    return { forecast, stale: false, fetched: Date.now() };
  } catch (e) {
    if (isRefused(e)) {
      await forgetIfRefused(e, p);
      throw e;
    }
    // an https server that can't connect: is it answering over plain http instead? (asked without the key)
    let err: unknown = e;
    if (isConnectionFailure(e) && (await checkDowngrade(p))) err = new DowngradeBlocked(DOWNGRADE_MESSAGE);
    const cached = await savedCopy(p, sel);
    if (cached) return { ...cached, error: explainError(err), cause: err };
    throw err;
  }
}

async function savedCopy(p: ServerPairing, sel?: Selection): Promise<ForecastResult | null> {
  await adoptLegacyCopies(p);
  const cached = await kvGet<ForecastResponse>(cacheKey(p, sel));
  if (!cached) return null;
  try {
    return { forecast: normalizeForecast(cached.value), stale: true, fetched: cached.updated };
  } catch {
    return null; // a damaged copy: as if none
  }
}

/** The saved copy for a selection on the paired server, if any (shown at once while the fresh one loads). */
export async function cachedForecast(sel?: Selection): Promise<ForecastResult | null> {
  const p = forecastServer.loaded ? forecastServer.pairing : await loadPairing();
  return p ? savedCopy(p, sel) : null;
}

/** Forget saved forecasts and property lists, for every server (on unpair or pairing another server). */
function clearForecastCache() {
  return kvDeletePrefix(CACHE_PREFIX);
}

// ---------------------------------------------------------------- display helpers

/** Every animal's best windows, best first. Groups the server didn't model are simply absent. */
export function bestWindows(fc: ForecastResponse, animal: string, propertyId?: number): ForecastWindow[] {
  const a = fc.animals[animal];
  if (!a) return [];
  let ws = a.windows;
  if (propertyId !== undefined) {
    const prop = fc.properties?.find((p) => p.property_id === propertyId);
    const per = prop?.animals?.[animal]?.windows;
    ws = per ?? ws.filter((w) => w.property_id === undefined || w.property_id === propertyId);
  }
  return [...ws].sort((x, y) => rank(y) - rank(x));
}

/** Animals in a sensible order: any deer first, then the rest as the server lists them. */
export function animalOrder(fc: ForecastResponse): string[] {
  const pref = ['deer_all', 'buck', 'doe', 'fawn'];
  const keys = Object.keys(fc.animals);
  return [...pref.filter((k) => keys.includes(k)), ...keys.filter((k) => !pref.includes(k))];
}

/**
 * The Server screen's note for photos at the top of a storage that wait for a camera, or null when there are none
 * (or the server is older and doesn't say).
 */
export function waitingForCameraNote(st?: { waiting_for_camera?: unknown } | null): string | null {
  const w = st?.waiting_for_camera;
  const n = w && typeof w === 'object' ? (w as { total?: unknown }).total : w;
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 1) return null;
  const k = Math.floor(n);
  return `${k.toLocaleString()} ${k === 1 ? 'photo at the top of a storage is' : 'photos at the top of a storage are'} waiting for a camera.`;
}

export function statusMessage(status?: string): string | null {
  switch (status) {
    case undefined:
    case 'ok':
      return null;
    case 'building':
      return 'The server is still building its first forecast. Check back in a few minutes.';
    case 'no_data':
      return "The server hasn't processed any photos yet.";
    case 'not_enough_visits':
      return 'Not enough visits on camera yet to forecast any animal. It needs at least a dozen.';
    default:
      return `Server status: ${status}`;
  }
}

/**
 * The server's times are wall-clock times at the camera, with no zone (YYYY-MM-DDTHH:MM[:SS]). Read them as
 * this phone's local wall clock so they show exactly as the server wrote them.
 */
export function parseLocal(ts: string): Date {
  const m = typeof ts === 'string' ? /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(ts) : null;
  if (!m) return new Date(NaN);
  const d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0));
  // Feb 30 or month 13 would roll over to another day: not a time (an hour the clocks skip still is one)
  return d.getMonth() === +m[2] - 1 && d.getDate() === +m[3] && +(m[4] ?? 0) < 24 && +(m[5] ?? 0) < 60 ? d : new Date(NaN);
}

export const pct = (p: number) => `${Math.round(p * 100)}%`;
/** A best sit's chance of a visit, as shown: never "100%" (a rough guess, not a promise), the same as the web app. Display only. */
/**
 * A best sit's chance as a whole percent, as the server worked it out (its calibrated `pct`, the same number the web
 * app shows), or null while the server has no reliable percentage (p null). Older servers: from p, capped at 99.
 */
export function windowPct(w: Pick<ForecastWindow, 'p' | 'pct'>): number | null {
  // only a whole 1..99 from the server is a percentage (never "150%", "-3%", "53.7%" or "0%"); junk means none
  if (w.pct !== undefined) return typeof w.pct === 'number' && Number.isInteger(w.pct) && w.pct >= 1 && w.pct <= 99 ? w.pct : null;
  // an older server without pct: from p (0..1), capped at 1..99, the same as the web app
  if (typeof w.p !== 'number' || !Number.isFinite(w.p) || w.p < 0 || w.p > 1) return null;
  return Math.max(1, Math.min(99, Math.round(w.p * 100)));
}

/** A sit's past record in full, or why it has none (record_basis, else record_reason): text only, else null. */
export function recordNote(w: Pick<ForecastWindow, 'record_basis' | 'record_reason'>): string | null {
  for (const t of [w.record_basis, w.record_reason]) if (typeof t === 'string' && t.trim()) return t.trim();
  return null;
}

const PCT_REASONS = ['no_location', 'checking', 'more_weeks', 'part', 'not_reliable'] as const;
/** A sit's own pct_reason when the server sends a known one (newer servers), else undefined (use the animal's). */
export function windowReason(w: Pick<ForecastWindow, 'pct_reason'>): AnimalForecast['pct_reason'] | undefined {
  return (PCT_REASONS as readonly unknown[]).includes(w.pct_reason) ? w.pct_reason : undefined;
}

/** What a sit's record counts: "recent" (last 4 weeks), "season", or null (an older server, no record, or junk). */
export function recordPeriod(w: Pick<ForecastWindow, 'record_period'>): 'recent' | 'season' | null {
  return w.record_period === 'recent' || w.record_period === 'season' ? w.record_period : null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Dec 19" from the server's YYYY-MM-DD, or null for anything that isn't a real date. */
export function throughLabel(d: unknown): string | null {
  const m = typeof d === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(d) : null;
  if (!m) return null;
  const t = new Date(+m[1], +m[2] - 1, +m[3]);
  return t.getMonth() === +m[2] - 1 && t.getDate() === +m[3] ? `${MONTHS[t.getMonth()]} ${t.getDate()}` : null;
}

/**
 * The one plain note under the best sits when any card leads with the last 4 weeks (newer servers), or null: what the
 * cameras saw, through which day, and that it isn't the chance for next week. Tests on real photos found every simple
 * count misses the next week by about 2 days of 7, so the record is never worded as a chance. The same words as the
 * web app's recentNote.
 */
export function recentNote(windows: Pick<ForecastWindow, 'record_period' | 'record_through' | 'record_hits' | 'record_sits'>[]): string | null {
  const recent = windows.filter((w) => recordPeriod(w) === 'recent' && Number.isInteger(w.record_hits) && Number.isInteger(w.record_sits) && (w.record_sits as number) > 0);
  if (!recent.length) return null;
  const days = [...new Set(recent.map((w) => w.record_through).filter((d): d is string => !!throughLabel(d)))].sort();
  const through = !days.length ? '' : days.length === 1 ? `, through ${throughLabel(days[0])}` : `, through ${throughLabel(days[0])}–${throughLabel(days.at(-1))}`;
  return `Day counts are what your cameras saw in the last 4 weeks${through}, not next week’s odds.`;
}

/**
 * The server's honest range for a sit, "about 15–43%", or null (it sent one %, or none). The server sends whole
 * numbers from 1 to 99, low first; an answer that isn't that (damaged, or changed) is set right where it can be
 * (rounded, kept in 1..99, turned the right way round) and is no range at all where it can't (not numbers, or both
 * ends the same, or an end that is no percentage at all: below 0 or above 100), so the card never shows
 * "about 43–15%", "about -5–150%" or an empty "about 1–99%".
 */
export function sitRange(w: Pick<ForecastWindow, 'pct_low' | 'pct_high'>): string | null {
  // a percentage is 0 to 100: an end outside that (-5, 150) is damaged, and "about 1–99%" would say nothing
  const end = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100 ? Math.max(1, Math.min(99, Math.round(v))) : null);
  const a = end(w.pct_low);
  const b = end(w.pct_high);
  if (a === null || b === null || a === b) return null;
  return `about ${Math.min(a, b)}–${Math.max(a, b)}%`;
}

/** Why there's no percentage (the server's pct_note), or null when there is one or the server is older. */
export function pctNote(a: Pick<AnimalForecast, 'pct_note' | 'show_pct' | 'pct_reason'> | undefined): string | null {
  if (a?.pct_reason === 'no_location') return null; // the page's location banner says it, with the way to fix it
  return a && a.show_pct === false && typeof a.pct_note === 'string' && a.pct_note ? a.pct_note : null;
}

/**
 * No location is set for some property in the forecast (newer servers: location_missing; older ones: a property's
 * location_set false), so no sunrise, sunset or weather and no week forecast there.
 */
export function locationMissing(fc: Pick<ForecastResponse, 'location_missing' | 'properties'> & { animals?: unknown } | null | undefined): boolean {
  if (!fc) return false;
  if (fc.location_missing === true) return true;
  // an animal's pct_reason no_location says so too (so the card's "Location needed" always has the banner's fix beside it)
  const animals = fc.animals && typeof fc.animals === 'object' ? Object.values(fc.animals as Record<string, unknown>) : [];
  if (animals.some((a) => !!a && typeof a === 'object' && (a as { pct_reason?: unknown }).pct_reason === 'no_location')) return true;
  if (typeof fc.location_missing === 'boolean') return false;
  return (Array.isArray(fc.properties) ? fc.properties : []).some((p) => !!p && p.location_set === false);
}

/**
 * The Server screen's no-location row, or null when there's nothing to set. The server's status says only yes or
 * no; with the forecast (when the screen has it) the row names the properties that lack one, and doesn't say the
 * whole week has no forecast when some properties have theirs.
 */
export function locationRow(
  status: Pick<ServerStatus, 'location_set'> | null | undefined,
  fc?: Pick<ForecastResponse, 'location_missing' | 'properties'> | null,
): { label: string; sub: string } | null {
  if (status?.location_set !== false) return null;
  const named = namedProperties(fc);
  const missing = named.filter((p) => p.location_set === false).map((p) => p.name.trim());
  const located = named.filter((p) => p.location_set === true);
  if (missing.length && located.length) {
    return {
      label: `No location set for ${nameList(missing)}`,
      sub: `No sunrise, sunset, weather or week forecast there. Tap to set ${missing.length === 1 ? 'it' : 'them'} in ${settingsPath('Location & time')}.`,
    };
  }
  return {
    label: 'No location set: no sunrise, sunset, weather or week forecast',
    sub: `Tap to set your cameras’ location in ${settingsPath('Location & time')}.`,
  };
}

/** The Server screen's row when the server has no animal models (only when it says so), or null. */
export function modelsRow(status: Pick<ServerStatus, 'detector_installed'> | null | undefined): { label: string; sub: string } | null {
  if (status?.detector_installed !== false) return null;
  return {
    label: 'The animal models are missing',
    sub: `New photos wait and nothing is counted until they’re downloaded. Tap to open ${settingsPath('Advanced')}, then Detection models.`,
  };
}

/** The forecast's properties that have a name to say (a list that isn't one, or junk in it, is none). */
function namedProperties(fc: Pick<ForecastResponse, 'properties'> | null | undefined): PropertyForecast[] {
  const list: unknown = fc?.properties;
  return Array.isArray(list) ? list.filter((p) => !!p && typeof p === 'object' && typeof p.name === 'string' && p.name.trim() !== '') : [];
}

/** "A", "A and B", "A, B and C", "A, B and 3 more" (never a list that fills the banner). */
function nameList(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  return `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`;
}

/**
 * What the no-location banner says, or null when every property in the forecast has its location. It says only
 * what is true of the screen under it:
 *   - which properties have no location, by name, when the server says (and the ones the forecast below is for);
 *   - "no forecast for the coming week" only when no sits are shown; with sits on screen it says what they lack.
 * `admin`: the owner is told where to set it (the button is beside the words); a share key is told it's the owner's
 * to set. `sits`: how many best sits the page shows under the banner.
 */
export function locationBanner(
  fc: Pick<ForecastResponse, 'location_missing' | 'properties'> | null | undefined,
  o: { admin: boolean; sits: number },
): string | null {
  if (!fc || !locationMissing(fc)) return null;
  const named = namedProperties(fc);
  const missing = named.filter((p) => p.location_set === false).map((p) => p.name.trim());
  const located = named.filter((p) => p.location_set === true).map((p) => p.name.trim());
  const where = settingsPath('Location & time');
  // some have one, some don't: name both sides, and claim nothing about the sits that are shown
  if (missing.length && located.length) {
    const them = missing.length === 1 ? 'it' : 'them';
    const lead = o.admin
      ? `No location set for ${nameList(missing)}: no sunrise, sunset, weather or week forecast there. Set ${them} in ${where}.`
      : `The server’s owner hasn’t set the location for ${nameList(missing)} yet, so there are no sunrise, sunset or weather times and no forecast for the coming week there.`;
    return `${lead} ${o.sits ? 'The forecast below is for' : 'The forecast is only for'} ${nameList(located)}.`;
  }
  // none has one (or the server doesn't say which): the whole forecast is affected
  const who = missing.length > 1 ? ` for ${nameList(missing)}` : '';
  if (o.admin) {
    const lead = `No location set${who}: set your cameras’ location in ${where} for sunrise, sunset and weather.`;
    return `${lead} ${o.sits ? 'Until then the sits below go without them.' : 'Until then there’s no forecast for the coming week.'}`;
  }
  const lead = `The server’s owner hasn’t set the cameras’ location${who} yet, so there are no sunrise, sunset or weather times`;
  return o.sits ? `${lead}. The sits below go without them.` : `${lead} and no forecast for the coming week.`;
}

/**
 * The server's first check against the photos is still running (a percentage may come within minutes), as opposed to
 * too little data: its self_check is pending, or its pct_note says "Checking…".
 */
export function pctPending(fc: Pick<ForecastResponse, 'self_check'> | null | undefined, a: Pick<AnimalForecast, 'pct_note'> | undefined): boolean {
  return fc?.self_check?.pending === true || (typeof a?.pct_note === 'string' && a.pct_note.startsWith('Checking'));
}

/**
 * Why a sit has no %, in a few words for the card: "Checking…", "Not reliable enough yet" (the server checked and
 * found its percentages off) or "Needs more weeks of photos". From the server's pct_reason; older servers: its note.
 */
export function noPctLabel(fc: Pick<ForecastResponse, 'self_check'> | null | undefined,
  a: Pick<AnimalForecast, 'pct_note' | 'pct_reason'> | undefined): string {
  // no location: the real cause, before "Checking…" (the check can't pass without one)
  const r = a?.pct_reason === 'no_location' ? 'no_location' : fc?.self_check?.pending ? 'checking' : a?.pct_reason || (pctPending(fc, a) ? 'checking' : /reliable/.test(a?.pct_note || '') ? 'not_reliable' : 'more_weeks');
  return r === 'no_location' ? 'Location needed' : r === 'checking' ? 'Checking…' : r === 'part' ? 'All cameras only' : r === 'not_reliable' ? 'Not reliable yet' : 'More weeks needed';
}

/** "How often it was right" from the server's self-check, or null (an older server, or not enough checked data yet). */
export function accuracyNote(a: Pick<AnimalForecast, 'accuracy_note' | 'show_pct'> | undefined): string | null {
  return a && a.show_pct !== false && typeof a.accuracy_note === 'string' && a.accuracy_note ? a.accuracy_note : null;
}

export const sitPct = (p: number | null) => (typeof p === 'number' ? `${Math.min(99, Math.round(p * 100))}%` : '');

export function fmtWindow(w: ForecastWindow): { day: string; time: string } {
  const a = parseLocal(w.start),
    b = parseLocal(w.end);
  const t = (d: Date) => d.toLocaleTimeString([], { hour: 'numeric', minute: d.getMinutes() ? '2-digit' : undefined });
  return { day: a.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }), time: `${t(a)} – ${t(b)}` };
}

export type DayRow = {
  date: string;
  label: string;
  hours: { hour: number; ts?: string; p: number | null; ratio?: number; q?: number; heat?: Heat; past?: boolean }[];
  best: number;
};

/**
 * An animal's hourly odds grouped by day, for the 7-day grid. Given `now`, days before today are left out and
 * hours that have passed are marked `past` (grayed out), so an old saved copy never reads as still to come.
 */
export function dayRows(hours: AnimalForecast['hours'], days = 7, now?: Date): DayRow[] {
  const by = new Map<string, DayRow>();
  const today = now ? localIso(now).slice(0, 10) : '';
  for (const h of hours ?? []) {
    if (!h || !isTime(h.ts) || (!isNum(h.p) && !(h.p === null && isNum(h.ratio)))) continue;
    const date = h.ts.slice(0, 10);
    if (now && date < today) continue;
    let row = by.get(date);
    if (!row) {
      if (by.size >= days) continue;
      row = { date, label: parseLocal(date).toLocaleDateString([], { weekday: 'short', day: 'numeric' }), hours: [], best: 0 };
      by.set(date, row);
    }
    const start = parseLocal(h.ts);
    const past = !!now && start.getTime() + 3600e3 <= now.getTime();
    row.hours.push({
      hour: start.getHours(), ts: h.ts, p: h.p, heat: h.heat,
      ...(typeof h.ratio === 'number' ? { ratio: h.ratio } : {}), ...(typeof h.q === 'number' ? { q: h.q } : {}), ...(past ? { past } : {}),
    });
    row.best = Math.max(row.best, rank(h));
  }
  return [...by.values()];
}

/** The 7-day grid's colors, in plain words (its legend): cold is "quiet", warm "busy", hot "best". */
export const HEAT_WORDS: Record<Heat, string> = { cold: 'quiet', usual: 'usual', warm: 'busy', hot: 'best' };

/** The grid's server colors as the web app's color bands (plainWords oddsLead): the bubble's words match the square. */
const HEAT_Q: Record<Heat, number> = { cold: 1, usual: 3, warm: 4, hot: 5 };

/**
 * A tapped square of the 7-day grid, in plain words, the same as the web app's bubble (a phone has no hover):
 * "Fri, Dec 25, 6–7 PM. Best time: 6 times better than usual, about 32%. 27°F, clear, calm. West Fork."
 * usual: the animal's usual hour in shooting light (the odds compare with it); wx: that hour's weather (and
 * whether it's in shooting light); now: to say "Today". No "×2.6" and no air pressure.
 */
export function gridHourLabel(
  date: string,
  h: DayRow['hours'][number],
  o: { property?: string; usual?: number; wx?: ForecastHour | null; now?: Date } = {},
): string {
  const today = !!o.now && localIso(o.now).slice(0, 10) === date;
  const when = `${today ? 'Today' : parseLocal(date).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${hourSpan(h.hour)}.`;
  const where = o.property ? `${o.property}.` : '';
  if (h.past) return [when, 'Already past.', where].filter(Boolean).join(' ');
  // in shooting light unless the server says it isn't
  const live = o.wx?.shooting_light !== false;
  // no percentage while the server hasn't found its percentages reliable yet (p null)
  const chance = typeof h.p === 'number' ? `about ${Math.max(1, Math.min(99, Math.round(100 * h.p)))}%` : '';
  const tail = chance ? `, ${chance}.` : '.';
  // the server's own ratio and color band (newer servers: the same cut points as the web app), else worked out here
  const r = typeof h.ratio === 'number' ? h.ratio : o.usual && o.usual > 0 && typeof h.p === 'number' ? h.p / o.usual : null;
  let rating: string;
  if (r !== null) {
    rating = `${live ? oddsLead(h.q ?? (h.heat ? HEAT_Q[h.heat] : qOfRatio(r)), r) : cap(oddsWords(r))}${tail}`;
  } else rating = h.heat ? `${cap(HEAT_WORDS[h.heat])}${tail}` : chance ? `${cap(chance)}.` : '';
  const wx = weatherWords(o.wx).join(', ');
  return [when, rating, wx ? `${cap(wx)}.` : '', live ? '' : 'Outside shooting light.', where].filter(Boolean).join(' ');
}

/**
 * A best sit's odds and weather in plain words, as on the web app's cards: "3 times better than usual" and
 * "27°F · clear · calm". p: the window's chance of a visit in its 2 hours; usual: a usual hour in shooting light.
 */
export function sitWords(
  p: number | null,
  usual: number | undefined,
  wx?: ForecastHour | null,
  ratio?: number,
): { odds: string | null; weather: string | null } {
  // newer servers send the window's own ratio (against what a usual sit really had); else the 2 hours' usual
  // chance, as the web app works it out
  const u2 = usual && usual > 0 ? 1 - (1 - usual) * (1 - usual) : 0;
  const r = typeof ratio === 'number' ? ratio : u2 > 0 && typeof p === 'number' ? p / u2 : null;
  const w = weatherWords(wx);
  return { odds: r !== null ? cap(oddsWords(r)) : null, weather: w.length ? w.join(' · ') : null };
}

/** The forecast's weather hours (one property's when it has its own) by hour ("YYYY-MM-DDTHH"), for the plain words. */
export function weatherByHour(fc: ForecastResponse | null | undefined, propertyId?: number): Map<string, ForecastHour> {
  const hours = (propertyId !== undefined ? fc?.properties?.find((p) => p.property_id === propertyId)?.hours : undefined) ?? fc?.hours ?? [];
  const m = new Map<string, ForecastHour>();
  for (const h of hours) if (h && typeof h.ts === 'string') m.set(h.ts.slice(0, 13), h);
  return m;
}

/** Windows that haven't ended yet (an old saved copy can hold some that have). */
export function upcomingWindows(ws: ForecastWindow[], now = new Date()): ForecastWindow[] {
  return ws.filter((w) => parseLocal(w.end).getTime() > now.getTime());
}

/** The hourly odds for an animal, for one property when the server gives per-property blocks. */
export function animalHours(fc: ForecastResponse, animal: string, propertyId?: number): AnimalForecast['hours'] {
  if (propertyId !== undefined) {
    const per = fc.properties?.find((p) => p.property_id === propertyId)?.animals?.[animal]?.hours;
    if (per) return per;
  }
  return fc.animals[animal]?.hours ?? [];
}

/**
 * A camera's photo time as a day only: "Today", "Yesterday" or a date. Never a time of day or "minutes ago": a
 * per-camera last-photo time would work as a live game-location alert (see the app's legal rules).
 */
export function dayOnly(ts: string | null | undefined, now = new Date()): string {
  if (!ts) return '—';
  const d = parseLocal(ts);
  if (Number.isNaN(d.getTime())) return '—';
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86400e3);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  return d.toLocaleDateString([], { year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric', month: 'short', day: 'numeric' });
}

// ---------------------------------------------------------------- camera picker

export type CameraChoice = { camera: string; name: string; property_id: number };

/**
 * The cameras in a selection, for the camera picker: every camera on the chosen property, or on every property
 * when none is chosen. Only what GET /properties returned, so a share key's camera limits apply as the server set
 * them. The picker is shown only when this has two or more.
 */
export function camerasIn(props: ServerProperty[] | null | undefined, propertyId?: number): CameraChoice[] {
  const out: CameraChoice[] = [];
  for (const p of props ?? []) {
    if (propertyId !== undefined && p.property_id !== propertyId) continue;
    for (const c of Array.isArray(p.cameras) ? p.cameras : []) {
      if (c && typeof c.camera === 'string') out.push({ camera: c.camera, name: String(c.name || c.camera), property_id: p.property_id });
    }
  }
  return out;
}

/** What the forecast screen asks for: one camera, else one property, else everything the key can see. */
/**
 * The forecast's property and camera choice, one for the app: the "Cameras:" picker on the Forecast screen and on
 * the Season log is the same choice in two places (cameraPick.ts; the server's web page has one "Cameras:" picker for
 * its whole page). Kept in memory only, for this launch; undefined: everything this key can see.
 */
export const forecastPick = reactive<{ propertyId?: number; cameraId?: string; /** Several cameras checked one by one ("Pick cameras…") */ mix?: Selection }>({});
/** Back to every camera. */
export const clearPick = () => Object.assign(forecastPick, { propertyId: undefined, cameraId: undefined, mix: undefined });
/** The choice as the server takes it; undefined: every camera. */
export const pickedSelection = () => selectionFor(forecastPick.propertyId, forecastPick.cameraId, forecastPick.mix);

export function selectionFor(propertyId?: number, camera?: string, mix?: Selection): Selection | undefined {
  if (mix) return mix;
  if (camera) return { cameras: [camera] };
  if (propertyId !== undefined) return { properties: [propertyId] };
  return undefined;
}

// ---------------------------------------------------------------- cameras (admin): location and facing

/**
 * Whether the server keeps a camera's facing: it sends the `facing` field (null when not set) in the admin's
 * property list. Older servers don't, and the app then never offers to save a facing there.
 */
export const supportsFacing = (props: ServerProperty[] | null | undefined) =>
  (props ?? []).some((p) => p.cameras.some((c) => c.facing !== undefined));

/** Whether the server keeps a camera's field of view (`fov` in the admin's list, null when not set). */
export const supportsFov = (props: ServerProperty[] | null | undefined) =>
  (props ?? []).some((p) => p.cameras.some((c) => c.fov !== undefined));

/** Admin only: set a camera's location (both, or both null) and, on servers that keep it, its facing. */
export type CameraPlace = { lat: number | null; lon: number | null; facing?: number | null; fov?: number | null };

/**
 * Admin only: PATCH /api/v1/cameras/{camera} with the camera's location and (when given) facing. Only asked for after
 * the user confirmed it in a dialog: nothing is ever saved to the server on its own. Returns the server's copy.
 */
export async function saveCameraPlace(camera: string, place: CameraPlace): Promise<ServerCamera> {
  const { url, headers } = await adminRequest(`/cameras/${encodeURIComponent(camera)}`);
  const body: Record<string, number | null> = { lat: place.lat, lon: place.lon };
  if (place.facing !== undefined) body.facing = place.facing === null ? null : normalizeFacing(place.facing);
  if (place.fov !== undefined) body.fov = place.fov === null ? null : normalizeFov(place.fov);
  const r = await patchJson(url, body, { headers, timeoutMs: TIMEOUT });
  const [cam] = normalizeProperties([{ property_id: 0, name: '', cameras: [{ camera, name: camera, ...(r && typeof r === 'object' ? r : {}) }] }], 'admin')![0].cameras;
  return cam;
}

// ---------------------------------------------------------------- cameras (admin): which watch the same spot

/** How far a camera sees, in whole meters (the server's range_m): 3 to 150, or null (the server's default). */
export const RANGE_MIN_M = 3;
export const RANGE_MAX_M = 150;
export function normalizeRange(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= RANGE_MIN_M && v <= RANGE_MAX_M ? v : null;
}

/** Whether the server works out which cameras watch the same spot: it sends `range_m` in the admin's list. */
export const supportsViews = (props: ServerProperty[] | null | undefined) =>
  (props ?? []).some((p) => p.cameras.some((c) => c.range_m !== undefined));

/** auto: worked out from the map; own: on its own (set by hand); hand: with other cameras (set by hand). */
export type CameraViewMode = 'auto' | 'own' | 'hand';
export type CameraViews = {
  default_range_m: number;
  groups: { cameras: string[]; names: string[]; how: 'map' | 'hand'; text: string }[];
  cameras: Record<string, { view: CameraViewMode; group: number | null; placed: boolean; range_m: number | null }>;
};

function normalizeViews(r: any): CameraViews {
  const groups = (Array.isArray(r?.groups) ? r.groups : [])
    .filter((g: any) => g && Array.isArray(g.cameras))
    .map((g: any) => ({
      cameras: g.cameras.map(String),
      names: Array.isArray(g.names) ? g.names.map(String) : g.cameras.map(String),
      how: g.how === 'hand' ? 'hand' : 'map',
      text: typeof g.text === 'string' ? g.text : '',
    }));
  const cameras: CameraViews['cameras'] = {};
  for (const [k, v] of Object.entries((r && typeof r.cameras === 'object' && r.cameras) || {})) {
    const c = v as any;
    cameras[k] = {
      view: c?.view === 'own' || c?.view === 'hand' ? c.view : 'auto',
      group: typeof c?.group === 'number' && c.group >= 0 && c.group < groups.length ? c.group : null,
      placed: !!c?.placed,
      range_m: normalizeRange(c?.range_m),
    };
  }
  return { default_range_m: normalizeRange(r?.default_range_m) ?? 30, groups, cameras };
}

/** Admin only: GET /api/v1/camera-views, the groups of cameras that watch the same spot. */
export async function getCameraViews(): Promise<CameraViews> {
  const { url, headers } = await adminRequest('/camera-views');
  return normalizeViews(await getJson(url, { headers, timeoutMs: TIMEOUT }));
}

/**
 * Admin only: the owner's "Same spot as" for a camera (PUT /api/v1/cameras/{camera}/view): 'auto' (from the map),
 * 'own' (on its own) or 'same' with another camera. A setting by hand always wins over the map. Returns the groups.
 */
export async function setCameraView(camera: string, view: 'auto' | 'own' | 'same', withCamera?: string): Promise<CameraViews> {
  const { url, headers } = await adminRequest(`/cameras/${encodeURIComponent(camera)}/view`);
  const body = view === 'same' ? { view, with: withCamera } : { view };
  return normalizeViews(await putJson(url, body, { headers, timeoutMs: TIMEOUT }));
}

/** Admin only: how far the camera sees, in meters (null: the server's default). */
export async function saveCameraRange(camera: string, rangeM: number | null): Promise<void> {
  const { url, headers } = await adminRequest(`/cameras/${encodeURIComponent(camera)}`);
  await patchJson(url, { range_m: rangeM === null ? null : normalizeRange(rangeM) }, { headers, timeoutMs: TIMEOUT });
}

// ---------------------------------------------------------------- activity (the Season log, a linked spot's visits)

/**
 * The server's own notice for keys with the activity scope (chforecast access.ACTIVITY_NOTICE), shown every time
 * activity is on screen.
 */
export const ACTIVITY_NOTICE =
  "Some states restrict sharing recent game sightings or trail-camera data during hunting season. You're responsible for following your state's laws.";

/** Admins, and share keys the server owner gave the activity scope. The server enforces it anyway (403). */
export const canSeeActivity = (p: ServerPairing | null | undefined = forecastServer.pairing) =>
  !!p && (p.role === 'admin' || (Array.isArray(p.scopes) && p.scopes.includes('activity')));


