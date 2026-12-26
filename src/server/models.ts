/**
 * Settings › Detection models in the server shell: whether the server has its animal-spotting models, one button to
 * download them (the server downloads and checks every file itself; this page only starts it and shows how far it
 * is), Stop, and what the files are. Your own species model and the re-check stay on the server's usual page.
 * Everything the server sends is treated as untrusted: wrong types and junk become safe defaults.
 */
import { getJson, postJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION } from '../lib/chf/transport';

export const MODELS_ROUTES = ['GET /web/api/admin/models', 'POST /web/api/admin/models/download', 'POST /web/api/admin/models/cancel', 'POST /web/api/admin/models/check'] as const;

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const size = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);

export type FileState = 'ok' | 'unchecked' | 'other' | 'missing';
export type ModelFile = { name: string; what: string; size: number; state: FileState };
export type JobState = 'idle' | 'running' | 'done' | 'error' | 'cancelled';
export type Models = {
  files: ModelFile[];
  /** Bytes still to download. */
  need: number;
  /** The server can spot animals, and tell species apart. */
  spots: boolean;
  species: boolean;
  /** Every file is there but the server hasn't loaded them yet. */
  loading: boolean;
  /** Only the older species model is in use and the better one can be downloaded. */
  better: boolean;
  embedder: string;
  job: { state: JobState; done: number; total: number; checking: boolean; error: string };
};

const FILE_STATES: readonly string[] = ['ok', 'unchecked', 'other', 'missing'];
const JOB_STATES: readonly string[] = ['running', 'done', 'error', 'cancelled'];

/** Null when it isn't an answer at all (the screen then says it couldn't read the server). */
export function normalizeModels(raw: unknown): Models | null {
  const r = obj(raw);
  if (!Array.isArray(r.files)) return null;
  const files: ModelFile[] = r.files
    .map(obj)
    .filter((f: Record<string, any>) => text(f.name))
    .slice(0, 20)
    .map((f: Record<string, any>) => ({ name: text(f.name, 80), what: text(f.what), size: size(f.size), state: (FILE_STATES.includes(f.state) ? f.state : 'missing') as FileState }));
  const j = obj(r.job);
  let done = 0, total = 0, checking = false;
  for (const f of Object.values(obj(j.files)).map(obj)) {
    if (f.state === 'checking') checking = true;
    if (f.state === 'kept') continue;
    total += size(f.total);
    done += size(f.done);
  }
  const need = files.filter((f) => f.state === 'missing').reduce((a, f) => a + f.size, 0) || (files.some((f) => f.state === 'missing') ? size(r.total_size) : 0);
  const spots = r.detector_installed === true;
  const species = spots && typeof r.classifier === 'string' && r.classifier !== 'Unclassified';
  const emb = obj(r.embedder);
  return {
    files,
    need,
    spots,
    species,
    loading: r.installed === true && !spots,
    better: species && need > 0 && emb.id === 'bioclip',
    embedder: text(emb.name, 60),
    job: { state: (JOB_STATES.includes(j.state) ? j.state : 'idle') as JobState, done: Math.min(done, total), total, checking, error: text(j.error, 300) },
  };
}

export const mb = (n: number): string => `${Math.round(n / 1e6).toLocaleString('en-US')} MB`;
export const percent = (m: Models): number => (m.job.total ? Math.min(100, Math.floor((m.job.done * 100) / m.job.total)) : 0);

/** The server's download error in plain words. */
export function friendly(e: string): string {
  if (/couldn.t write/i.test(e)) return 'The server can’t save files in its models folder. The setup guide’s step 3 says how to fix that.';
  if (/disk space/i.test(e)) return 'Your server doesn’t have enough free disk space for the models (about 500 MB). Free up some space, then try again.';
  if (/SHA-256|size|more data/i.test(e)) return 'The download got damaged on the way, so the server threw it away to keep you safe. Please try again.';
  if (/already running/i.test(e)) return 'A download is already running on this server. Give it a few minutes.';
  if (/cancelled/i.test(e)) return 'The download was stopped. Press Try again to carry on where it left off.';
  if (/40[34]|410|redirect|refus/i.test(e)) return 'The download isn’t available right now. Please try again later.';
  return 'The server couldn’t reach GitHub to download the models. Check that the server is connected to the internet, then try again. It carries on where it left off.';
}

/** Time left from the last half minute of progress samples ([seconds, bytes done]). */
export function timeLeft(samples: [number, number][], done: number, total: number): string {
  if (samples.length < 3) return 'working out the time left…';
  const [t0, d0] = samples[0], [t1] = samples[samples.length - 1];
  const rate = (done - d0) / (t1 - t0);
  if (!(rate > 0)) return 'waiting for the connection…';
  const s = (total - done) / rate;
  if (s < 60) return 'less than a minute left';
  const m = Math.round(s / 60);
  return s < 3600 ? `about ${m} minute${m === 1 ? '' : 's'} left` : `about ${(s / 3600).toFixed(1)} hours left`;
}

export const FILE_WORDS: Record<FileState, string> = { ok: 'Installed', unchecked: 'Installed', other: 'Your own copy', missing: 'Not installed' };

/** The headline and what the one button says ('' when there is nothing to download). */
export function summary(m: Models): { title: string; body: string; ok: boolean; button: string } {
  const again = m.job.state === 'error' || m.job.state === 'cancelled';
  const button = m.job.state === 'running' || !m.need ? '' : again ? 'Try again' : m.better ? 'Download the better model' : 'Download models';
  if (m.better) return { ok: true, title: 'Ready', body: `A better species model is ready to download (${mb(m.need)}, one time). It tells species apart better, most of all at night. Your own fixes are never changed.`, button };
  if (m.species) return { ok: true, title: 'Ready', body: 'Your server can spot animals and tell species apart.', button };
  if (m.loading) return { ok: true, title: 'Downloaded', body: 'The server is loading the models…', button: '' };
  if (m.spots) return { ok: true, title: 'Spots animals', body: `The species part isn’t installed, so animals are counted but not told apart.${m.need ? ` It’s a one-time download of about ${mb(m.need)}.` : ''}`, button };
  return { ok: false, title: 'Not installed', body: `Your server needs two free AI models that find animals in your photos and tell a deer from a raccoon. It’s a one-time download of about ${mb(m.need)}. Until then, your photos wait safely in line.`, button };
}

export type ModelsHttp = { getJson: typeof getJson; postJson: typeof postJson };

export function createModelsClient(base: string, http: ModelsHttp = { getJson, postJson }) {
  const at = (path: string) => base.replace(/\/+$/, '') + '/web/api/admin/models' + path;
  const opts = (timeoutMs = 30000) => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs });
  const read = (raw: unknown) => {
    const m = normalizeModels(raw);
    if (!m) throw new Error('The server’s answer couldn’t be read. Try again in a minute.');
    return m;
  };
  return {
    get: async () => read(await http.getJson(at(''), opts())),
    download: async () => read(await http.postJson(at('/download'), { replace: false }, opts())),
    stop: async () => read(await http.postJson(at('/cancel'), {}, opts())),
    check: async () => read(await http.postJson(at('/check'), {}, opts(120000))),
  };
}
