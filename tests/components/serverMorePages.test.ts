// The server shell's Detection models, Sync photos, Teach, How it works, Bring in results, the Updates rows on
// Status, camera facing and the feeder, against a fake server (fetch faked; every name and number here is made up).
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const push = vi.fn();
const fake = vi.hoisted(() => ({ status: (): any => ({}), setCheck: (_on: boolean): any => ({}) }));
vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => ({ push, navigate: vi.fn() }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/lib/forecastServer', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/forecastServer')>()),
  forecastServer: { pairing: { url: 'http://shell.test', token: '', role: 'admin', scopes: [] } },
  getStatus: async () => fake.status(),
}));
vi.mock('../../src/lib/serverUpdates', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/serverUpdates')>()),
  setUpdateCheck: async (on: boolean) => fake.setCheck(on),
}));

import { createMergeClient, doneLine, normalizeMerge, previewHead, previewLines, checkProblem } from '../../src/server/merge';
import { visitGap } from '../../src/server/method';
import { friendly, mb, normalizeModels, percent, summary, timeLeft } from '../../src/server/models';
import { tabOf } from '../../src/server/nav';
import { addFeedTime, cameraPatch, clockText, cone, facingWords, feederLine, normalizeCameras, normalizeFeeder, spinChoices, DIRECTIONS, withOwn } from '../../src/server/places';
import { effectLines, firstPicks, folderChoices, lastLine, NEWCAM, normalizeCheck, removesAll, syncEffects } from '../../src/server/sync';
import { advice, headLine, normalizeCrops, normalizeTeach, otherCounts } from '../../src/server/teach';
import MergePage from '../../src/server/views/MergePage.vue';
import MethodPage from '../../src/server/views/MethodPage.vue';
import ModelsPage from '../../src/server/views/ModelsPage.vue';
import SyncPage from '../../src/server/views/SyncPage.vue';
import TeachPage from '../../src/server/views/TeachPage.vue';

