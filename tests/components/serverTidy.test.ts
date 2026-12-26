// Loose photos at the top of a place, in the server shell's Folders screen: the offer, the last yes with the write
// warning, the move's progress, a stop, and what was done; against a fake server (every name here is made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { normalizeFolders } from '../../src/server/photos';
import { foundWords, itemsWords, jobPercent, NAMED, NEW_FOLDER, normalizeJob, normalizeTidy, TIDY_ROUTES, tidyBody, tidyView } from '../../src/server/tidy';
import FoldersPage from '../../src/server/views/FoldersPage.vue';

type Call = { method: string; path: string; body: any };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | undefined;
const WARNING = { version: 3, title: 'Read this first', points: ['The server will change files in your storage.'], accept: 'I’ve read this' };
const SCAN = { photos: 12, videos: 2, loose: 9, dated: ['2026-11-03', '2026-11-04'], card: ['DCIM'], first: '2026-11-03', last: '2026-11-12', cut: false, error: null };
const tidy = (over: Record<string, unknown> = {}) => ({ scan: SCAN, scanning: false, dismissed: false, writable: true, problem: null, warning: null, default_folder: 'Unsorted', job: null, ...over });
const overview = (t: unknown, more: Record<string, unknown> = {}) => ({
  cameras: [{ camera: 'creek', name: 'Creek' }],
  storages: [{ id: 4, where: 'NAS', short: 'NAS', enabled: true, top_there: true, tidy: t, folders: [{ folder: 'creek', name: 'creek', top: false, read: true, in_storage: true, photos: 40, camera: 'creek', camera_exists: true }, { folder: 'old', name: 'old', top: false, read: false, photos: 3, camera: '' }], ...more }],
});
const JOB = { id: 9, state: 'running', folder: 'Unsorted', camera: 'Unsorted', total: 14, done: 5, skipped: 1, failed: 1, left: 7, videos: 2, videos_done: 0, error: null, failures: [] };
let ov: unknown;

