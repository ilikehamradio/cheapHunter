// "Right now" on the server's Status page: plain words from the status' activity, junk-safe. All made up.
import { normalizeActivity } from '../../src/server/activity';
import { folderPicks, NEW_CAMERA, normalizeFolders } from '../../src/server/photos';

describe('what the server is doing right now', () => {
  test.each([undefined, null, 'x', 7, [], {}, { phase: 3 }])('junk %j: nothing shown', (raw) => expect(normalizeActivity(raw)).toBeNull());
  test('up to date, with the last and the next check', () => {
    expect(normalizeActivity({ phase: 'idle', last_check_ago_s: 200, next_check_in_s: 700 })).toMatchObject({ line: 'Up to date: checked 4 min ago, next check in 12 min.', busy: false, jobs: [] });
    expect(normalizeActivity({ phase: 'idle' })!.line).toBe('Up to date. The first check for photos hasn’t finished yet.');
  });
  test('a job: its count on the right, time left under it, Cancel only on the two routes there are', () => {
    const job = { kind: 'thumbnails', label: 'Making thumbnails', done: 30, total: 1200, percent: 2.5, eta_seconds: 5400, cancel: 'web/api/thumbs/warmup/cancel' };
    const a = normalizeActivity({ phase: 'spotting', jobs: [job, { ...job, cancel: 'web/api/admin/backup' }, { label: 'x', total: 'junk', percent: NaN, done: -1 }, null, 'x'] })!;
    expect(a.busy).toBe(true);
    expect(a.jobs[0]).toMatchObject({ value: '30 of 1,200', sub: 'about 1 h 30 min left', percent: 2.5, cancel: 'web/api/thumbs/warmup/cancel' });
    expect(a.jobs[1].cancel).toBe('');
    expect(a.jobs[2]).toMatchObject({ value: '', percent: null, cancel: '' });
    expect(a.jobs).toHaveLength(3);
  });
  test('waiting for the models and a failed check are said plainly', () => {
    expect(normalizeActivity({ phase: 'waiting_models', counts: { waiting: 1200 } })).toMatchObject({ models: true, line: '1,200 photos wait until the animal models are downloaded. Nothing is lost.' });
    expect(normalizeActivity({ phase: 'error', next_check_in_s: 'x' })).toMatchObject({ problem: true, line: 'Couldn’t check for new photos. It tries again soon.' });
  });
});

test('a folder’s new camera takes the name that was typed; a blank one keeps the folder’s', () => {
  const o = normalizeFolders({ storages: [{ id: 1, name: 'P', folders: [{ folder: 'dcim', name: 'dcim', photos: 3, read: true, camera: '', camera_exists: false, new_camera_name: 'Dcim' }] }], cameras: [] });
  const pick = (name: string) => folderPicks(o, { '1|dcim': { read: true, camera: NEW_CAMERA, name } });
  expect(pick(' Water hole ')).toEqual([{ storage: 1, folder: 'dcim', read: true, new_name: 'Water hole' }]);
  expect(pick('   ')).toEqual([]);
});

import { jobHistory } from '../../src/server/activity';
import { statusRows } from '../../src/server/status';

test('concurrent work never reports idle and gives elapsed time while measuring', () => {
  const a = normalizeActivity({ phase: 'idle', jobs: [
    { label: 'Building the forecast', elapsed_seconds: 18 },
    { label: 'Spotting animals', elapsed_seconds: 70, rate_per_min: 42, eta_seconds: 120 },
  ] })!;
  expect(a.line).toBe('2 jobs running');
  expect(a.jobs[0].sub).toBe('Time left unknown · 18s elapsed');
  expect(a.jobs[1].sub).toBe('about 2 min left · 1m 10s elapsed · 42/min');
});

test('history preserves outcomes and import counts without displaying invalid records', () => {
  const entry = { label: 'Photo upload', state: 'partial', finished_at: '2026-04-15T10:20:00+00:00',
    seconds: 125, done: 5, total: 9, skipped: 3, failed: 1 };
  expect(jobHistory(undefined)).toEqual([]);
  const rows = jobHistory([null, {}, { ...entry, finished_at: 'x' }, entry]);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ issue: true, outcome: 'Partial', detail: '5 of 9 copied · 3 skipped · 1 failed', duration: '2m 5s' });
  expect(jobHistory(Array(130).fill(entry))).toHaveLength(100);
});

test('library total includes copies, separately from completed checks', () => {
  const rows = statusRows({ photo_total: 1200, cameras: [], queue: { duplicates: 30, done: 1170 } });
  expect(Object.fromEntries(rows.map(r => [r.key, r.value]))).toMatchObject({ total: '1,200', cameras: '0', done: '1,170', copies: '30' });
});
