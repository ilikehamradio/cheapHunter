/**
 * The shared, typed client for a CheapHunter Forecast server: the same calls, types and junk checks for the phone app
 * and for the app the server serves from its own origin (the server shell, src/server). Every answer goes through a
 * normalize function first, so a missing field, a wrong type or a value out of range ends as a plain "not set yet",
 * never a crash or a silent wrong number.
 *
 * Types of the forecast itself live in lib/forecastServer.ts (imported as types only, so nothing else comes with them).
 * The routes this client uses are listed in CLIENT_ROUTES; the server's tests check each one still exists and is
 * gated the same way (CheapHunterForecast tests/test_one_ui.py).
 */
import type { ForecastResponse, Role, WhoAmI } from '../forecastServer';
import { getJson, HttpError, postJson } from '../platform/http';
import { authHeaders } from './transport';

/** Every route the shared client calls, as "METHOD path" (kept in step with the server's contract test). */
export const CLIENT_ROUTES = [
  'GET /api/v1/health',
  'GET /api/v1/whoami',
  'GET /api/v1/forecast',
  'GET /api/v1/properties',
  'GET /web/api/season',
  'GET /web/api/setup/status',
  'POST /web/api/login',
  'POST /web/api/logout',
] as const;

export type Http = { getJson: typeof getJson; postJson: typeof postJson };
const defaultHttp: Http = { getJson, postJson };

export type ChfSession = {
  /** The server's origin, e.g. "https://forecast.example.com" (no trailing slash), or "" for the page's own origin. */
  base: string;
  /** The key (bearer), or COOKIE_SESSION ('') when the server's own cookie signs the browser in. */
  token: string;
};

// ---------------------------------------------------------------- small checks

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const count = (v: unknown): number => {
  const n = num(v);
  return n !== undefined && n >= 0 ? Math.round(n) : 0;
};
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);
const isTs = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v);
const hour = (v: unknown): number | null => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 23 ? (v as number) : null);

// ---------------------------------------------------------------- setup and sign-in

export type SetupState = {
  claimed: boolean;
  /** The owner's setup steps aren't all done yet (null: unknown, e.g. not signed in). */
  unfinished: boolean | null;
};

/** GET /web/api/setup/status: has the server been set up? A server that doesn't say counts as set up. */
export function normalizeSetupStatus(raw: unknown): SetupState {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return { claimed: r.claimed !== false, unfinished: typeof r.finished === 'boolean' ? !r.finished : null };
}

/** whoami, cleaned: anything but "admin" is a read-only share key; scopes and limits only of the right types. */
export function normalizeWhoAmI(raw: unknown): WhoAmI {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const role: Role = r.role === 'admin' ? 'admin' : 'share';
  const ints = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is number => Number.isInteger(x)) : null);
  const strs = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null);
  return {
    role,
    ...(Number.isInteger(r.key_id) ? { key_id: r.key_id as number } : {}),
    ...(str(r.label) ? { label: r.label as string } : {}),
    scopes: strs(r.scopes) ?? [],
    ...(role === 'share' && r.tier === 'privileged' ? { tier: 'privileged' } : {}),
    properties: ints(r.properties),
    cameras: strs(r.cameras),
  };
}

/** What signing in with a pasted key did. */
export type SignIn = { kind: 'admin' } | { kind: 'share'; token: string } | { kind: 'error'; message: string };

export const SIGNIN_EMPTY = 'Paste your access key, a pairing code, or the message someone sent you.';
export const SIGNIN_WRONG = "That key doesn't work on this server. Check you copied all of it, or ask the owner for a new one.";

/**
 * The key from what was pasted: a share message (it holds a JSON pairing or a "Key:" line), a pairing link, or the
 * bare key or pairing code. Whitespace and quotes around it are dropped. '' when nothing usable is there.
 */