type Call = { method: string; path: string; body: any };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | undefined;
beforeEach(() => {
  calls = [];
  answer = () => undefined;
  push.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      let body: any = init.body;
      if (typeof body === 'string') body = JSON.parse(body);
      const u = new URL(url, 'http://shell.test');
      const c = { method: init.method ?? 'GET', path: u.pathname + u.search, body };
      calls.push(c);
      const a = answer(c);
      if (c.path.includes('/teach/crop/') && !a?.status) return new Response(new Blob(['jpeg'], { type: 'image/jpeg' }), { headers: { 'Content-Type': 'image/jpeg' } });
      return new Response(JSON.stringify(a?.body ?? {}), { status: a?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
const of = (method: string, tail: string) => calls.filter((c) => c.method === method && c.path.endsWith(tail));
const JUNK = [undefined, null, 'x', 4, [], {}, { files: 'x' }, { counts: [] }, { state: 7 }];

const FILES = [
  { name: 'megadetector.onnx', what: 'Finds animals', size: 120e6, state: 'missing' },
  { name: 'embedder-bioclip2.onnx', what: 'Tells species apart', size: 380e6, state: 'missing' },
];
const models = (o: object = {}) => ({ files: FILES, total_size: 500e6, installed: false, detector_installed: false, classifier: 'Unclassified', job: {}, ...o });

describe('Detection models', () => {
  test.each(JUNK)('junk %j: no screen data, or safe defaults', (raw) => {
    const m = normalizeModels(raw);
    if (m) expect(m).toMatchObject({ spots: false, species: false, need: 0, job: { state: 'idle', done: 0, total: 0 } });
  });
  test('what the headline and the one button say', () => {
    expect(summary(normalizeModels(models())!)).toMatchObject({ ok: false, title: 'Not installed', button: 'Download models' });
    expect(summary(normalizeModels(models({ job: { state: 'error', error: 'disk space' } }))!).button).toBe('Try again');
    const ready = normalizeModels(models({ files: FILES.map((f) => ({ ...f, state: 'ok' })), installed: true, detector_installed: true, classifier: 'BioCLIP 2' }))!;
    expect(summary(ready)).toMatchObject({ ok: true, title: 'Ready', button: '' });
    expect(summary(normalizeModels(models({ installed: true }))!).title).toBe('Downloaded');
    const better = normalizeModels(models({ files: [{ ...FILES[0], state: 'ok' }, FILES[1]], installed: true, detector_installed: true, classifier: 'BioCLIP', embedder: { id: 'bioclip', name: 'BioCLIP' } }))!;
    expect(summary(better).button).toBe('Download the better model');
  });
  test('progress, sizes, time left and errors in plain words', () => {
    const m = normalizeModels(models({ job: { state: 'running', files: { a: { state: 'downloading', done: 50e6, total: 200e6 }, b: { state: 'kept', done: 9, total: 9 }, c: { done: -5, total: 'x' } } } }))!;
    expect(percent(m)).toBe(25);
    expect(mb(123.4e6)).toBe('123 MB');
    expect(timeLeft([], 0, 10)).toMatch(/working out/);
    expect(timeLeft([[0, 0], [5, 0], [10, 0]], 0, 100)).toMatch(/waiting/);
    expect(timeLeft([[0, 0], [5, 50], [10, 100]], 100, 1300)).toBe('about 2 minutes left');
    expect(timeLeft([[0, 0], [5, 50], [10, 100]], 100, 200)).toBe('less than a minute left');
    expect(friendly('SHA-256 mismatch')).toMatch(/damaged/);
    expect(friendly('')).toMatch(/couldn’t reach GitHub/);
  });
  test('the screen: Download starts it, the bar shows with Stop, a failure is said with Try again', async () => {
    let state: any = models();
    answer = (c) => {
      if (c.path.endsWith('/models/download')) state = models({ job: { state: 'running', files: { a: { state: 'downloading', done: 100e6, total: 400e6 } } } });
      if (c.path.endsWith('/models/cancel')) state = models({ job: { state: 'cancelled', error: 'cancelled' } });
      return { body: state };
    };
    const w = mount(ModelsPage);
    await flushPromises();
    expect(w.get('[data-test=models-state]').text()).toBe('Not installed');
    expect(w.findAll('[data-test=models-file]')).toHaveLength(2);
    await w.get('[data-test=models-download]').trigger('click');
    await flushPromises();
    expect(of('POST', '/models/download')[0].body).toEqual({ replace: false });
    expect(w.get('[data-test=models-pct]').text()).toBe('25%');
    await w.get('[data-test=models-stop]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=models-failed]').text()).toMatch(/stopped/);
    expect(w.get('[data-test=models-download]').text()).toBe('Try again');
    w.unmount();
  });
  test('the server can’t be read: a plain message, no buttons', async () => {
    answer = () => ({ body: 'junk' });
    const w = mount(ModelsPage);
    await flushPromises();
    expect(w.get('[data-test=models-error]').text().length).toBeGreaterThan(5);
    expect(w.find('[data-test=models-download]').exists()).toBe(false);
  });
});

const check = (o: object = {}) => ({
  state: 'done', can_sync: true, in_storage: 120, found: 100, new: 15, changed: 5, missing: 3,
  cameras: [{ camera: 'ridge', name: 'Ridge', property: 'West Fork' }, { camera: 'old', name: 'Old one', property: 'West Fork' }, { camera: 'card', name: 'Card', sd_card: true }],
  folders: [{ folder: 'ridge', name: 'ridge', camera: 'ridge', files: 80, found: 70, new: 10, changed: 0, cameras: { ridge: 70 } }, { folder: 'creek_bottom', name: 'creek_bottom', camera: 'creek_bottom', files: 40, found: 30, new: 5, changed: 5, cameras: { old: 30 } }],
  ...o,
});
describe('Sync photos with storage', () => {
  test.each(JUNK)('junk %j: idle, nothing to sync', (raw) => {
    expect(normalizeCheck(raw)).toMatchObject({ state: 'idle', canSync: false, folders: [], cameras: [], missing: 0 });
  });
  test('what Sync now would do follows the picks; an SD card camera is never removed', () => {
    const c = normalizeCheck(check());
    const picks = firstPicks(c);
    expect(picks).toEqual({ ridge: 'ridge', creek_bottom: NEWCAM });
    expect(folderChoices(c, c.folders[1])[0]).toEqual({ value: NEWCAM, label: 'New camera “Creek Bottom”' });
    expect(folderChoices(c, c.folders[0]).some((o) => o.value === NEWCAM)).toBe(false);
    const e = syncEffects(c, picks);
    expect(e).toEqual({ removed: 3, queued: 20, moved: 30, added: ['Creek Bottom'], gone: ['Old one'] });
    expect(effectLines(e)).toHaveLength(5);
    expect(syncEffects(c, { ...picks, creek_bottom: 'old' })).toMatchObject({ moved: 0, added: [], gone: [] });
    expect(effectLines({ removed: 0, queued: 0, moved: 0, added: [], gone: [] })).toEqual([]);
    expect(effectLines({ removed: 1, queued: 1, moved: 1, added: [], gone: [] }).join(' ')).toMatch(/1 photo that is .* 1 new or changed photo is .* 1 photo moves/);
  });
  test('the last result in one line; removing everything needs a deliberate yes', () => {
    expect(lastLine(normalizeCheck({ state: 'synced', sync: { removed: 2, queued: 3, moved: 1, cameras_removed: ['x'] } }))).toBe('Synced: 2 removed, 3 added to be checked for animals, 1 moved to another camera, 1 camera with no photos left removed.');
    expect(lastLine(normalizeCheck({ state: 'failed', error: 'the storage is offline' }))).toBe('Couldn’t finish: the storage is offline. Nothing was changed.');
    expect(lastLine(normalizeCheck({ state: 'cancelled' }))).toMatch(/Nothing was changed/);
    expect(removesAll(normalizeCheck(check({ found: 0, changed: 0 })))).toBe(true);
    expect(removesAll(normalizeCheck(check()))).toBe(false);
  });
  test('the screen: check, pick, and a sync that removes photos asks first', async () => {
    let state: any = { state: 'idle' };
    answer = (c) => {
      if (c.method === 'POST' && c.path.endsWith('/photos/check')) state = check();
      if (c.path.endsWith('/photos/sync')) state = { state: 'synced', sync: { removed: 3, queued: 20, moved: 0, cameras_removed: [] } };
      return { body: state };
    };
    const w = mount(SyncPage);
    await flushPromises();
    expect(w.get('[data-test=sync-check]').text()).toBe('Check my storage');
    await w.get('[data-test=sync-check]').trigger('click');
    await flushPromises();
    expect(w.findAll('[data-test=sync-fact]').map((x) => x.text())).toContain('New15');
    expect(w.findAll('[data-test=sync-folder]')).toHaveLength(2);
    expect(w.get('[data-test=sync-effects]').text()).toMatch(/New cameras: Creek Bottom/);
    await w.get('[data-test=sync-go]').trigger('click');
    expect(of('POST', '/photos/sync')).toHaveLength(0);
    expect(w.get('[data-test=sync-ask]').text()).toMatch(/Your storage isn’t changed/);
    await w.get('[data-test=sync-no]').trigger('click');
    await w.get('[data-test=sync-go]').trigger('click');
    await w.get('[data-test=sync-yes]').trigger('click');
    await flushPromises();
    expect(of('POST', '/photos/sync')[0].body).toEqual({ cameras: { ridge: 'ridge', creek_bottom: NEWCAM }, remove_all: false });
    expect(w.get('[data-test=sync-last]').text()).toMatch(/^Synced: 3 removed/);
    w.unmount();
  });
  test('a storage with none of the server’s photos: Sync now is off until the switch is on; an old check can’t sync', async () => {
    answer = () => ({ body: check({ found: 0, changed: 0, missing: 100 }) });
    const w = mount(SyncPage);
    await flushPromises();
    expect(w.get('[data-test=sync-go]').attributes('disabled')).toBeDefined();
    await w.get('[data-test=sync-all]').trigger('click');
    expect(w.get('[data-test=sync-go]').attributes('disabled')).toBeUndefined();
    w.unmount();
    answer = () => ({ body: check({ can_sync: false }) });
    const o = mount(SyncPage);
    await flushPromises();
    expect(o.get('[data-test=sync-old]').text()).toMatch(/Check again/);
    expect(o.find('[data-test=sync-go]').exists()).toBe(false);
    o.unmount();
  });
  test('more than one place for photos: the screen asks which to check, the default first; junk lists ask nothing', async () => {
    const stores = [
      { id: 1, name: 'Photos folder', where: 'This server', default: false, enabled: true, state: 'ok', spec: 'local:/srv/photos' },
      { id: 2, name: 'Old drive', enabled: false, spec: 'rclone:nas:old' },
      { id: 3, name: 'Home NAS', default: true, enabled: true, state: 'ok', spec: 'rclone:nas:cams' },
    ];
    answer = (c) => (c.path.endsWith('/sources') ? { body: { storages: stores } } : { body: c.method === 'POST' ? check({ storage: 1 }) : { state: 'idle' } });
    const w = mount(SyncPage);
    await flushPromises();
    const sel = w.get('[data-test=sync-place]');
    expect(sel.findAll('option')).toHaveLength(2);
    expect((sel.element as HTMLSelectElement).value).toBe('3');
    expect(sel.findAll('option')[0].text()).toContain('(uploads go here)');
    await sel.setValue('1');
    answer = (c) => (c.path.endsWith('/sources') ? { body: { storages: stores } } : { body: check({ storage: 1 }) });
    await w.get('[data-test=sync-check]').trigger('click');
    await flushPromises();
    expect(of('POST', '/photos/check')[0].body).toEqual({ storage: 1 });
    expect(w.get('[data-test=sync-checked]').text()).toMatch(/^Checked: /);
    expect(w.get('[data-test=sync-checked]').text()).not.toContain('/srv');
    w.unmount();

    for (const body of [{ storages: [stores[0]] }, { storages: 'junk' }, null]) {
      calls = [];
      answer = (c) => (c.path.endsWith('/sources') ? { body } : { body: { state: 'idle' } });
      const one = mount(SyncPage);
      await flushPromises();
      expect(one.find('[data-test=sync-place]').exists()).toBe(false);
      await one.get('[data-test=sync-check]').trigger('click');
      await flushPromises();
      expect(of('POST', '/photos/check')[0].body).toEqual({});
      one.unmount();
    }
    calls = [];
    answer = (c) => (c.path.endsWith('/sources') ? { status: 500, body: { detail: 'down' } } : { body: { state: 'idle' } });
    const none = mount(SyncPage);
    await flushPromises();
    expect(none.find('[data-test=sync-place]').exists()).toBe(false);
    expect(none.get('[data-test=sync-check]').text()).toBe('Check my storage');
    none.unmount();
  });
  test('the lists of files open in place; unchecking small pictures tells the server not to make them', async () => {
    answer = () => ({ body: check({ missing_paths: ['ridge/IMG_1.JPG', 7, '', 'ridge/IMG_2.JPG'], changed_paths: 'junk' }) });
    const w = mount(SyncPage);
    await flushPromises();
    expect(w.find('[data-test=sync-list-changed]').exists()).toBe(false);
    expect(w.find('[data-test=sync-paths]').exists()).toBe(false);
    await w.get('[data-test=sync-list-missing]').trigger('click');
    expect(w.get('[data-test=sync-paths]').findAll('li').map((x) => x.text())).toEqual(['ridge/IMG_1.JPG', 'ridge/IMG_2.JPG']);
    expect(w.text()).toContain('The first 2 are listed.');
    await w.get('[data-test=sync-list-missing]').trigger('click');
    expect(w.find('[data-test=sync-paths]').exists()).toBe(false);
    await w.get('[data-test=sync-check]').trigger('click');
    await flushPromises();
    expect((w.get('[data-test=sync-thumbs]').element as HTMLInputElement).checked).toBe(true);
    await w.get('[data-test=sync-thumbs]').setValue(false);
    expect((w.get('[data-test=sync-thumbs]').element as HTMLInputElement).checked).toBe(false);
    await w.get('[data-test=sync-check]').trigger('click');
    await flushPromises();
    expect(of('POST', '/photos/check').map((c) => c.body)).toEqual([{}, { prebuild: false }]);
    w.unmount();
  });
});

const teach = (o: object = {}) => ({ counts: { buck: 12, doe: 31, fawn: 0, skip: 4, turkey: 2 }, recommend_per_class: 30, good_per_class: 100, min_per_class: 5, ready: false, good: false, can_train: true, head: 'starter', classes: ['buck', 'doe', 'fawn', 'deer', 'none', 'turkey', 'coyote', 'Bad Key!'], species_off: ['coyote'], embedded: 500, to_embed: 0, model: 'BioCLIP 2', trained: null, ...o });
const crop = (id: number) => ({ det_id: id, guess: 'doe', guess_prob: 0.62, camera: 'Ridge', ts: '2026-11-03T06:41:00', label: null });
describe('Teach', () => {
  beforeEach(() => void vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:made-up'));
  afterEach(() => void vi.restoreAllMocks());
  /** The picture on screen has loaded (nothing is painted in tests). */
  const see = async (w: VueWrapper) => {
    await w.get('[data-test=teach-crop]').trigger('load');
    await flushPromises();
  };
  const asked = () => calls.filter((c) => c.path.includes('/teach/crop/')).map((c) => Number(/crop\/(\d+)/.exec(c.path)![1]));
  test.each(JUNK)('junk %j: nothing to show, no crash', (raw) => {
    expect(normalizeTeach(raw)?.species ?? []).toEqual([]);
    expect(normalizeCrops(raw)).toEqual([]);
  });
  test('crops are cleaned: no id, a repeat, a junk guess', () => {
    expect(normalizeCrops({ crops: [crop(1), crop(1), { det_id: 'x' }, { det_id: 2, guess_prob: 7, ts: 'yesterday', label: 'DROP TABLE' }] })).toEqual([
      { id: 1, guess: 'doe', sure: 62, camera: 'Ridge', ts: '2026-11-03T06:41', label: '', photo: 0 },
      { id: 2, guess: '', sure: null, camera: '', ts: '', label: '', photo: 0 },
    ]);
  });
  test('the advice, the other animals and where species come from', () => {
    const t = normalizeTeach(teach())!;
    expect(t.species).toEqual(['turkey']);
    expect(advice(t)).toMatch(/Train when you have 30 bucks and 30 does/);
    expect(otherCounts(t)).toBe('Turkey 2');
    expect(headLine(t)).toBe('Species now come from the built-in species list (BioCLIP 2).');
    const taught = normalizeTeach(teach({ head: 'custom+trained', trained: { trained_at: '2026-11-01T10:00:00', n: 61, summary: 'ok' }, ready: true }))!;
    expect(headLine(taught)).toBe('Species now come from your own species model, plus what you taught it on 2026-11-01 10:00 (61 labels).');
    expect(advice(taught)).toMatch(/Enough to train/);
  });
  test('the screen: a tap saves and shows the next animal; Undo takes it back; Train says so', async () => {
    let n = 0;
    answer = (c) => {
      if (c.path.includes('/teach/next')) return { body: { crops: n++ ? [] : [crop(1), crop(2)] } };
      if (c.path.endsWith('/teach/train')) return { body: { ...teach({ reclassify_pending: false }), result: { summary: 'ok' } } };
      return { body: teach() };
    };
    const w = mount(TeachPage);
    await flushPromises();
    expect(w.get('[data-test=teach-count-doe]').text()).toMatch(/31$/);
    expect(asked()[0]).toBe(1);
    await see(w);
    expect(w.get('[data-test=teach-guess]').text()).toMatch(/Its guess: Doe \(62%\) · Ridge/);
    await w.get('[data-test=teach-buck]').trigger('click');
    await flushPromises();
    expect(of('POST', '/teach/label')[0].body).toEqual({ det_id: 1, label: 'buck' });
    expect(asked()).toContain(2);
    await see(w);
    await w.get('[data-test=teach-undo]').trigger('click');
    await flushPromises();
    expect(of('DELETE', '/teach/label/1')).toHaveLength(1);
    await see(w);
    await w.get('[data-test=teach-doe]').trigger('click');
    await flushPromises();
    expect(of('POST', '/teach/label')[1].body).toEqual({ det_id: 1, label: 'doe' }); // back on the first one
    await w.get('[data-test=teach-train]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=teach-train-note]').text()).toMatch(/^Trained/);
    w.unmount();
  });
  test('a label that isn’t saved stays on the same animal and says why; nothing left says so', async () => {
    answer = (c) => (c.path.includes('/teach/next') ? { body: { crops: [crop(5)] } } : c.method === 'POST' ? { status: 500, body: {} } : { body: teach() });
    const w = mount(TeachPage);
    await flushPromises();
    await see(w);
    await w.get('[data-test=teach-doe]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=teach-note]').text()).toMatch(/^Not saved/);
    expect(w.find('[data-test=teach-crop]').exists()).toBe(true);
    expect(asked()).toEqual([5]);
    w.unmount();
    answer = (c) => (c.path.includes('/teach/next') ? { body: 'junk' } : { body: teach({ can_train: false }) });
    const e = mount(TeachPage);
    await flushPromises();
    expect(e.get('[data-test=teach-none]').text()).toMatch(/Nothing left to label/);
    expect(e.get('[data-test=teach-train]').attributes('disabled')).toBeDefined();
    e.unmount();
  });
  test('no models: named, with a button to get them', async () => {
    answer = () => ({ status: 409, body: { detail: 'install the detector and embedder first' } });
    const w = mount(TeachPage);
    await flushPromises();
    expect(w.get('[data-test=teach-nomodels]').text()).toMatch(/aren’t installed/);
    await w.get('[data-test=teach-models]').trigger('click');
    expect(push).toHaveBeenCalledWith('/settings/models');
  });
});

describe('Bring in results', () => {
  const pv = { photos_in_file: 900, match: 400, already: 100, different: 2, not_processed: 5, unseen: 50, path_change: { kind: 'add', folder: 'cams' }, cameras_to_add: [{ id: 'x', name: 'Bottom' }], properties_to_add: ['Lease'], camera_locations_to_fill: ['ridge'] };
  test.each(JUNK)('junk %j: idle, nothing checked', (raw) => {
    expect(normalizeMerge(raw)).toMatchObject({ state: 'idle', id: '', preview: null, summary: null });
  });
  test('the preview and the result in plain words; a refused file says why', () => {
    const j = normalizeMerge({ state: 'idle', id: 'abcdef0123456789', preview: pv });
    expect(previewHead(j.preview!)).toBe('400 photos match');
    expect(previewLines(j.preview!)).toHaveLength(8);
    expect(normalizeMerge({ state: 'idle', id: '../etc', preview: pv }).preview).toBeNull();
    expect(doneLine(normalizeMerge({ state: 'done', summary: { merged: 1, duplicates: 2, cameras_added: ['Bottom'], needs_models: 3 } }))).toMatch(/^Done: 1 photo got their results \(and 2 duplicates\)\. Cameras added: Bottom\. 3 photos need/);
    expect(checkProblem(400, { password: 'needed' })).toMatch(/protected with a password/);
    expect(checkProblem(400, { password: 'wrong' })).toMatch(/isn’t right/);
    expect(checkProblem(500, 'x')).toMatch(/HTTP 500.*Nothing on this server was changed/);
  });
  test('the screen: no file never uploads; a checked file shows what comes in; Bring in sends its id', async () => {
    answer = (c) => (c.path.endsWith('/merge/check') ? { body: { state: 'idle', id: 'abcdef0123456789', preview: pv } } : c.path.endsWith('/merge/apply') ? { body: { state: 'done', summary: { merged: 400 } } } : { body: { state: 'idle' } });
    const w = mount(MergePage);
    await flushPromises();
    await w.get('[data-test=merge-check]').trigger('click');
    expect(w.get('[data-test=merge-problem]').text()).toMatch(/Choose the backup file/);
    expect(of('POST', '/merge/check')).toHaveLength(0);
    const el = w.get('[data-test=merge-file]');
    Object.defineProperty(el.element, 'files', { value: [new File(['abc'], 'b.enc')], configurable: true });
    await el.trigger('change');
    await w.get('[data-test=merge-check]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=merge-preview]').text()).toMatch(/400 photos match/);
    await w.get('[data-test=merge-unseen]').trigger('click');
    await w.get('[data-test=merge-bring]').trigger('click');
    await flushPromises();
    expect(of('POST', '/merge/apply')[0].body).toEqual({ id: 'abcdef0123456789', add_unseen: true });
    expect(w.get('[data-test=merge-done]').text()).toMatch(/^Done: 400 photos/);
    w.unmount();
  });
  test('the client says a wrong password in plain words and sends it only in a header', async () => {
    const sent: any[] = [];
    const api = createMergeClient('http://shell.test', undefined, (async (url: string, init: RequestInit) => {
      sent.push({ url, headers: init.headers });
      return new Response(JSON.stringify({ password: 'wrong' }), { status: 400 });
    }) as any);
    await expect(api.check(new Blob(['x']), 'made-up pass')).rejects.toThrow(/isn’t right/);
    expect(sent[0].url).not.toContain('made-up');
    expect(sent[0].headers['X-Backup-Password']).toBe(btoa('made-up pass'));
  });
});

describe('How it works, the side menu, camera facing and the feeder', () => {
  test('the visit gap is read only when it is a sane number', () => {
    expect(visitGap({ visit_gap_minutes: 10 })).toBe(10);
    for (const junk of [null, 'x', {}, { visit_gap_minutes: '10' }, { visit_gap_minutes: 0 }, { visit_gap_minutes: 999 }]) expect(visitGap(junk)).toBeNull();
  });
  test('the page keeps the legal notes and says the gap without a number when it can’t be read', async () => {
    answer = () => ({ status: 500, body: {} });
    const w = mount(MethodPage);
    await flushPromises();
    expect(w.get('[data-test=method-gap]').text()).toMatch(/a few minutes apart/);
    expect(w.get('[data-test=method-legal]').text()).toMatch(/Check your state’s regulations/);
    expect(w.text()).toMatch(/Open-Meteo/);
  });
  test('the side menu marks the main screen a deeper one belongs to', () => {
    expect(tabOf('/forecast')).toBe('/forecast');
    expect(tabOf('/forecast/upload')).toBe('/forecast');
    expect(tabOf('/forecast/season/')).toBe('/forecast/season');
    expect(tabOf('/settings/sync')).toBe('/account');
    expect(tabOf('/teach')).toBe('/account');
  });
  test('facing and width: junk is not set; the lists keep a value set elsewhere; the patch sends only what changed', () => {
    const [c] = normalizeCameras([{ camera: 'ridge', name: 'Ridge', lat: 33.30001, lon: -108.45, facing: 137, fov: 500 }]);
    expect(c).toMatchObject({ facing: 137, fov: null, spot: { lat: 33.30001, lon: -108.45 } });
    expect(normalizeCameras([{ camera: 'x', facing: '90', fov: 1.5, lat: 0, lon: 0 }])[0]).toMatchObject({ facing: null, fov: null, spot: null });
    expect(withOwn(DIRECTIONS, 137).find((d) => d.value === 137)?.label).toBe('As set (137°)');
    expect(withOwn(DIRECTIONS, 90)).toHaveLength(8);
    const f = { name: 'Ridge', note: '', clock: 'local', propertyId: null, spot: '33.30001, -108.45', facing: 137, fov: null };
    expect(cameraPatch(c, f)).toEqual({ body: {} });
    expect(cameraPatch(c, { ...f, facing: 180, fov: 50, spot: '' })).toEqual({ body: { facing: 180, fov: 50, lat: null, lon: null } });
    expect(cameraPatch(c, { ...f, facing: null })).toEqual({ body: { facing: null } });
    expect(cameraPatch(c, { ...f, facing: 400 })).toHaveProperty('problem');
    expect(cameraPatch(c, { ...f, spot: 'north of the creek' })).toHaveProperty('problem');
    expect(facingWords(null, 50)).toBe('Facing not set');
    expect(facingWords(180, null)).toBe('Faces south');
    expect(facingWords(350, 360)).toBe('Faces north, sees all around');
    expect(cone(360, 10)).toMatch(/^M0,-10 A/);
    expect(cone(50, 44)).toMatch(/^M0,0 L-/);
  });
  test('the feeder: junk is off and empty; times are picked, never typed twice, 12 at most', () => {
    for (const junk of JUNK) expect(normalizeFeeder(junk)).toEqual({ enabled: false, since: '', times: [], seconds: null });
    expect(normalizeFeeder({ enabled: true, since: '2026-02-30x', times: ['17:00', '06:30', '25:00', 7, '06:30'], seconds: 601 })).toEqual({ enabled: true, since: '', times: ['06:30', '17:00'], seconds: null });
    expect(clockText('17:05')).toBe('5:05 PM');
    expect(clockText('00:00')).toBe('12:00 AM');
    expect(addFeedTime(['17:00'], '06:30')).toEqual({ times: ['06:30', '17:00'] });
    expect(addFeedTime(['17:00'], '17:00')).toHaveProperty('problem');
    expect(addFeedTime([], '')).toHaveProperty('problem');
    expect(addFeedTime(Array.from({ length: 12 }, (_, i) => `${String(i).padStart(2, '0')}:00`), '23:30')).toHaveProperty('problem');
    expect(feederLine({ enabled: true, since: '', times: ['06:30', '17:00'], seconds: 6 })).toBe('6:30 AM, 5:00 PM');
    expect(feederLine(null)).toBe('No feeder');
    expect(spinChoices(7).map((s) => s.value)).toContain(7);
    expect(spinChoices(1)[0].label).toBe('1 second');
  });
});

import StatusPage from '../../src/server/views/StatusPage.vue';
import PlacesPage from '../../src/server/views/PlacesPage.vue';

describe('Updates on Status', () => {
  const st = (o: object = {}) => ({ version: '0.1.43', update_check: false, cameras: [], ...o });
  test('the switch saves at once and goes back when the save fails; a new version shows with the way to update', async () => {
    let now: any = st();
    let fail = false;
    const puts: boolean[] = [];
    fake.status = () => now;
    fake.setCheck = (on) => {
      puts.push(on);
      if (fail) throw new Error('offline');
      now = st({ update_check: on, update_available: true, latest_version: '0.1.44', checked_at: '2026-11-03T06:00:00', release_url: 'https://evil.example.com/x' });
      return {};
    };
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    const w = mount(StatusPage);
    await flushPromises();
    expect(w.find('[data-test=status-update-out]').exists()).toBe(false);
    await w.get('[data-test=status-update-check]').trigger('click');
    await flushPromises();
    expect(puts).toEqual([true]);
    expect(w.get('[data-test=status-update-out]').text()).toBe('Version 0.1.44 is out (you have 0.1.43).');
    const opened = vi.spyOn(window, 'open').mockImplementation(() => null);
    await w.get('[data-test=status-update-notes]').trigger('click');
    expect(opened.mock.calls[0][0]).toBe('https://github.com/ilikehamradio/CheapHunterForecast/releases');
    fail = true;
    await w.get('[data-test=status-update-check]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test=status-update-error]').text()).toMatch(/^Not saved/);
    expect(w.find('[data-test=status-update-out]').exists()).toBe(true);
    w.unmount();
    vi.useRealTimers();
    opened.mockRestore();
  });
  test('an older server without the setting shows no switch, only the way to update', async () => {
    fake.status = () => ({ version: '0.1.20', cameras: [] });
    const w = mount(StatusPage);
    await flushPromises();
    expect(w.find('[data-test=status-update-check]').exists()).toBe(false);
    expect(w.find('[data-test=status-update-howto]').exists()).toBe(true);
    await w.get('[data-test=status-update-howto]').trigger('click');
    expect(push).toHaveBeenCalledWith('/howto/update-the-server');
    w.unmount();
  });
});