beforeEach(() => {
  calls = [];
  answer = () => undefined;
  ov = overview(tidy());
  localStorage.clear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url, 'http://shell.test');
      const c = { method: init.method ?? 'GET', path: u.pathname, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const a: { status?: number; body?: unknown } = answer(c) ?? { body: c.path.endsWith('/folders') ? ov : {} };
      return new Response(JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
async function page() {
  const w = mount(FoldersPage, { attachTo: document.body });
  await flushPromises();
  return w;
}
const sent = (end: string) => calls.filter((c) => c.path.endsWith(end));

describe('tidy: what the server sends is cleaned', () => {
  it('names the routes it uses', () => {
    expect(TIDY_ROUTES).toHaveLength(6);
    for (const r of TIDY_ROUTES) expect(r).toMatch(/^(GET|POST) \/web\/api\/admin\/storages\/\{sid\}\/tidy/);
  });
  it('junk becomes nothing, never a crash', () => {
    for (const junk of [null, undefined, 7, 'x', [], [1]]) expect(normalizeTidy(junk)).toBeNull();
    const t = normalizeTidy({ scan: { photos: -4, videos: 'many', dated: [3, '', 'a'], card: 'x', first: '11/03/2026', last: {} }, writable: 'yes', job: { id: 1, state: 'exploded', folder: 'x' }, warning: { version: 1 } })!;
    expect(t.scan).toEqual({ photos: 0, videos: 0, loose: 0, dated: ['a'], card: [], first: '', last: '', cut: false, error: '' });
    expect(t.writable).toBe(false);
    expect(t.job).toBeNull();
    expect(t.warning).toBeNull();
    expect(normalizeJob({ id: 2, state: 'done', folder: 'F', done: 1e999, failures: [{ path: '' }, { path: 'a.jpg', error: 5 }, 'x'] })).toMatchObject({ done: 0, failures: [{ path: 'a.jpg', error: '' }] });
    expect(normalizeJob({ id: 0, state: 'done', folder: 'F' })).toBeNull();
    expect(normalizeJob({ id: 2, state: 'done', folder: '' })).toBeNull();
  });
  it('a place that isn’t read has no offer, and folders say whether photos can join them', () => {
    const f = normalizeFolders(overview(tidy(), { enabled: false }));
    expect(f.storages[0].tidy).toBeNull();
    expect(f.storages[0].topThere).toBe(false);
    const g = normalizeFolders(overview(tidy()));
    expect(g.storages[0].folders.map((x) => x.joinable)).toEqual([true, false]);
    expect(normalizeFolders({ storages: [{ id: 1, tidy: 'junk', folders: 'junk' }] }).storages[0]).toMatchObject({ tidy: null, folders: [], topThere: false });
  });
  it('says what was found in plain words', () => {
    expect(itemsWords(1, 0)).toBe('1 photo');
    expect(itemsWords(0, 2)).toBe('2 videos');
    expect(itemsWords(214, 1)).toBe('214 photos and 1 video');
    const s = normalizeTidy(tidy())!.scan!;
    expect(foundWords(s)).toBe('9 loose photos, 2 dated folders (2026-11-03, 2026-11-04) and a memory card’s DCIM folder · file dates Nov 3, 2026 – Nov 12, 2026');
    expect(foundWords({ ...s, loose: 1, dated: [], card: [], last: s.first, cut: true })).toBe('1 loose photo · file dates Nov 3, 2026 · there may be more');
    expect(foundWords({ ...s, loose: 0, dated: [], card: [], first: '', last: '' })).toBe('');
  });
  it('progress never leaves 0 to 100', () => {
    expect(jobPercent(normalizeJob(JOB)!)).toBe(50);
    expect(jobPercent(normalizeJob({ ...JOB, total: 0 })!)).toBe(0);
    expect(jobPercent(normalizeJob({ ...JOB, total: 2, done: 50 })!)).toBe(100);
  });
  it('picks what to show', () => {
    const o = { opened: false, seen: false };
    expect(tidyView(null, o)).toBe('none');
    expect(tidyView(normalizeTidy(tidy()), o)).toBe('offer');
    expect(tidyView(normalizeTidy(tidy({ writable: false })), o)).toBe('locked');
    expect(tidyView(normalizeTidy(tidy({ dismissed: true })), o)).toBe('later');
    expect(tidyView(normalizeTidy(tidy({ dismissed: true })), { ...o, opened: true })).toBe('offer');
    expect(tidyView(normalizeTidy(tidy({ scan: null })), o)).toBe('none');
    expect(tidyView(normalizeTidy(tidy({ scan: null, scanning: true })), o)).toBe('looking');
    expect(tidyView(normalizeTidy(tidy({ scan: { ...SCAN, photos: 0, videos: 0 } })), { ...o, opened: true })).toBe('empty');
    expect(tidyView(normalizeTidy(tidy({ scan: { error: 'Could not look.' } })), { ...o, opened: true })).toBe('problem');
    expect(tidyView(normalizeTidy(tidy({ job: JOB })), o)).toBe('running');
    expect(tidyView(normalizeTidy(tidy({ job: { ...JOB, state: 'failed' } })), o)).toBe('stopped');
    expect(tidyView(normalizeTidy(tidy({ job: { ...JOB, state: 'done' } })), o)).toBe('done');
    expect(tidyView(normalizeTidy(tidy({ job: { ...JOB, state: 'done' } })), { ...o, seen: true })).toBe('offer');
  });
  it('builds the move, or says what is missing', () => {
    const f = { dest: NEW_FOLDER, folder: ' Unsorted ', camera: '', name: '' };
    expect(tidyBody(f, null)).toEqual({ body: { folder: 'Unsorted', camera: null, new_name: null, warning: null } });
    expect(tidyBody({ ...f, camera: 'creek' }, WARNING)).toEqual({ body: { folder: 'Unsorted', camera: 'creek', new_name: null, warning: { accept: true, version: 3 } } });
    expect(tidyBody({ ...f, camera: NAMED, name: ' Gate ' }, null)).toEqual({ body: { folder: 'Unsorted', camera: null, new_name: 'Gate', warning: null } });
    expect(tidyBody({ ...f, camera: NAMED, name: '  ' }, null)).toEqual({ missing: 'Type the new camera’s name first.' });
    expect(tidyBody({ ...f, folder: '   ' }, null)).toEqual({ missing: 'Give the new folder a name first.' });
    expect(tidyBody({ ...f, dest: 'creek' }, null)).toEqual({ body: { folder: 'creek', existing: true, warning: null } });
  });
});

describe('tidy on the Folders screen', () => {
  it('offers the move, asks once more, then starts it', async () => {
    const w = await page();
    expect(w.get('[data-test="tidy-4"]').text()).toContain('We found 12 photos and 2 videos at the top of this place that aren’t in a camera folder.');
    expect((w.get('[data-test="tidy-folder"]').element as HTMLInputElement).value).toBe('Unsorted');
    expect(w.get('[data-test="tidy-dest"]').findAll('option').map((o) => o.text())).toEqual(['A new folder…', 'creek (Creek)']);
    await w.get('[data-test="tidy-go"]').trigger('click');
    expect(sent('/tidy/start')).toHaveLength(0);
    expect(w.get('[data-test="tidy-lead"]').text()).toContain('Move 12 photos and 2 videos from the top of NAS into a new folder “Unsorted”, read as a new camera “Unsorted”.');
    answer = (c) => (c.path.endsWith('/tidy/start') ? { body: { job: JOB, overview: overview(tidy({ job: JOB })) } } : undefined);
    await w.get('[data-test="tidy-move"]').trigger('click');
    await flushPromises();
    expect(sent('/tidy/start')[0].body).toEqual({ folder: 'Unsorted', camera: null, new_name: null, warning: null });
    expect(w.get('[data-test="tidy-4"]').text()).toContain('Moving photos into “Unsorted”… 7 of 12 photos and 2 videos done.');
    expect(w.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('50');
    w.unmount();
  });
  it('a missing name is said, and nothing is sent', async () => {
    const w = await page();
    await w.get('[data-test="tidy-folder"]').setValue('  ');
    await w.get('[data-test="tidy-go"]').trigger('click');
    expect(w.get('[data-test="tidy-problem"]').text()).toBe('Give the new folder a name first.');
    await w.get('[data-test="tidy-folder"]').setValue('Loose');
    await w.get('[data-test="tidy-camera"]').setValue(NAMED);
    await w.get('[data-test="tidy-go"]').trigger('click');
    expect(w.get('[data-test="tidy-problem"]').text()).toBe('Type the new camera’s name first.');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    w.unmount();
  });
  it('joining a folder that’s there sends only that', async () => {
    const w = await page();
    await w.get('[data-test="tidy-dest"]').setValue('creek');
    expect(w.find('[data-test="tidy-folder"]').exists()).toBe(false);
    await w.get('[data-test="tidy-go"]').trigger('click');
    expect(w.get('[data-test="tidy-lead"]').text()).toContain('into the folder “creek”, read as its camera Creek');
    await w.get('[data-test="tidy-move"]').trigger('click');
    await flushPromises();
    expect(sent('/tidy/start')[0].body).toEqual({ folder: 'creek', existing: true, warning: null });
    w.unmount();
  });
  it('the write warning has to be checked first, also when the server only sends it on the try', async () => {
    ov = overview(tidy({ warning: WARNING }));
    const w = await page();
    await w.get('[data-test="tidy-go"]').trigger('click');
    expect(w.get('[data-test="tidy-4"]').text()).toContain('The server will change files in your storage.');
    expect(w.get('[data-test="tidy-move"]').attributes('disabled')).toBeDefined();
    await w.get('[data-test="tidy-accept"]').setValue(true);
    await w.get('[data-test="tidy-move"]').trigger('click');
    await flushPromises();
    expect(sent('/tidy/start')[0].body.warning).toEqual({ accept: true, version: 3 });
    w.unmount();

    ov = overview(tidy());
    calls = [];
    answer = (c) => (c.path.endsWith('/tidy/start') ? { status: 409, body: { detail: 'Read the warning first.', needs_ack: true, warning: { ...WARNING, version: 4 } } } : undefined);
    const v = await page();
    await v.get('[data-test="tidy-go"]').trigger('click');
    await v.get('[data-test="tidy-move"]').trigger('click');
    await flushPromises();
    expect(v.get('[data-test="tidy-problem"]').text()).toBe('Read the note below and check the box first.');
    expect(v.get('[data-test="tidy-move"]').attributes('disabled')).toBeDefined();
    await v.get('[data-test="tidy-accept"]').setValue(true);
    await v.get('[data-test="tidy-move"]').trigger('click');
    await flushPromises();
    expect(sent('/tidy/start')[1].body.warning).toEqual({ accept: true, version: 4 });
    v.unmount();
  });
  it('a refusal is said in the server’s words and the form stays', async () => {
    answer = (c) => (c.path.endsWith('/tidy/start') ? { status: 409, body: { detail: 'A folder named Unsorted is there already.' } } : undefined);
    const w = await page();
    await w.get('[data-test="tidy-go"]').trigger('click');
    await w.get('[data-test="tidy-move"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="tidy-problem"]').text()).toBe('A folder named Unsorted is there already.');
    expect(w.find('[data-test="tidy-move"]').exists()).toBe(true);
    w.unmount();
  });
  it('a place the server can’t write to says why and offers no move', async () => {
    ov = overview(tidy({ writable: false, problem: 'This storage is read-only.' }));
    const w = await page();
    expect(w.get('[data-test="tidy-4"]').text()).toContain('This storage is read-only.');
    expect(w.find('[data-test="tidy-go"]').exists()).toBe(false);
    answer = (c) => (c.path.endsWith('/tidy/dismiss') ? { body: { ok: true, overview: overview(tidy({ writable: false, dismissed: true })) } } : undefined);
    await w.get('[data-test="tidy-leave"]').trigger('click');
    await flushPromises();
    expect(sent('/tidy/dismiss')).toHaveLength(1);
    expect(w.find('[data-test="tidy-leave"]').exists()).toBe(false);
    expect(w.find('[data-test="tidy-open"]').exists()).toBe(true);
    w.unmount();
  });
  it('a running move is watched, can be stopped, and continues after the warning', async () => {
    vi.useFakeTimers();
    ov = overview(tidy({ job: JOB }));
    const w = await page();
    answer = (c) => (c.method === 'GET' && c.path.endsWith('/tidy') ? { body: tidy({ job: { ...JOB, done: 10 } }) } : undefined);
    await vi.advanceTimersByTimeAsync(2100);
    expect(w.get('[data-test="tidy-4"]').text()).toContain('12 of 12 photos and 2 videos done');
    const stopped = { ...JOB, state: 'stopped', done: 10, left: 2 };
    answer = (c) => (c.path.endsWith('/tidy/stop') ? { body: { job: stopped, overview: overview(tidy({ job: stopped, warning: WARNING })) } } : undefined);
    await w.get('[data-test="tidy-stop"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="tidy-4"]').text()).toContain('is stopped. 10 photos moved, 2 still at the top. Nothing was lost');
    expect(w.get('[data-test="tidy-resume"]').attributes('disabled')).toBeDefined();
    await w.get('[data-test="tidy-accept"]').setValue(true);
    const before = sent('/folders').length;
    await w.get('[data-test="tidy-resume"]').trigger('click');
    await flushPromises();
    expect(sent('/tidy/resume')[0].body).toEqual({ warning: { accept: true, version: 3 } });
    expect(sent('/folders').length).toBe(before + 1);
    w.unmount();
    const n = calls.length;
    await vi.advanceTimersByTimeAsync(6000);
    expect(calls.length).toBe(n);
  });
  it('a finished move says what was done, once', async () => {
    const done = { ...JOB, state: 'done', done: 12, failed: 1, skipped: 1, left: 0, videos_done: 2, camera: 'creek', failures: [{ path: 'DCIM/IMG_9.JPG', error: 'It changed while it was copied.' }] };
    ov = overview(tidy({ scan: { ...SCAN, photos: 0, videos: 0 }, job: done }));
    const w = await page();
    const t = w.get('[data-test="tidy-4"]').text();
    expect(t).toContain('Done: 10 photos and 2 videos moved into “Unsorted”, read as the camera Creek.');
    expect(t).toContain('1 photo couldn’t be moved and is still at the top:');
    expect(t).toContain('DCIM/IMG_9.JPG · It changed while it was copied.');
    expect(t).toContain('1 photo was gone before it could be moved.');
    await w.get('[data-test="tidy-ok"]').trigger('click');
    expect(w.find('[data-test="tidy-ok"]').exists()).toBe(false);
    w.unmount();
    const again = await page();
    expect(again.find('[data-test="tidy-ok"]').exists()).toBe(false);
    again.unmount();
  });
  it('Look for loose photos looks again and opens what it found', async () => {
    ov = overview(tidy({ scan: null }));
    const w = await page();
    expect(w.find('[data-test="tidy-go"]').exists()).toBe(false);
    answer = (c) => (c.path.endsWith('/tidy/scan') ? { body: tidy({ scan: { ...SCAN, photos: 1, videos: 0, loose: 1, dated: [], card: [] } }) } : undefined);
    await w.get('[data-test="tidy-look"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="tidy-4"]').text()).toContain('We found 1 photo at the top of this place that isn’t in a camera folder.');
    answer = (c) => (c.path.endsWith('/tidy/scan') ? { status: 404, body: { detail: 'That storage isn’t read now.' } } : undefined);
    w.unmount();
    ov = overview(tidy({ scan: null }));
    const v = await page();
    await v.get('[data-test="tidy-look"]').trigger('click');
    await flushPromises();
    expect(v.get('[data-test="tidy-problem"]').text()).toBe('That storage isn’t read now.');
    v.unmount();
  });
  it('a place with nothing at its top shows nothing', async () => {
    ov = overview(null, { top_there: false });
    const w = await page();
    expect(w.find('[data-test="tidy-4"]').exists()).toBe(false);
    w.unmount();
  });
});
