/**
 * "Wrong animal?": the owner fixes what a Season log card, a photo or a recent visit shows, on their own CheapHunter
 * Forecast server (POST /api/v1/corrections). The server counts it at once (the season log, visits, the calendar
 * and the forecast follow) and learns from it: photos that look the same get checked again there, in the
 * background. Admin key only: the server refuses share keys (403), and the app never offers it to them. Nothing is
 * kept on the phone, and nothing goes anywhere but the owner's own server.
 *
 * Picking is the whole task: no Undo step (pick again to change it, as often as you like). Servers older than this
 * feature answer 404 on the choices: the action is then hidden behind a note that the server needs an update.
 */
import { adminRequest, forecastServer, type ServerPairing } from './forecastServer';
import { getJson, HttpError, postJson } from './platform/http';
import { DEER_KINDS, type Season, type SeasonVisit } from './serverPhotos';

const TIMEOUT = 20000;

/** Only the admin may correct (the server enforces it too). */
export const canFixAnimals = (p: ServerPairing | null | undefined = forecastServer.pairing) => !!p && p.role === 'admin';

export type FixChoice = { label: string; name: string; group: 'deer' | 'animal' | 'none' | 'people' };

/** What a correction is made on: a photo (from: the Season log group it showed), a visit, or a day card. */
export type FixTarget =
  | { photo_id: number; from?: string }
  | { visit_id: number; from?: string }
  | { card: { group: string; start: string; end?: string; cameras: string[] } };

export type Correction = {
  correction_id: number;
  label: string;
  name: string;
  photos: number;
  boxes: number;
  undone: boolean;
  message: string;
};

/** The server is older than "Wrong animal?" (it answered 404 on the choices). */
export class FixNeedsUpdate extends Error {
  constructor() {
    super('Fixing a wrong animal needs a newer CheapHunter Forecast server. Update the server, then try again.');
  }
}

const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0;

/** Only label, name and group are kept from the server's picker. */
export function normalizeChoices(raw: any): FixChoice[] {
  const list = raw && Array.isArray(raw.choices) ? raw.choices : [];
  const groups = ['deer', 'animal', 'none', 'people'];
  return list
    .filter((c: any) => c && str(c.label) && str(c.name))
    .map((c: any) => ({ label: c.label, name: c.name, group: groups.includes(c.group) ? c.group : 'animal' }));
}

export function normalizeCorrection(raw: any): Correction {
  if (!raw || !Number.isInteger(raw.correction_id)) throw new Error("The server sent something that isn't a correction.");
  const n = (v: unknown) => (Number.isInteger(v) ? (v as number) : 0);
  return {
    correction_id: raw.correction_id,
    label: String(raw.label ?? ''),
    name: str(raw.name) ? raw.name : String(raw.label ?? ''),
    photos: n(raw.photos),
    boxes: n(raw.boxes),
    undone: !!raw.undone,
    message: str(raw.message) ? raw.message : raw.undone ? 'Back to the computer’s guess.' : 'Saved.',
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
};
/** The visit a fix is on, as the Season log has it (its animal, start and cameras). */
export type FixPlace = { group: string; start: string; cameras: string[] };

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
 * is kept to go back to. A visit that isn't there (already changed) leaves the log as it was.
 */
export function applyFixLocally(s: Season, at: FixPlace, f: FixPick): Season {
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
  const fixedVisit: SeasonVisit = { ...base, most: f.count ?? base.most, checked: true, confidence: 1 };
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