describe('Cameras: where it is, which way it faces, the feeder', () => {
  const cams = [{ camera: 'ridge', name: 'Ridge', note: '', clock: 'local', property_id: 1, lat: null, lon: null, facing: null, fov: null }];
  beforeEach(() => {
    answer = (c) => {
      if (c.path.endsWith('/api/v1/properties')) return { body: [{ property_id: 1, name: 'West Fork', note: '', lat: 33.3, lon: -108.45, cameras: 1 }] };
      if (c.method === 'GET' && c.path.endsWith('/api/v1/cameras')) return { body: cams };
      if (c.method === 'PATCH') return { body: { ...cams[0], ...c.body } };
      if (c.path.endsWith('/api/v1/refills')) return { body: [] };
      if (c.path.includes('/api/v1/feeder')) return { body: c.method === 'PUT' ? c.body : { enabled: false, since: null, times: [], seconds: null } };
      return undefined;
    };
  });
  test('facing and width are picked from lists and the compass turns; only what changed is sent', async () => {
    const w = mount(PlacesPage);
    await flushPromises();
    await w.get('[data-test=cam-ridge]').trigger('click');
    expect(w.find('[data-test=compass-cone]').exists()).toBe(false);
    expect(w.get('[data-test=cam-facing-words]').text()).toMatch(/^Facing not set/);
    await w.get('[data-test=cam-facing]').setValue('90');
    await w.get('[data-test=cam-fov]').setValue('60');
    expect(w.get('[data-test=compass-cone]').attributes('transform')).toBe('rotate(90)');
    await w.get('[data-test=cam-spot]').setValue('north of the creek');
    await w.get('[data-test=cam-form-ridge]').trigger('submit');
    expect(w.get('[data-test=form-problem]').text()).toMatch(/isn’t two numbers/);
    expect(of('PATCH', '/cameras/ridge')).toHaveLength(0);
    await w.get('[data-test=cam-spot]').setValue('33.30012, -108.45021');
    await w.get('[data-test=cam-form-ridge]').trigger('submit');
    await flushPromises();
    expect(of('PATCH', '/cameras/ridge')[0].body).toEqual({ lat: 33.30012, lon: -108.45021, facing: 90, fov: 60 });
    w.unmount();
  });
  test('the feeder: a time left in the picker is kept on Save; the baiting note stays', async () => {
    const w = mount(PlacesPage);
    await flushPromises();
    expect(w.get('[data-test=feeder-1]').text()).toMatch(/No feeder/);
    await w.get('[data-test=feeder-1]').trigger('click');
    expect(w.get('[data-test=feeder-form-1]').text()).toMatch(/check your state’s baiting rules/);
    await w.get('[data-test=feeder-on]').trigger('click');
    await w.get('[data-test=feeder-time]').setValue('17:00');
    await w.get('[data-test=feeder-add]').trigger('click');
    await w.get('[data-test=feeder-time]').setValue('06:30');
    await w.get('[data-test=feeder-form-1]').trigger('submit');
    await flushPromises();
    expect(of('PUT', '/api/v1/feeder?property=1')[0].body).toEqual({ enabled: true, since: null, times: ['06:30', '17:00'], seconds: null });
    expect(w.get('[data-test=feeder-1]').text()).toMatch(/6:30 AM, 5:00 PM/);
    w.unmount();
  });
});
