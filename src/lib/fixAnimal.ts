/**
 * "Wrong animal?": the owner fixes what a Season log card, a photo or a recent visit shows, on their own CheapHunter
 * Forecast server (POST /api/v1/corrections). The server counts it at once (the season log, visits, the calendar
 * and the forecast follow) and learns from it for the photos that come in later; the stored photos
 * beside it keep theirs. Admin key only: the server refuses share keys (403), and the app never offers it to them. Nothing is
 * kept on the phone, and nothing goes anywhere but the owner's own server.
 *
 * Picking is the whole task: no Undo step (pick again to change it, as often as you like). Servers older than this
 * feature answer 404 on the choices: the action is then hidden behind a note that the server needs an update.
 */
import { adminRequest, explainError, forecastServer, isConnectionFailure, isSetupRequired, type ServerPairing } from './forecastServer';
import { normalizeSame, type SameOffer } from './sameThing';
import { getJson, HttpError, postJson } from './platform/http';
import { DEER_KINDS, fmtClock, nounOf, nouns, type Season, type SeasonVisit } from './serverPhotos';

const TIMEOUT = 20000;
/** A slow answer to "what would this change?" doesn't hold up the picker (as on the server's web page). */
const LOOK_WAIT = 2500;
const MAX_COUNT = 50;

/** Only the admin may correct (the server enforces it too). */
export const canFixAnimals = (p: ServerPairing | null | undefined = forecastServer.pairing) => !!p && p.role === 'admin';

export type FixChoice = { label: string; name: string; group: 'deer' | 'animal' | 'none' | 'people'; /** "stump, salt block, branch" */ hint?: string; /** A less usual one, behind "More animals". */ more?: true };

/**
 * What a correction is made on: a photo (from: the Season log group it showed), a visit, a day card, or exactly what an
 * earlier fix changed (only on a server that answers `look`).
 */
export type FixTarget =
  | { photo_id: number; from?: string }
  | { visit_id: number; from?: string }
  | { correction_id: number }
  | { card: { group: string; start: string; end?: string; cameras: string[] } };

export type Correction = {
  correction_id: number;
  label: string;
  name: string;
  photos: number;
  boxes: number;
  undone: boolean;
  message: string;
  /** After "Not an animal": older photos that may show the same thing (only when the server knew them at once). */
  same?: SameOffer;
  /** Or what to ask for them with, while the server looks for them (lib/sameThing.ts waitForSame). */
  sameId?: number;
};

/** The server is older than "Wrong animal?" (it answered 404 on the choices). */
export class FixNeedsUpdate extends Error {
  constructor() {
    super('Fixing a wrong animal needs a newer CheapHunter Forecast server. Update the server, then try again.');
  }
}

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Only the fields named here are kept from the server's picker; each animal once. */
export function normalizeChoices(raw: any): FixChoice[] {
  const list = raw && Array.isArray(raw.choices) ? raw.choices : [];
  const groups = ['deer', 'animal', 'none', 'people'];
  const seen = new Set<string>();
  return list
    .filter((c: any) => c && str(c.label) && str(c.name) && !seen.has(c.label) && seen.add(c.label))
    .map((c: any) => ({
      label: c.label,
      name: c.name,
      group: groups.includes(c.group) ? c.group : 'animal',
      ...(str(c.hint) ? { hint: c.hint } : {}),
      ...(c.more === true ? { more: true as const } : {}),
    }));
}

export function normalizeCorrection(raw: any): Correction {
  if (!raw || !Number.isInteger(raw.correction_id)) throw new Error("The server sent something that isn't a correction.");
  const n = (v: unknown) => (Number.isInteger(v) ? (v as number) : 0);
  const same = normalizeSame(raw.same);
  return {
    correction_id: raw.correction_id,
    label: String(raw.label ?? ''),
    name: str(raw.name) ? raw.name : String(raw.label ?? ''),
    photos: n(raw.photos),
    boxes: n(raw.boxes),
    undone: !!raw.undone,
    message: str(raw.message) ? raw.message : raw.undone ? 'Back to the computer’s guess.' : 'Saved.',
    ...(same ? { same } : {}),
    ...(Number.isInteger(raw.same_id) && raw.same_id > 0 ? { sameId: raw.same_id } : {}),
  };
}

let cached: { url: string; choices: FixChoice[] } | null = null;

/** The picker, fetched once per server. FixNeedsUpdate on a server without the feature. */
export async function getFixChoices(): Promise<FixChoice[]> {
  const r = await adminRequest('/corrections/choices');
  if (cached && cached.url === r.url) return cached.choices;
  try {
    const choices = normalizeChoices(await getJson(r.url, { headers: r.headers, timeoutMs: TIMEOUT }));
    cached = { url: r.url, choices };
    return choices;
  } catch (e) {
    if (e instanceof HttpError && (e.status === 404 || e.status === 405)) throw new FixNeedsUpdate();
    throw e;
  }
}

