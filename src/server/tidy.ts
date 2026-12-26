/**
 * Loose photos at the top of a place (and its dated and memory-card folders) aren't a camera. The server offers to
 * move them into a folder, as a camera the owner picks: only after an explicit yes and the write warning, one photo
 * at a time (copied, checked, then the original deleted). Everything the server sends is cleaned here first.
 */
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';
import { HttpError, getJson, postJson } from '../lib/platform/http';
import { normalizeWarning, plural, type Warning } from './camtools';

/** The server routes this part calls; the server's tests check each one is there and owner-only. */
export const TIDY_ROUTES = [
  'GET /web/api/admin/storages/{sid}/tidy',
  'POST /web/api/admin/storages/{sid}/tidy/scan',
  'POST /web/api/admin/storages/{sid}/tidy/start',
  'POST /web/api/admin/storages/{sid}/tidy/stop',
  'POST /web/api/admin/storages/{sid}/tidy/resume',
  'POST /web/api/admin/storages/{sid}/tidy/dismiss',
] as const;

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);

export type TidyState = 'running' | 'stopped' | 'failed' | 'done';
export type TidyJob = { id: number; state: TidyState; folder: string; camera: string; total: number; done: number; skipped: number; failed: number; left: number; videos: number; videosDone: number; error: string; failures: { path: string; error: string }[] };
export type TidyScan = { photos: number; videos: number; loose: number; dated: string[]; card: string[]; first: string; last: string; cut: boolean; error: string };
export type Tidy = { scan: TidyScan | null; scanning: boolean; dismissed: boolean; writable: boolean; problem: string; warning: Warning | null; defaultFolder: string; job: TidyJob | null };

const STATES: TidyState[] = ['running', 'stopped', 'failed', 'done'];
export function normalizeJob(raw: unknown): TidyJob | null {
  const j = obj(raw);
  if (!count(j.id) || !STATES.includes(j.state) || !text(j.folder, 255)) return null;
  return {
    id: j.id,
    state: j.state,
    folder: text(j.folder, 255),
    camera: text(j.camera, 64),
    total: count(j.total),
    done: count(j.done),
    skipped: count(j.skipped),
    failed: count(j.failed),
    left: count(j.left),
    videos: count(j.videos),
    videosDone: count(j.videos_done),
    error: text(j.error, 500),
    failures: arr(j.failures).map(obj).map((x) => ({ path: text(x.path, 500), error: text(x.error, 300) })).filter((x) => x.path).slice(0, 50),
  };
}
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function normalizeTidy(raw: unknown): Tidy | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const t = obj(raw), s = t.scan && typeof t.scan === 'object' ? obj(t.scan) : null;
  const names = (v: unknown) => arr(v).map((x) => text(x, 255)).filter(Boolean).slice(0, 200);
  const day = (v: unknown) => (DAY.test(text(v, 10)) ? text(v, 10) : '');
  return {
    scan: s && { photos: count(s.photos), videos: count(s.videos), loose: count(s.loose), dated: names(s.dated), card: names(s.card), first: day(s.first), last: day(s.last) || day(s.first), cut: s.cut === true, error: text(s.error, 500) },
    scanning: t.scanning === true,
    dismissed: t.dismissed === true,
    writable: t.writable === true,
    problem: text(t.problem, 500),
    warning: normalizeWarning(t.warning),
    defaultFolder: text(t.default_folder, 100),
    job: normalizeJob(t.job),
  };
}

/** "214 photos and 12 videos" */
export const itemsWords = (photos: number, videos: number): string => (videos ? (photos ? `${plural(photos, 'photo')} and ` : '') + plural(videos, 'video') : plural(photos, 'photo'));
const fmtDay = (d: string): string => {
  const x = new Date(`${d}T12:00:00Z`);
  return Number.isNaN(+x) ? '' : x.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};
