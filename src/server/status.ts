/**
 * The Status screen's rows from GET /api/v1/status, junk-safe: a missing or wrong field leaves its row out or says
 * "not yet", never a crash or NaN. The number or state goes on the right (value); what it means underneath (sub).
 */
import type { ServerStatus } from '../lib/forecastServer';
import { fmtClock, fmtDay } from '../lib/serverPhotos';

export type StatusRow = { key: string; label: string; value: string; sub?: string; icon: string; warn?: boolean; fix?: string };

const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null);
const isTs = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v);
export const when = (v: unknown) => (isTs(v) ? `${fmtDay(v.slice(0, 10)).replace(/^[A-Z][a-z]{2}, /, '')}, ${fmtClock(v)}` : 'not yet');
const n = (x: number) => x.toLocaleString('en-US');

export function statusRows(st: ServerStatus | Record<string, unknown>): StatusRow[] {
  const s = st as Record<string, any>;
  const q = s.queue && typeof s.queue === 'object' ? s.queue : {};
  const done = count(q.done), pending = count(q.pending), errors = count(q.errors);
  const out: StatusRow[] = [];
  const total = count(s.photo_total), copies = count(q.duplicates);
  if (total !== null) out.push({ key: 'total', label: 'Photos on file', value: n(total), icon: 'image-multiple-outline',
    sub: 'Includes waiting photos, unreadable files and duplicate copies.' });
  if (Array.isArray(s.cameras)) out.push({ key: 'cameras', label: 'Cameras', value: n(s.cameras.length), icon: 'camera-outline' });
  if (copies) out.push({ key: 'copies', label: 'Duplicate copies', value: n(copies), icon: 'image-multiple-outline' });
  out.push({ key: 'done', label: 'Photos checked', value: done === null ? '?' : n(done), icon: 'image-multiple-outline' });
  if (pending) out.push({ key: 'pending', label: 'Waiting to be checked', value: n(pending), icon: 'history', sub: s.detector_installed === false ? 'They wait for the animal models.' : 'The server is working through them.' });
  if (errors)
    out.push({ key: 'errors', label: "Photos it couldn't read", value: n(errors), icon: 'alert-outline', warn: true, sub: 'Damaged, or not a photo. They are left out of the counts.' });
  out.push({ key: 'newest', label: 'Newest photo', value: when(s.data_as_of), icon: 'camera-outline' });
  out.push({ key: 'built', label: 'Forecast updated', value: when(s.forecast_built_at), icon: 'refresh' });
  if (typeof s.source_text === 'string' && s.source_text) {
    // { service, action, message } from the server, or plain words
    const said = s.source_problem?.message ?? s.source_problem;
    const problem = typeof said === 'string' && said ? said : null;
    out.push({ key: 'source', label: 'Photos come from', value: problem ? 'Problem' : 'OK', sub: problem ?? s.source_text, icon: 'folder-outline', warn: !!problem, fix: '#settings/photos' });
  }
  if (s.detector_installed === false)
    out.push({ key: 'detector', label: 'Animal detector', value: 'Not yet', sub: 'Download the animal models so photos get checked.', icon: 'paw', warn: true, fix: '#models' });
  else if (s.detector_installed === true) out.push({ key: 'detector', label: 'Animal detector', value: 'Ready', icon: 'paw' });
  if (s.location_set === false)
    out.push({ key: 'location', label: 'Location', value: 'Not set', sub: 'The weather and the forecast need it.', icon: 'map-marker-outline', warn: true, fix: '#settings/location' });
  return out;
}