/** What a fix would change, before it's made (POST /corrections/look): nothing is changed by asking. */
export type FixLook = {
  photos: number;
  start: string | null;
  end: string | null;
  /** How many at once in one photo. */
  most: number;
  /** What it counts as now; label null: not known. */
  labels: { label: string | null; name: string }[];
  /** The one label all of it has now (picking it would change nothing); null when they differ or it isn't known. */
  now: string | null;
  /** Other animals in the same photos, which the fix leaves alone. */
  others: { name: string; most: number }[];
};

/** There's nothing to fix there any more; the message is the server's own. */
export class FixGone extends Error {}

const sentence = (s: string) => {
  const t = s.trim().replace(/^./, (c) => c.toUpperCase());
  return /[.!?]$/.test(t) ? t : `${t}.`;
};

/** Null for anything that isn't a usable answer: the picker then does without. */
export function normalizeLook(raw: any): FixLook | null {
  const whole = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;
  if (!raw || !whole(raw.photos)) return null;
  const rows = (v: unknown): any[] => (Array.isArray(v) ? v.filter((x) => x && str(x.name)) : []);
  const time = (v: unknown) => (str(v) && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) ? v : null);
  return {
    photos: raw.photos,
    start: time(raw.start),
    end: time(raw.end),
    most: whole(raw.most) ? Math.min(raw.most, MAX_COUNT) : 1,
    labels: rows(raw.labels).map((x) => ({ label: str(x.label) ? x.label : null, name: x.name })),
    now: str(raw.now) ? raw.now : null,
    others: rows(raw.others).map((x) => ({ name: x.name, most: whole(x.most) ? x.most : 1 })),
  };
}

