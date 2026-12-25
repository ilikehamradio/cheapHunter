/**
 * "Wrong animal?": the owner fixes what a Season log card, a photo or a recent visit shows, on their own CheapHunter
 * Forecast server (POST /api/v1/corrections). The server counts it at once (the season log, visits, the calendar
 * and the forecast follow) and learns from it: photos that look the same get checked again there, in the
 * background. Undo puts back what it replaced. Admin key only: the server refuses share keys (403), and the app
 * never offers it to them. Nothing is kept on the phone, and nothing goes anywhere but the owner's own server.
 *
 * Servers older than this feature answer 404 on the choices: the action is then hidden behind a note that the server
 * needs an update (choicesOrOld).
 */
import { adminRequest, forecastServer, type ServerPairing } from './forecastServer';
import { deleteJson, getJson, HttpError, postJson } from './platform/http';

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

export async function undoFix(id: number): Promise<Correction> {
  const r = await adminRequest(`/corrections/${encodeURIComponent(id)}`);
  return normalizeCorrection(await deleteJson(r.url, { headers: r.headers, timeoutMs: TIMEOUT }));
}

/** For tests: forget the cached picker. */
export const _forgetChoices = () => {
  cached = null;
};
