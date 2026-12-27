// The server shell's Species model and re-check screen against a fake server (fetch faked; the model file is made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => nav }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { BELOW, belowLabel, estimateLine, MAX_MODEL_BYTES, minutes, modelFileProblem, normalizeChanges, normalizeLabels, normalizeRecheck, runLine, SPECIES_ROUTES } from '../../src/server/species';
import ModelsPage from '../../src/server/views/ModelsPage.vue';
import SpeciesModelPage from '../../src/server/views/SpeciesModelPage.vue';

type Call = { method: string; path: string; query: string; body: any; type: string };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | undefined;
const MODELS = { files: [], labels: { head: 'starter', own_model: false, classified: true, other_model: { photos: 0 } } };
const RECHECK = {
  job: { done: 30, total: 120, photos_total: 100, changed: 4, minutes_left: 12, embed: true, phase: 'older', paused: false },
  notice: { name: 'BioCLIP 2', from_name: 'BioCLIP' },
  below: 0.6,
  runs: [{ job: 'run-1', at: '2026-01-02T03:04:05', boxes: 7, photos: 5, undone: false }, { job: 'run-0', at: '2026-01-01T00:00:00', boxes: 0, photos: 0 }],
};

beforeEach(() => {
  calls = [];
  answer = () => undefined;
  nav.push.mockClear();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url, 'http://shell.test');
      const headers = (init.headers ?? {}) as Record<string, string>;
      let body: any = init.body;
      if (typeof body === 'string') body = JSON.parse(body);
      const c = { method: init.method ?? 'GET', path: u.pathname, query: u.search, body, type: headers['Content-Type'] ?? '' };
      calls.push(c);
      const a = answer(c);
      let out: unknown = a?.body;
      if (!a) {
        if (c.path.endsWith('/admin/models') || c.path.endsWith('/models/relabel') || c.path.endsWith('/models/classifier')) out = MODELS;
        else if (c.path.endsWith('/api/v1/recheck')) out = RECHECK;
        else if (c.path.endsWith('/estimate')) out = { boxes: 40, photos: 31, minutes: 3 };
        else if (c.path.endsWith('/changes')) out = { total: 9, items: [{ det_id: 11, old: 'raccoon', old_prob: 0.41, new: 'opossum', new_prob: 0.9 }, { det_id: 'x' }, { det_id: 12, old: 'doe', new: 'buck', owner: true }] };
        else if (c.path.endsWith('/undo')) out = { photos: 5 };
        else out = { ok: true };
      }
      return new Response(JSON.stringify(out ?? {}), { status: a?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const of = (method: string, tail: string) => calls.filter((c) => c.method === method && c.path.endsWith(tail));
const JUNK = [undefined, null, 'x', 4, [], {}, { labels: 7, job: 'x', notice: [], runs: 'no', below: 'x', items: [null, 3] }];
const page = async () => {
  const w = mount(SpeciesModelPage);
  await flushPromises();
  return w;
};
const t = (w: Awaited<ReturnType<typeof page>>, name: string) => w.get(`[data-test="${name}"]`);

describe('the pure parts', () => {
  test.each(JUNK)('junk answers %j: nothing shown, no crash', (raw) => {
    expect(normalizeLabels(raw)).toEqual({ inUse: 'The built-in species list', idle: '', relabeling: false, otherPhotos: 0 });
    expect(normalizeRecheck(raw)).toMatchObject({ notice: null, below: 60, runs: [] });
    expect(normalizeChanges(raw)).toEqual({ items: [], total: 0 });
    expect(estimateLine(raw)).toBe('No photos left to check at this setting.');
  });
  test('what is in use, a file that is not, and photos from another model', () => {
    expect(normalizeLabels({ labels: { head: 'custom+trained', own_model: true } }).inUse).toBe('Your own model, plus what you taught it in Teach');
    const idle = normalizeLabels({ labels: { head: 'starter', own_model: true, own_model_error: 'wrong size' } });
    expect(idle.inUse).toBe('The built-in species list');
    expect(idle.idle).toContain('it couldn’t be loaded: wrong size');
    expect(normalizeLabels({ labels: { classified: true, other_model: { photos: 12 } } }).otherPhotos).toBe(12);
    expect(normalizeLabels({ labels: { classified: true, relabel_chosen: true, other_model: { photos: 12 } } }).otherPhotos).toBe(0);
    expect(normalizeLabels({ labels: { classified: false, other_model: { photos: 12 } } }).otherPhotos).toBe(0);
  });
  test('a chosen file: wrong kind, empty and too large are refused before anything is sent', () => {
    expect([modelFileProblem(null), modelFileProblem({ name: 'cat.jpg', size: 9 }), modelFileProblem({ name: 'classifier.json', size: 0 }), modelFileProblem({ name: 'classifier.json', size: MAX_MODEL_BYTES + 1 })].every(Boolean)).toBe(true);
    expect(modelFileProblem({ name: 'Classifier.JSON', size: 90000 })).toBe('');
  });
  test('the re-check: percent, the line, the nearest threshold, runs with nothing changed dropped', () => {
    const r = normalizeRecheck(RECHECK);
    expect(r.job).toEqual({ title: 'Checking older photos with the new model…', percent: 25, line: '30 of 120 animals in 100 photos · 4 changed so far · about 12 minutes left', paused: false, expert: true });
    expect(r.runs.map((x) => x.job)).toEqual(['run-1']);
    expect(runLine(r.runs[0])).toBe('7 animals in 5 photos got a new label');
    expect(normalizeRecheck({ below: 0.63 }).below).toBe(60);
    expect(normalizeRecheck({ below: 7 }).below).toBe(60);
    expect(normalizeRecheck({ job: { done: 900, total: 10, paused: true } }).job).toMatchObject({ percent: 100, title: 'Paused: Checking your photos again' });
    expect(normalizeRecheck({ runs: [{ job: '../x y', boxes: 3 }] }).runs).toEqual([]);
    expect([minutes(1), minutes(45), minutes(120), minutes(-3), minutes('x')]).toEqual(['a minute or two', 'about 45 minutes', 'about 2 hours', '', '']);
    expect([belowLabel(100), belowLabel(60), BELOW.length]).toEqual(['Every photo', 'Less than 60% sure', 7]);
    expect(estimateLine({ boxes: 1, photos: 1, minutes: 1 })).toBe('This would read 1 photo (1 animal), a minute or two on a typical home server.');
  });
  test('changes: rows without an id are dropped, unknown names are never shown raw', () => {
    const c = normalizeChanges({ total: 2, items: [{ det_id: 5, old: '<b>', new: 'feral_cat', new_prob: 2 }, { det_id: -1 }] });
    expect(c).toEqual({ items: [{ det: 5, was: '?', now: 'Feral cat', note: '' }], total: 2 });
    expect(new Set(SPECIES_ROUTES).size).toBe(SPECIES_ROUTES.length);
  });
});

describe('Species model and re-check', () => {
  test('Detection models opens it in the new pages (no link to the old ones)', async () => {
    const w = mount(ModelsPage);
    await flushPromises();
    await w.get('[data-test="models-species"]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/settings/models/species');
    expect(w.html()).not.toContain('usual page');
  });
  test('shows what is in use, the notice, the progress, the estimate and the runs', async () => {
    const w = await page();
    expect(t(w, 'species-inuse').text()).toContain('The built-in species list');
    expect(t(w, 'recheck-notice').text()).toContain('BioCLIP 2');
    expect(t(w, 'recheck-job').text()).toContain('25%');
    expect(t(w, 'recheck-estimate').text()).toBe('This would read 31 photos (40 animals), about 3 minutes on a typical home server.');
    expect(of('GET', '/estimate')[0].query).toBe('?below=0.6');
    expect(w.findAll('[data-test="recheck-run"]')).toHaveLength(1);
    expect(w.find('[data-test="species-other"]').exists()).toBe(false);
  });
  test('Pause, the threshold and “OK, got it” each save at once', async () => {
    const w = await page();
    await t(w, 'recheck-pause').trigger('click');
    await flushPromises();
    expect(of('POST', '/recheck/pause')).toHaveLength(1);
    expect(t(w, 'recheck-use').attributes('disabled')).toBeDefined();
    await t(w, 'recheck-below').setValue('80');
    await flushPromises();
    expect(of('GET', '/estimate').at(-1)!.query).toBe('?below=0.8');
    await t(w, 'recheck-use').trigger('click');
    await flushPromises();
    expect(of('PUT', '/admin/settings')[0].body).toEqual({ recheck_below: 0.8 });
    await t(w, 'recheck-dismiss').trigger('click');
    await flushPromises();
    expect(of('POST', '/notice/dismiss')).toHaveLength(1);
  });
  test('what changed: the list opens and closes; Undo asks first', async () => {
    const w = await page();
    await t(w, 'recheck-show').trigger('click');
    await flushPromises();
    const list = t(w, 'recheck-changes');
    expect(list.findAll('li')).toHaveLength(2);
    expect(list.text()).toContain('Raccoon (41% sure) → Opossum (90% sure)');
    expect(list.text()).toContain('You fixed it since');
    expect(list.find('img').attributes('src')).toMatch(/\/web\/api\/teach\/crop\/11\?view=small$/);
    // the small picture opens the whole photo
    const pics = list.findAll('button[data-test="recheck-photo"]');
    expect(pics).toHaveLength(2);
    expect(pics[0].attributes('aria-label')).toBe('See the whole photo: Raccoon (41% sure) to Opossum (90% sure)');
    await pics[0].trigger('click');
    expect(document.querySelector('.hz-viewer img')!.getAttribute('src')).toMatch(/crop\/11\?view=small$/);
    (document.querySelector('.hz-viewer .hz-x') as HTMLElement).click();
    expect(document.querySelector('.hz-viewer')).toBeNull();
    expect(w.text()).toContain('Showing the newest 2 of 9.');
    await t(w, 'recheck-undo').trigger('click');
    expect(of('POST', '/recheck/undo')).toHaveLength(0);
    await t(w, 'recheck-undo-yes').trigger('click');
    await flushPromises();
    expect(of('POST', '/recheck/undo')[0].body).toEqual({ job: 'run-1' });
    expect(t(w, 'species-note').text()).toBe('Put back the labels in 5 photos.');
  });
  test('your own model: a wrong file is refused here; a good one is sent as it is; the server’s refusal is said', async () => {
    const w = await page();
    const input = t(w, 'species-file');
    const pick = async (f: File) => {
      Object.defineProperty(input.element, 'files', { value: [f], configurable: true });
      await input.trigger('change');
      await flushPromises();
    };
    await pick(new File(['x'], 'photo.jpg'));
    expect(t(w, 'species-problem').text()).toContain('isn’t a species model');
    expect(of('POST', '/models/classifier')).toHaveLength(0);
    answer = (c) => (c.path.endsWith('/models/classifier') ? { status: 400, body: { detail: 'this model has 3 numbers per class, the server needs 5' } } : undefined);
    const file = new File(['{"classes":["a"],"coef":[[1]],"intercept":[0]}'], 'classifier.json');
    await pick(file);
    expect(of('POST', '/models/classifier')[0]).toMatchObject({ type: 'application/json', body: file });
    expect(t(w, 'species-problem').text()).toBe('Not installed: this model has 3 numbers per class, the server needs 5.');
    answer = () => undefined;
    await pick(file);
    expect(t(w, 'species-note').text()).toContain('Installed your species model');
    expect(w.html()).not.toContain('coef');
  });
  test('photos from another model: Relabel asks first', async () => {
    answer = (c) => (c.path.endsWith('/admin/models') ? { body: { files: [], labels: { head: 'starter', classified: true, other_model: { photos: 1 } } } } : undefined);
    const w = await page();
    expect(t(w, 'species-other').text()).toContain('1 photo was labeled');
    await t(w, 'species-relabel').trigger('click');
    expect(of('POST', '/models/relabel')).toHaveLength(0);
    await t(w, 'species-relabel-yes').trigger('click');
    await flushPromises();
    expect(of('POST', '/models/relabel')).toHaveLength(1);
  });
  test('nothing running, a server without the re-check, and a server that is down', async () => {
    answer = (c) => (c.path.endsWith('/api/v1/recheck') ? { body: {} } : undefined);
    expect(t(await page(), 'recheck-none').text()).toContain('No photos are being checked again');
    answer = (c) => (c.path.endsWith('/api/v1/recheck') ? { status: 404, body: {} } : undefined);
    const w = await page();
    expect(w.find('[data-test="species-inuse"]').exists()).toBe(true);
    expect(w.find('[data-test="recheck-none"]').exists()).toBe(false);
    answer = () => ({ status: 500, body: {} });
    expect(t(await page(), 'species-error').text()).not.toBe('');
  });
  test.each(JUNK)('junk from every route (%j): the screen opens and never crashes', async (raw) => {
    answer = () => ({ body: raw });
    const w = await page();
    expect(w.find('[data-test="species-error"]').exists() || w.find('[data-test="species-inuse"]').exists()).toBe(true);
  });
});
