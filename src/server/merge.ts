/**
 * Settings › Backup & restore › Bring in results from another server, in the server shell: upload that server's
 * backup, see what would come in (nothing changes yet), then bring the results in. Only results come in: this server
 * keeps its own settings, access key, share keys and photo source. Everything the server sends is treated as untrusted.
 */
import { HttpError, deleteJson, getJson, postJson } from '../lib/platform/http';
import { authHeaders, COOKIE_SESSION, SHELL_HEADER } from '../lib/chf/transport';
import { b64 } from './access';

export const MERGE_ROUTES = ['GET /web/api/admin/merge', 'POST /web/api/admin/merge/check', 'POST /web/api/admin/merge/apply', 'DELETE /web/api/admin/merge'] as const;

const obj = (v: unknown): Record<string, any> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, any>) : {});
const text = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const count = (v: unknown): number => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : 0);
const names = (v: unknown): string[] => (Array.isArray(v) ? v : []).map((x) => text(typeof x === 'string' ? x : obj(x).name, 80)).filter(Boolean).slice(0, 50);
const n = (v: number, one: string, many: string) => `${v.toLocaleString('en-US')} ${v === 1 ? one : many}`;

export type Preview = { inFile: number; match: number; already: number; different: number; notProcessed: number; unseen: number; folder: { kind: 'add' | 'drop'; name: string } | null; cameras: string[]; properties: string[]; locations: string[] };
export type MergeJob = { state: 'idle' | 'running' | 'done' | 'failed'; id: string; done: number; total: number; error: string; preview: Preview | null; summary: { merged: number; duplicates: number; cameras: string[]; needsModels: number; changedMeanwhile: number } | null };

export function normalizeMerge(raw: unknown): MergeJob {
  const r = obj(raw), p = obj(r.preview), s = obj(r.summary), pc = obj(p.path_change);
  const state = r.state === 'running' || r.state === 'done' || r.state === 'failed' ? r.state : 'idle';
  const id = /^[0-9a-f]{8,64}$/.test(text(r.id)) ? text(r.id) : '';
  return {
    state,
    id,
    done: count(r.done),
    total: count(r.total),
    error: text(r.error, 400),
    preview:
      id && r.preview && typeof r.preview === 'object'
        ? {
            inFile: count(p.photos_in_file),
            match: count(p.match),
            already: count(p.already),
            different: count(p.different),
            notProcessed: count(p.not_processed),
            unseen: count(p.unseen),
            folder: text(pc.folder) ? { kind: pc.kind === 'add' ? 'add' : 'drop', name: text(pc.folder, 120) } : null,
            cameras: names(p.cameras_to_add),
            properties: names(p.properties_to_add),
            locations: names(p.camera_locations_to_fill),
          }
        : null,
    summary: state === 'done' && r.summary && typeof r.summary === 'object' ? { merged: count(s.merged), duplicates: count(s.duplicates), cameras: names(s.cameras_added), needsModels: count(s.needs_models), changedMeanwhile: count(s.changed_meanwhile) } : null,
  };
}

export const previewHead = (p: Preview) => (p.match ? n(p.match, 'photo matches', 'photos match') : 'No photos match');
export function previewLines(p: Preview): string[] {
  const li: string[] = [];
  if (p.folder) li.push(p.folder.kind === 'add' ? `This server’s photo paths start with the folder ${p.folder.name} and the file’s don’t, so they were matched with that in mind.` : `The file’s photo paths start with the folder ${p.folder.name} and this server’s don’t, so they were matched with that in mind.`);
  if (p.already) li.push(`${n(p.already, 'photo is', 'photos are')} processed here already: kept as they are.`);
  if (p.different) li.push(`${n(p.different, 'photo has', 'photos have')} the same name but a different size here (a different file): processed here.`);
  if (p.notProcessed) li.push(`${n(p.notProcessed, 'photo wasn’t', 'photos weren’t')} processed on the other server either.`);
  if (p.unseen) li.push(`${n(p.unseen, 'photo isn’t', 'photos aren’t')} in this server’s list yet: skipped, unless you turn on the switch below.`);
  if (p.cameras.length) li.push(`Cameras to add: ${p.cameras.join(', ')}.`);
  if (p.properties.length) li.push(`Properties to add: ${p.properties.join(', ')}.`);
  if (p.locations.length) li.push(`Camera locations to fill in (none set here yet): ${p.locations.join(', ')}.`);
  return li;
}
export function doneLine(j: MergeJob): string {
  const s = j.summary;
  if (!s) return '';
  return `Done: ${n(s.merged, 'photo', 'photos')} got their results${s.duplicates ? ` (and ${n(s.duplicates, 'duplicate', 'duplicates')})` : ''}. ${s.cameras.length ? `Cameras added: ${s.cameras.join(', ')}. ` : ''}${s.needsModels ? `${n(s.needsModels, 'photo needs', 'photos need')} this server’s models and will be processed here. ` : ''}${s.changedMeanwhile ? `${n(s.changedMeanwhile, 'photo was', 'photos were')} processed here meanwhile and kept. ` : ''}Visits are counted again and the forecast is rebuilt in the next minute or two.`;
}
/** Why the file wasn't accepted, in plain words. */
export function checkProblem(status: number, body: unknown): string {
  const b = obj(body);
  if (b.password === 'needed') return 'This backup is protected with a password. Type it under “Backup password” and press Check the file again.';
  if (b.password === 'wrong') return 'That password isn’t right for this backup. Check it (capital letters matter) and try again.';
  if (status === 401) return 'You were signed out. Sign in again, then try once more.';
  const d = text(b.detail, 300);
  return `Couldn’t check the file${d ? `: ${d.replace(/\.$/, '')}` : ` (the server said HTTP ${status})`}. Nothing on this server was changed.`;
}

export function createMergeClient(base: string, http = { getJson, postJson, deleteJson }, doFetch: typeof fetch = (...a) => fetch(...a)) {
  const root = base.replace(/\/+$/, '') + '/web/api/admin/merge';
  const opts = () => ({ headers: authHeaders(COOKIE_SESSION), timeoutMs: 30000 });
  return {
    get: async () => normalizeMerge(await http.getJson(root, opts())),
    /** Upload the other server's backup to see what would come in. Throws a plain sentence when it is refused. */
    async check(file: Blob, password: string): Promise<MergeJob> {
      let r: Response;
      try {
        r = await doFetch(`${root}/check`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/octet-stream', 'X-Backup-Password': b64(password), [SHELL_HEADER]: '1' }, body: file });
      } catch {
        throw new Error('Couldn’t reach the server. Nothing was changed. Check it’s running, then try again.');
      }
      let body: unknown = null;
      try {
        body = await r.json();
      } catch {
        // no JSON body
      }
      const j = normalizeMerge(body);
      if (!r.ok || !j.preview) throw new Error(checkProblem(r.status, body));
      return j;
    },
    apply: async (id: string, addUnseen: boolean) => normalizeMerge(await http.postJson(`${root}/apply`, { id, add_unseen: addUnseen }, opts())),
    forget: async () => void (await http.deleteJson(root, opts())),
  };
}
export { HttpError };