export function keyFromPaste(text: string): string {
  const t = String(text ?? '').trim();
  if (!t) return '';
  const json = /\{[\s\S]*\}/.exec(t);
  if (json) {
    try {
      const o = JSON.parse(json[0]);
      if (o && typeof o === 'object') {
        if (typeof o.token === 'string' && o.token.trim()) return o.token.trim();
        if (typeof o.code === 'string' && o.code.trim()) return o.code.trim();
        return '';
      }
    } catch {
      // not JSON: try the other forms
    }
  }
  // a share key in a message: it starts with chs_ (the server's share keys)
  const share = /(?:^|[^A-Za-z0-9_])(chs_[A-Za-z0-9_-]{8,})/.exec(t);
  if (share) return share[1];
  const line = /(?:^|[\s.!?,;:])(?:access key|key|token|code)\s*:\s*(\S+)/i.exec(t);
  if (line) return line[1].replace(/^["'`]+|["'`.,;]+$/g, '');
  const one = t.replace(/^["'`]+|["'`]+$/g, '');
  return one.length <= 200 && KEY_CHARS.test(one) ? one : '';
}

/** What a bare key or pairing code is made of (no spaces, braces or quotes). */
const KEY_CHARS = /^[A-Za-z0-9._~+/=-]+$/;

// ---------------------------------------------------------------- Patterns (the season at a glance)

export type PatternRow = {
  group: string;
  name: string;
  visits: number;
  /** Visits a day over the days the cameras ran. */
  perDay: number;
  most: number;
  /** The best 2 hours' first hour (0-23), or null when the server sent none. */
  bestHour: number | null;
  light: string | null;
  temp: string | null;
  moon: string | null;
  /** Last visit, the server's local time, or null. */
  last: string | null;
};

export type Patterns = {
  /** photos: null for a key that may not see photos (the server doesn't say how many there are). */
  tiles: { photos: number | null; visits: number; cameraDays: number; deer: number; buck: number; doe: number };
  rows: PatternRow[];
  /** Animal groups with a time-of-day row, most important first. */
  groups: string[];
  names: Record<string, string>;
  /** Visits a day starting in each hour, 24 numbers (0 for hours without data). */
  tod: Record<string, number[]>;
  first: string | null;
  last: string | null;
  /** Which cameras have photos dated in the future (a wrong clock), in the server's words; null: none, or an older server. */
  futureNote: string | null;
};

/**
 * The Patterns part of GET /web/api/season. A share key without the activity scope gets empty lists from the server;
 * junk (wrong types, negative counts, a time-of-day row that isn't 24 numbers) is cleaned or dropped here.
 */
export function normalizePatterns(raw: unknown): Patterns {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const t = r.tiles && typeof r.tiles === 'object' ? r.tiles : {};
  const names: Record<string, string> = {};
  for (const [k, v] of Object.entries(r.names && typeof r.names === 'object' ? r.names : {})) if (str(v)) names[k] = v as string;
  const tod: Record<string, number[]> = {};
  for (const [g, row] of Object.entries(r.tod && typeof r.tod === 'object' ? r.tod : {})) {
    if (!Array.isArray(row) || row.length !== 24) continue;
    tod[g] = row.map((v) => Math.max(0, num(v) ?? 0));
  }
  const rows: PatternRow[] = [];
  for (const s of Array.isArray(r.summary) ? r.summary : []) {
    if (!s || typeof s !== 'object' || !str(s.group)) continue;
    const visits = count(s.visits);
    if (!visits) continue;
    rows.push({
      group: s.group,
      name: str(s.name) ?? names[s.group] ?? s.group,
      visits,
      perDay: Math.max(0, num(s.per_day) ?? 0),
      most: Math.max(1, count(s.most)),
      bestHour: Array.isArray(s.best_2h) ? hour(s.best_2h[0]) : null,
      light: str(s.best_light) ?? null,
      temp: str(s.best_temp) ?? null,
      moon: str(s.best_moon) ?? null,
      last: isTs(s.last) ? s.last : null,
    });
  }
  const groups = (Array.isArray(r.groups) ? r.groups : []).filter((g: unknown): g is string => typeof g === 'string' && !!tod[g]);
  const day = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) ? v : null);
  return {
    tiles: {
      photos: t.photos == null ? null : count(t.photos),
      visits: count(t.visits),
      cameraDays: count(t.camera_days),
      deer: count(t.deer_all),
      buck: count(t.buck),
      doe: count(t.doe),
    },
    rows,
    groups,
    names,
    tod,
    first: day(r.first),
    last: day(r.last) ?? day(r.first),
    futureNote: typeof r.future_note === 'string' ? r.future_note.replace(/\s+/g, ' ').trim().slice(0, 600) || null : null,
  };
}

/** An animal's best hours (up to 3), busiest first: [{hour, perDay}]. */
export function bestHours(row: number[] | undefined, n = 3): { hour: number; perDay: number }[] {
  return (row ?? [])
    .map((v, h) => ({ hour: h, perDay: v }))
    .filter((x) => x.perDay > 0)
    .sort((a, b) => b.perDay - a.perDay || a.hour - b.hour)
    .slice(0, n);
}

/** "What moves the odds": the conditions the model found made a visit more (up) or less (down) likely. */
export type OddsCard = { group: string; name: string; visits: number; up: OddsItem[]; down: OddsItem[]; trend: { recent: number; season: number } | null };
export type OddsItem = { factor: string; value: string; x: number };

const ODDS_ORDER = ['doe', 'buck', 'deer_all', 'fawn'];

/** The forecast's learned effects as cards (the web app's oddsHtml), junk-safe. Up to 5 ups and 4 downs each. */
export function oddsCards(fc: Pick<ForecastResponse, 'animals'> | null | undefined): OddsCard[] {
  const animals = fc?.animals && typeof fc.animals === 'object' ? fc.animals : {};
  const keys = Object.keys(animals);
  const order = [...ODDS_ORDER.filter((g) => keys.includes(g)), ...keys.filter((g) => !ODDS_ORDER.includes(g) && g !== 'any')];
  return order.map((g) => {
    const a: any = (animals as any)[g] ?? {};
    const up: OddsItem[] = [], down: OddsItem[] = [];
    for (const [factor, levels] of Object.entries(a.effects && typeof a.effects === 'object' ? a.effects : {})) {
      if (factor === 'block' || factor === 'light' || !Array.isArray(levels)) continue;
      for (const e of levels as any[]) {
        const x = num(e?.x);
        if (x === undefined || x <= 0 || e?.value == null) continue;
        if (x >= 1.25) up.push({ factor, value: String(e.value), x });
        else if (x <= 0.8) down.push({ factor, value: String(e.value), x });
      }
    }
    up.sort((p, q) => q.x - p.x);
    down.sort((p, q) => p.x - q.x);
    const season = num(a.season_per_day), recent = num(a.recent_per_day);
    return {
      group: g,
      name: str(a.name) ?? g,
      visits: count(a.visits ?? a.n_visits),
      up: up.slice(0, 5),
      down: down.slice(0, 4),
      trend: season && season > 0 && recent !== undefined && recent >= 0 ? { recent, season } : null,
    };
  });
}

const MOON_WORDS: Record<string, string> = {
  Overhead: 'With the moon overhead',
  Underfoot: 'With the moon underfoot',
  'Rising or setting': 'Around moonrise or moonset',
  'In between': 'Between the moon’s times',
};

const SINCE_WORDS: Record<string, string> = {
  'under 12 h': 'Within 12 hours of people being there',
  '12–48 h': 'When people were there 12–48 hours before',
  '2–5 days': 'When nobody’s been there for 2–5 days',
  '5+ days': 'When nobody’s been there for 5+ days',
};

/** A condition as the start of a sentence: "When it’s below 30°F", "On a full moon" (web app oddsWhen). */
export function oddsWhen(factor: string, value: string): string {
  const s = String(value);
  if (factor === 'temp') return 'When it’s ' + (/^\d+s$/.test(s) ? 'in the ' + s : s.replace(/^Below/, 'below').replace(/^(\d+°F)\+$/, '$1 or warmer'));
  if (factor === 'moon') return 'On a ' + s.toLowerCase() + ' moon';
  if (factor === 'moonpos') return MOON_WORDS[s] ?? 'Moon: ' + s.toLowerCase();
  if (factor === 'since') return SINCE_WORDS[s] ?? 'Since people were there: ' + s;
  return s;
}

/** The change to the nearest 10% with a real minus sign: " (+40%)", " (−30%)", '' for about usual. */
export function oddsPct(x: number): string {
  const p = Math.round((x - 1) * 10) * 10;
  return p > 0 ? ` (+${p}%)` : p < 0 ? ` (\u2212${-p}%)` : '';
}

// ---------------------------------------------------------------- the client

export type ChfClient = ReturnType<typeof createChfClient>;

/**
 * A client for one server and one session. Bearer sessions send the key in a header; a cookie session (the server
 * shell's owner) sends none, the browser adds the server's own cookie to same-origin requests.
 */
export function createChfClient(session: ChfSession, http: Http = defaultHttp) {
  const at = (path: string) => session.base.replace(/\/+$/, '') + path;
  const opts = (timeoutMs = 20000) => ({ headers: authHeaders(session.token), timeoutMs });
  return {
    session,
    async health(): Promise<{ ok: boolean; version: string | null; apiVersion: number | null }> {
      const r = await http.getJson(at('/api/v1/health'), { headers: { Accept: 'application/json' }, timeoutMs: 8000 });
      return { ok: r?.ok === true, version: str(r?.version) ?? null, apiVersion: num(r?.api_version) ?? null };
    },
    async setupStatus(): Promise<SetupState> {
      return normalizeSetupStatus(await http.getJson(at('/web/api/setup/status'), { headers: { Accept: 'application/json' }, timeoutMs: 8000 }));
    },
    async whoami(): Promise<WhoAmI> {
      return normalizeWhoAmI(await http.getJson(at('/api/v1/whoami'), opts(8000)));
    },
    /**
     * Sign in with what the person pasted. The admin key (or a pairing code) gets the server's httpOnly cookie and is
     * then forgotten here; a share key is handed back for a read-only guest session (the server refuses to give it a
     * cookie, 403). Every failure is a plain sentence.
     */
    async signIn(pasted: string): Promise<SignIn> {
      const token = keyFromPaste(pasted);
      if (!token) return { kind: 'error', message: SIGNIN_EMPTY };
      try {
        await http.postJson(at('/web/api/login'), { token }, { headers: { Accept: 'application/json' }, timeoutMs: 15000 });
        return { kind: 'admin' };
      } catch (e) {
        if (e instanceof HttpError && e.status === 403) return { kind: 'share', token };
        if (e instanceof HttpError && (e.status === 401 || e.status === 422)) return { kind: 'error', message: SIGNIN_WRONG };
        if (e instanceof HttpError && (e.status === 400 || e.status === 409 || e.status === 429) && e.detail) return { kind: 'error', message: e.detail };
        if (e instanceof HttpError) return { kind: 'error', message: `The server had a problem signing you in (HTTP ${e.status}). Try again in a minute.` };
        return { kind: 'error', message: "Couldn't reach the server. Check it's running, then try again." };
      }
    },
    async signOut(): Promise<void> {
      try {
        await http.postJson(at('/web/api/logout'), {}, { headers: { Accept: 'application/json' }, timeoutMs: 8000 });
      } catch {
        // signed out here anyway: the cookie runs out or is replaced at the next sign-in
      }
    },
    /** GET /web/api/season as sent (the caller normalizes the parts it shows: normalizePatterns, normalizeSeason). */
    async seasonRaw(query = ''): Promise<unknown> {
      return http.getJson(at('/web/api/season' + query), opts(30000));
    },
    async patterns(query = ''): Promise<Patterns> {
      return normalizePatterns(await http.getJson(at('/web/api/season' + query), opts(30000)));
    },
  };
}

/** "7–9 AM", "11 AM–1 PM": n hours from clock hour h (0-23), as the web app's plain.js hourSpan(h, n). */
export function spanHours(h: number, n = 2): string {
  const e = (((h + n) % 24) + 24) % 24;
  const ap = (x: number) => (x < 12 ? 'AM' : 'PM');
  const c = (x: number) => x % 12 || 12;
  return ap(h) === ap(e) && n < 12 ? `${c(h)}–${c(e)} ${ap(e)}` : `${c(h)} ${ap(h)}–${c(e)} ${ap(e)}`;
}