/** What was found, in plain words: "12 loose photos, 2 dated folders (2026-11-03, 2026-11-04) and a memory card’s DCIM folder · file dates Nov 3, 2026 – Nov 12, 2026". */
export function foundWords(sc: TidyScan): string {
  const bits: string[] = [];
  if (sc.loose) bits.push(plural(sc.loose, 'loose photo'));
  if (sc.dated.length) bits.push(`${plural(sc.dated.length, 'dated folder')} (${sc.dated.slice(0, 3).join(', ')}${sc.dated.length > 3 ? '…' : ''})`);
  if (sc.card.length) bits.push(sc.card.length === 1 ? `a memory card’s ${sc.card[0]} folder` : plural(sc.card.length, 'memory-card folder'));
  const a = fmtDay(sc.first), b = fmtDay(sc.last);
  const when = a ? (a === b || !b ? a : `${a} – ${b}`) : '';
  return (bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}` : bits.join('')) + (when ? `${bits.length ? ' · ' : ''}file dates ${when}` : '') + (sc.cut ? ' · there may be more' : '');
}
/** How far a move is, 0 to 100. */
export const jobPercent = (j: TidyJob): number => (j.total ? Math.min(100, Math.round((100 * (j.done + j.skipped + j.failed)) / j.total)) : 0);

/** What the box shows for one place. */
export type TidyView = 'none' | 'running' | 'stopped' | 'done' | 'looking' | 'problem' | 'empty' | 'locked' | 'offer' | 'later';
export function tidyView(t: Tidy | null, o: { opened: boolean; seen: boolean }): TidyView {
  if (!t) return 'none';
  const j = t.job;
  if (j?.state === 'running') return 'running';
  if (j && (j.state === 'stopped' || j.state === 'failed')) return 'stopped';
  if (j?.state === 'done' && !o.seen) return 'done';
  const total = t.scan ? t.scan.photos + t.scan.videos : 0;
  if (t.scanning && !t.scan) return t.dismissed && !o.opened ? 'none' : 'looking';
  if (!o.opened && (t.dismissed || !total)) return total ? 'later' : 'none';
  if (t.scan?.error) return 'problem';
  if (!total) return 'empty';
  return t.writable ? 'offer' : 'locked';
}

export const NEW_FOLDER = '+newfolder';
export const NAMED = '+new';
export type TidyForm = { dest: string; folder: string; camera: string; name: string };
/** The body of the move, or what's missing in plain words. `camera` is '' for a new camera named like the folder. */
export function tidyBody(f: TidyForm, warning: Warning | null): { body: Record<string, unknown> } | { missing: string } {
  const w = warning ? { accept: true, version: warning.version } : null;
  if (f.dest !== NEW_FOLDER) return f.dest.trim() ? { body: { folder: f.dest, existing: true, warning: w } } : { missing: 'Pick a folder first.' };
  const folder = f.folder.trim(), name = f.name.trim();
  if (!folder) return { missing: 'Give the new folder a name first.' };
  if (f.camera === NAMED && !name) return { missing: 'Type the new camera’s name first.' };
  return { body: { folder, camera: f.camera && f.camera !== NAMED ? f.camera : null, new_name: f.camera === NAMED ? name : null, warning: w } };
}
/** A refusal that only asks for the write warning to be read: the warning it sent, else null. */
export const askedWarning = (e: unknown): Warning | null => (e instanceof HttpError && e.body?.needs_ack ? normalizeWarning(e.body.warning) : null);

export function createTidyClient(base: string) {
  const at = (sid: number, path = '') => `${base.replace(/\/+$/, '')}/web/api/admin/storages/${encodeURIComponent(sid)}/tidy${path}`;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  const SLOW = 300000;
  return {
    offer: async (sid: number) => normalizeTidy(await getJson(at(sid), opts())),
    scan: async (sid: number) => normalizeTidy(await postJson(at(sid, '/scan'), {}, opts(SLOW))),
    /** Answers the server's new folders overview, raw: the Folders screen cleans it. */
    start: async (sid: number, body: Record<string, unknown>) => obj(await postJson(at(sid, '/start'), body, opts(SLOW))).overview as unknown,
    stop: async (sid: number) => obj(await postJson(at(sid, '/stop'), {}, opts(180000))).overview as unknown,
    resume: async (sid: number, warning: Warning | null) => normalizeJob(obj(await postJson(at(sid, '/resume'), { warning: warning ? { accept: true, version: warning.version } : null }, opts(SLOW))).job),
    dismiss: async (sid: number) => obj(await postJson(at(sid, '/dismiss'), {}, opts())).overview as unknown,
  };
}
