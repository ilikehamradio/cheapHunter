/**
 * "Checking photos again": the forecast server's background re-check of the photos its animal model was unsure
 * about (GET /api/v1/recheck), shown on the Server screen with Pause and Resume, the "now using BioCLIP 2" notice and
 * an Undo of the last check. It runs on the owner's own server, behind new photos; nothing is kept on the phone and
 * nothing goes anywhere but that server. Admin key only: the server refuses share keys (403), and the app never asks
 * with one. Servers older than this feature answer 404: then nothing is shown.
 *
 * The threshold ("photos under 60% sure") is a server setting: Server settings → Models (its own web page).
 */
import { adminRequest, forecastServer } from './forecastServer';
import { getJson, HttpError, postJson } from './platform/http';

const TIMEOUT = 15000;

export type RecheckJob = {
  job: string;
  /** The model changed: every unsure photo is read again with it (not only re-sorted). */
  embed: boolean;
  done: number;
  total: number;
  photosTotal: number;
  changed: number;
  paused: boolean;
  minutesLeft: number | null;
};

export type RecheckRun = { job: string; boxes: number; photos: number; undone: boolean };

export type RecheckState = {
  job: RecheckJob | null;
  /** The model just changed (until the owner closes the note): its name and the one before. */
  notice: { name: string; fromName: string | null } | null;
  /** The threshold, 0.3 to 1 (photos under it are checked). */
  below: number;
  model: string | null;
  /** The latest check that changed labels, if it can still be undone. */
  lastRun: RecheckRun | null;
};

const int = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0);
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 80;
const JOB = /^recheck:\d{1,24}$/;

export function normalizeRecheck(raw: any): RecheckState {
  const j = raw?.job;
  const job: RecheckJob | null =
    j && typeof j === 'object' && JOB.test(String(j.job))
      ? {
          job: j.job,
          embed: !!j.embed,
          done: Math.min(int(j.done), int(j.total)),
          total: int(j.total),
          photosTotal: int(j.photos_total),
          changed: int(j.changed),
          paused: j.paused === true,
          minutesLeft: Number.isInteger(j.minutes_left) && j.minutes_left >= 0 ? j.minutes_left : null,
        }
      : null;
  const n = raw?.notice;
  const notice = n && str(n.name) ? { name: n.name, fromName: str(n.from_name) ? n.from_name : null } : null;
  const below = typeof raw?.below === 'number' && raw.below >= 0.3 && raw.below <= 1 ? raw.below : 0.6;
  const runs = Array.isArray(raw?.runs) ? raw.runs : [];
  const r = runs.find((x: any) => x && JOB.test(String(x.job)));
  const lastRun = r && !r.undone && int(r.boxes) > 0 ? { job: r.job, boxes: int(r.boxes), photos: int(r.photos), undone: false } : null;
  return { job, notice, below, model: str(raw?.model?.name) ? raw.model.name : null, lastRun };
}

const plural = (n: number, one: string, many: string) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** The progress line: "Checking photos again: 40% (2,000 of 5,000)". */
export function recheckLine(j: RecheckJob): string {
  const pct = j.total ? Math.floor((100 * j.done) / j.total) : 0;
  return `${j.paused ? 'Paused' : 'Checking photos again'}: ${pct}% (${j.done.toLocaleString()} of ${plural(j.total, 'animal', 'animals')}${j.photosTotal ? ` in ${plural(j.photosTotal, 'photo', 'photos')}` : ''})`;
}

/** Under it: the time left, how many changed so far, and that new photos go first. */
export function recheckSub(j: RecheckJob): string {
  const parts: string[] = [];
  if (j.paused) parts.push('Resume to carry on where it stopped');
  else if (j.minutesLeft !== null) parts.push(j.minutesLeft < 1 ? 'Almost done' : `About ${j.minutesLeft < 60 ? `${j.minutesLeft} min` : `${Math.round(j.minutesLeft / 6) / 10} h`} left`);
  if (j.changed) parts.push(`${plural(j.changed, 'label', 'labels')} changed so far`);
  parts.push('New photos come first');
  return parts.join(' · ');
}

export function runLine(r: RecheckRun): string {
  return `The last check changed ${plural(r.photos, 'photo', 'photos')} (${plural(r.boxes, 'animal', 'animals')})`;
}

/** The state, or null (no admin key, the server is older, or it can't be reached). */
export async function getRecheck(): Promise<RecheckState | null> {
  if (forecastServer.pairing?.role !== 'admin') return null;
  try {
    const r = await adminRequest('/recheck');
    return normalizeRecheck(await getJson(r.url, { headers: r.headers, timeoutMs: TIMEOUT }));
  } catch (e) {
    if (e instanceof HttpError && (e.status === 404 || e.status === 405)) return null;
    throw e;
  }
}

async function post(path: string, body: unknown = {}): Promise<RecheckState> {
  const r = await adminRequest(path);
  return normalizeRecheck(await postJson(r.url, body, { headers: r.headers, timeoutMs: TIMEOUT }));
}

export const pauseRecheck = (on: boolean) => post(on ? '/recheck/pause' : '/recheck/resume');
export const dismissRecheckNotice = () => post('/recheck/notice/dismiss');
/** Put back what a check changed. The owner's own fixes stay. */
export async function undoRecheck(job: string): Promise<{ photos: number; state: RecheckState }> {
  if (!JOB.test(job)) throw new Error('Not a check.');
  const r = await adminRequest('/recheck/undo');
  const raw = await postJson(r.url, { job }, { headers: r.headers, timeoutMs: 60000 });
  return { photos: int(raw?.photos), state: normalizeRecheck(raw) };
}
