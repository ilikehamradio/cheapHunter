/**
 * What the server is doing right now ("Is it working?"), from GET /api/v1/status `activity` (progress.py on the
 * server): one plain sentence, the running jobs with their bars, and the counts. The same words as the older pages'
 * status block. Junk-safe: a missing or wrong field leaves its part out.
 */
import { postJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 300) : '');
const n = (v: unknown) => Math.floor(num(v) ?? 0).toLocaleString('en-US');

/** A rough length of time: "under a minute", "12 min", "2 h 10 min", "3 days 4 h". */
export function dur(s: number): string {
  if (s < 60) return 'under a minute';
  const m = Math.ceil(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  if (h < 48) return `${h} h${r ? ` ${r} min` : ''}`;
  return `${Math.floor(h / 24)} days${h % 24 ? ` ${h % 24} h` : ''}`;
}
const left = (s: unknown) => (num(s) === null ? '' : num(s)! < 60 ? 'under a minute left' : `about ${dur(num(s)!)} left`);
const inTime = (s: unknown) => (num(s) === null ? '' : num(s)! < 60 ? 'in under a minute' : `in ${dur(num(s)!)}`);
const ago = (s: unknown) => (num(s) === null ? '' : num(s)! < 60 ? 'just now' : `${dur(num(s)!)} ago`);

/** The routes that stop a job, as the server names them; a job naming anything else gets no Cancel. Contract-tested there. */
export const JOB_ROUTES = ['POST /web/api/admin/photos/check/cancel', 'POST /web/api/thumbs/warmup/cancel'] as const;
const canCancel = (route: string) => JOB_ROUTES.some((r) => r === `POST /${route}`);
export type Job = { key: string; label: string; value: string; sub: string; percent: number | null; cancel: string };
export type Activity = { line: string; busy: boolean; problem: boolean; models: boolean; jobs: Job[] };

export function normalizeActivity(raw: unknown): Activity | null {
  const a = obj(raw);
  const phase = text(a.phase);
  if (!phase) return null;
  const waiting = obj(a.counts).waiting;
  const next = inTime(a.next_check_in_s);
  let line: string;
  switch (phase) {
    case 'paused': line = `Paused: ${text(a.paused_reason) || 'reading photos is paused.'}`; break;
    case 'copying': line = 'Copying photos.'; break;
    case 'waiting_models': line = `${n(waiting)} photos wait until the animal models are downloaded. Nothing is lost.`; break;
    case 'spotting': line = 'Checking photos for animals.'; break;
    case 'starting': line = `${n(waiting)} photos waiting: checking them for animals starts in a moment.`; break;
    case 'looking': line = 'Looking for new photos.'; break;
    case 'error': line = `Couldn’t check for new photos. It tries again ${next || 'soon'}.`; break;
    default: line = ago(a.last_check_ago_s) ? `Up to date: checked ${ago(a.last_check_ago_s)}${next ? `, next check ${next}` : ''}.` : 'Up to date. The first check for photos hasn’t finished yet.';
  }
  const jobs = (Array.isArray(a.jobs) ? a.jobs : []).map(obj).filter((j) => text(j.label)).slice(0, 12).map((j, i): Job => {
    const total = num(j.total), done = num(j.done) ?? 0, p = num(j.percent);
    return {
      key: `${text(j.kind)}-${i}`,
      label: text(j.label),
      value: total === null ? '' : `${n(Math.min(done, total))} of ${n(total)}`,
      sub: [text(j.note), left(j.eta_seconds)].filter(Boolean).join(' · '),
      percent: total === null || p === null ? null : Math.min(100, p),
      cancel: canCancel(text(j.cancel)) ? text(j.cancel) : '',
    };
  });
  return { line, busy: jobs.length > 0 || ['copying', 'spotting', 'starting', 'looking'].includes(phase), problem: phase === 'error' || phase === 'paused', models: phase === 'waiting_models', jobs };
}

export const cancelJob = (base: string, route: string) => postJson(`${base.replace(/\/+$/, '')}/${route}`, {}, { headers: authHeaders(COOKIE_SESSION) });