/** What a fix of target would change; null when the server can't say (older, slow, or an odd answer). FixGone: nothing there. */
export async function lookFix(target: FixTarget): Promise<FixLook | null> {
  const ask = (async () => {
    const r = await adminRequest('/corrections/look');
    return normalizeLook(await postJson(r.url, { target }, { headers: r.headers, timeoutMs: TIMEOUT }));
  })().catch((e) => {
    if (e instanceof HttpError && e.status === 404 && e.detail && e.detail !== 'Not Found') throw new FixGone(sentence(e.detail));
    return null;
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => (timer = setTimeout(() => done(null), LOOK_WAIT)));
  try {
    return await Promise.race([ask, late]);
  } finally {
    clearTimeout(timer);
    ask.catch(() => {});
  }
}

const list = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** "This changes the doe in the whole visit: 3 photos, 8:00 AM to 8:12 AM." (the web page's words, fixanimal.js). */
export function scopeText(l: FixLook): string {
  const named = l.labels.filter((x) => x.label && x.label !== 'none');
  const what = named.length ? `the ${list(named.map((x) => nounOf(x.name)))} in ` : '';
  if (l.photos === 1) return `This changes ${what}this photo only.`;
  const [a, b] = l.start && l.end && l.start.slice(0, 10) === l.end.slice(0, 10) ? [fmtClock(l.start), fmtClock(l.end)] : ['', ''];
  return `This changes ${what}the whole visit: ${l.photos} photos${a !== b ? `, ${a} to ${b}` : ''}.`;
}
/** "Also in this photo, not changed: 7 turkeys."; empty when there's nothing else. */
export function othersText(l: FixLook): string {
  if (!l.others.length) return '';
  const each = l.others.map((x) => `${x.most} ${x.most === 1 ? nounOf(x.name) : nouns(nounOf(x.name))}`);
  return `Also in ${l.photos === 1 ? 'this photo' : 'these photos'}, not changed: ${list(each)}.`;
}

/** Why a fix wasn't saved, in plain words: a busy server's own sentence, never "HTTP 503". */
export function whyNotSaved(e: unknown): string {
  if (e instanceof FixNeedsUpdate) return e.message;
  if (e instanceof HttpError && e.status === 503 && !isSetupRequired(e)) {
    const said = (e.detail ?? '').replace(/^Not saved(, and nothing was changed)?: /, '');
    return /[\p{L}\p{N}]/u.test(said) ? sentence(said) : 'The server is busy right now. Try again in a moment.';
  }
  return explainError(e);
}
/** Trying again can help: no connection, or the server had a problem of its own (not a photo that's gone). */
export const canRetryFix = (e: unknown) => (e instanceof HttpError ? e.status >= 500 : !(e instanceof FixNeedsUpdate) && isConnectionFailure(e));

export async function saveFix(target: FixTarget, label: string, count?: number): Promise<Correction> {
  const r = await adminRequest('/corrections');
  const body: Record<string, unknown> = { target, label };
  if (count !== undefined) body.count = count;
  try {
    return normalizeCorrection(await postJson(r.url, body, { headers: r.headers, timeoutMs: TIMEOUT }));
  } catch (e) {
    if (e instanceof HttpError && e.status === 405) throw new FixNeedsUpdate();
    throw e;
  }
}

/** For tests: forget the cached picker. */
export const _forgetChoices = () => {
  cached = null;
};

/** What was picked in the picker (FixAnimalSheet): the screen shows it at once and queueFix saves it. */
export type FixPick = {
  target: FixTarget;
  label: string;
  /** The picked choice's group: "none" and "people" take the visit off the animals. */
  group: FixChoice['group'];
  name: string;
  /** "How many at once?", when changed. */
  count?: number;
  /** The server said what it would change, so it can also fix exactly this fix again (correction_id). */
  looked?: true;
};
/** The visit a fix is on, as the Season log has it (its animal, start and cameras). */
export type FixPlace = { group: string; start: string; cameras: string[] };
/** The group a pick changes, on a card of `group`: one kind of a "Buck + Doe" card, or the card's own. */
export const pickedGroup = (p: FixPick, group: string) => ('card' in p.target ? p.target.card.group : 'from' in p.target ? p.target.from : undefined) ?? group;

let line: Promise<unknown> = Promise.resolve();
/**
 * Save a fix in the background, after the ones picked before it (a fix right after a fix goes on top of it, as on the
 * server). The screen has already shown it; it goes back if this fails.
 */
export function queueFix(p: FixPick): Promise<Correction> {
  const next = line.then(() => saveFix(p.target, p.label, p.count));
  line = next.catch(() => {});
  return next;
}

const byStart = (a: SeasonVisit, b: SeasonVisit) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0);
const sameCams = (a: string[], b: string[]) => a.length === b.length && a.every((c) => b.includes(c));
/** A kind's visit that starts inside an "All deer" visit, at one of its cameras (as dayUnits pairs them). */
const inside = (outer: SeasonVisit, v: SeasonVisit) => v.start >= outer.start && v.start <= outer.end && v.cameras.some((c) => outer.cameras.includes(c));

/**
 * The season log as it will be once the server has the fix: only the one visit changes (moved to the picked animal,
 * checked by you, with the new count; gone from the animals for "Not an animal" and people). A new object: the old one
 * is kept to go back to. A visit that isn't there (already changed) leaves the log as it was. key: its card's key, which
 * the fixed visit keeps (another animal in the same photo has a card of its own at the same minute).
 */
export function applyFixLocally(s: Season, at: FixPlace, f: FixPick, key?: string): Season {
  // keyed by label, which can be any text: nothing inherited, so "constructor" is a label like any other
  const log: Record<string, SeasonVisit[]> = Object.create(null);
  for (const [g, vs] of Object.entries(s.log)) log[g] = vs.slice();
  const from = log[at.group];
  const i = from ? from.findIndex((v) => v.start === at.start && sameCams(v.cameras, at.cameras)) : -1;
  if (i < 0) return s;
  const [base] = from.splice(i, 1);
  const kind = (g: string) => DEER_KINDS.includes(g);
  const animal = f.group !== 'none' && f.group !== 'people';
  const groups = s.groups.slice();
  const names: Record<string, string> = Object.assign(Object.create(null), s.names);
  const add = (g: string, v: SeasonVisit) => {
    if (!log[g]) {
      log[g] = [];
      if (!groups.includes(g)) groups.push(g);
      names[g] ??= f.name;
    }
    log[g].push(v);
    log[g].sort(byStart);
  };
  const fixedVisit: SeasonVisit = { ...base, most: f.count ?? base.most, checked: true, confidence: 1, ...(key ? { cardKey: key } : {}) };
  if (at.group === 'deer_all') {
    // the whole visit: every kind of deer in it goes
    for (const k of DEER_KINDS) if (log[k]) log[k] = log[k].filter((v) => !inside(base, v));
    if (animal && kind(f.label)) add('deer_all', { ...fixedVisit });
  } else if (kind(at.group) && log.deer_all && !(animal && kind(f.label))) {
    // a deer that wasn't one: its "All deer" visit goes too, unless another kind is still in it
    const j = log.deer_all.findIndex((d) => inside(d, base));
    if (j >= 0 && !DEER_KINDS.some((k) => log[k]?.some((v) => inside(log.deer_all[j], v)))) log.deer_all.splice(j, 1);
  } else if (!kind(at.group) && animal && kind(f.label) && log.deer_all) {
    add('deer_all', { ...fixedVisit });
  }
  if (animal) add(f.label, fixedVisit);
  return { ...s, groups, names, log };
}
