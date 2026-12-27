// Cameras & properties in the server shell, the tools around a camera: the default camera, "Same spot as", Delete
// copies and the things that aren't animals, against a fake server (fetch faked; every name here is made up).
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn() }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/components/SameOffer.vue', () => ({
  default: defineComponent({ props: ['offer'], emits: ['close', 'clear'], setup: (p, { emit }) => () => h('button', { 'data-test': 'same-fake', onClick: () => emit('clear', p.offer.photos) }, `${p.offer.total} may show it`) }),
}));
const same = vi.hoisted(() => ({ clearSame: vi.fn(async (xs: unknown[]) => ({ batches: [7], photos: xs.length, error: null })), undoClear: vi.fn(async () => {}) }));
vi.mock('../../src/lib/sameThing', async (orig) => ({ ...(await orig<typeof import('../../src/lib/sameThing')>()), ...same }));

import { CAMTOOLS_ROUTES, normalizeCopies, normalizeCopyCounts, normalizeDeleted, normalizeNotices, normalizeThings, normalizeViews, normalizeWarning, plural, viewBody, viewOf } from '../../src/server/camtools';
import { cameraPatch, normalizeCameras } from '../../src/server/places';
import PlacesPage from '../../src/server/views/PlacesPage.vue';

type Call = { method: string; path: string; query: string; body: any };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | undefined;
const CAMS = [
  { camera: 'A', name: 'Water hole', note: '', clock: 'local', property_id: 1, default: true, view: 'hand' },
  { camera: 'B', name: 'Ridge', note: '', clock: 'local', property_id: 1, default: false, view: 'hand' },
  { camera: 'C', name: 'Creek', note: '', clock: 'local', property_id: 1, default: false, view: 'auto' },
];
const VIEWS = { groups: [{ cameras: ['A', 'B'], names: ['Water hole', 'Ridge'], how: 'hand', text: 'Water hole and Ridge watch the same spot' }, { cameras: ['C'], text: 'Creek' }], cameras: { A: { view: 'hand', group: 0, placed: true }, B: { view: 'hand', group: 0, placed: true }, C: { view: 'auto', group: 1, placed: false } } };
const WARNING = { version: 2, title: 'Read this first', points: ['The server will write to your storage.'], accept: 'I’ve read this' };
const COPIES = {
  total: 8, more: 1, waiting: [], warning: null as unknown,
  items: [1, 2, 3, 4, 5, 6].map((i) => ({ id: 100 + i, name: `IMG_${i} (1).JPG`, ts: '2026-11-02T06:10:00', kept: { id: 200 + i, name: `IMG_${i}.JPG` } })),
  stays: [{ path: 'A/odd.JPG', reason: 'The photo it copies is gone.' }],
  read_only: [],
};
const THINGS = { cameras: [{ camera: 'A', name: 'Water hole', objects: [{ object_id: 3, det_id: 31, since: '2026-11-01T06:00:00', last: '2026-11-09T06:00:00', marked: 1, left_out: 11, more: 2, night: true, ended_at: null }, { object_id: 4, det_id: null, marked: 1, left_out: 0, more: 0, ended_at: '2026-11-10' }] }] };

beforeEach(() => {
  calls = [];
  answer = () => undefined;
  for (const f of Object.values(same)) f.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url, 'http://shell.test');
      const c = { method: init.method ?? 'GET', path: u.pathname, query: u.search, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const p = c.path;
      const a: { status?: number; body?: unknown } = answer(c) ?? {
        body: p.endsWith('/properties') ? [{ property_id: 1, name: 'River farm', lat: 33.3, lon: -108.45, default: true, cameras: [], rut: {} }]
          : p.endsWith('/cameras') ? CAMS
          : p.endsWith('/refills') ? []
          : p.endsWith('/camera-views') || p.endsWith('/view') ? VIEWS
          : p.endsWith('/api/v1/status') ? { cameras: [{ camera: 'A', copies: 8, copies_deletable: true }, { camera: 'B', copies: 2, copies_deletable: false }, { camera: 'C', copies: 0 }] }
          : p.endsWith('/admin/copies') ? COPIES
          : p.endsWith('/copies/delete') ? { deleted: c.body.ids.slice(1), skipped: [{ id: c.body.ids[0], name: 'IMG (1).JPG', reason: 'It changed since it was listed.' }], problem: null }
          : p.endsWith('/api/v1/objects') ? THINGS
          : p.endsWith('/objects/offer') ? { total: 2, photos: [{ det_id: 9, photo_id: 8, object_id: 3, ts: '2026-11-03T06:00:00', sure: true }, { det_id: 10, photo_id: 11, object_id: 3, ts: '2026-11-04T06:00:00', sure: false }] }
          : p.includes('/cameras/') ? { ...CAMS.find((x) => p.endsWith(`/${x.camera}`)), ...c.body }
          : {},
      };
      return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
const of = (method: string, tail: string) => calls.filter((c) => c.method === method && c.path.endsWith(tail));
const JUNK = [undefined, null, 'x', 4, [], {}, { cameras: 'no', groups: 7, items: [null, {}], stays: 'x', read_only: [3], fixes_to_check: [], odd_times: 5 }];
const page = async () => {
  const w = mount(PlacesPage);
  await flushPromises();
  return w;
};

describe('the pure parts', () => {
  test.each(JUNK)('junk answers %j: nothing shown, no crash', (raw) => {
    expect(normalizeViews(raw)).toEqual({ cameras: {}, lines: [] });
    expect(normalizeCopyCounts(raw)).toEqual({});
    expect(normalizeCopies(raw)).toMatchObject({ items: [], more: 0, total: 0, stays: [], readOnly: [], warning: null });
    expect(normalizeDeleted(raw)).toEqual({ gone: 0, skipped: [], problem: '' });
    expect(normalizeThings(raw)).toEqual([]);
    expect(normalizeNotices(raw)).toEqual({ fixes: null, odd: '' });
    expect(normalizeWarning(raw)).toBeNull();
  });
  test('same spot: what a camera shows, and only a real change is sent, with cameras that exist', () => {
    const v = normalizeViews(VIEWS);
    expect(v.lines).toEqual(['Water hole and Ridge watch the same spot']);
    expect([viewOf(v, 'A'), viewOf(v, 'C'), viewOf(null, 'Z')]).toEqual([{ view: 'same', mates: ['B'] }, { view: 'auto', mates: [] }, { view: 'auto', mates: [] }]);
    const known = ['A', 'B', 'C'];
    expect(viewBody(v, 'A', { view: 'same', mates: ['B'] }, known)).toEqual({ body: null });
    expect(viewBody(v, 'A', { view: 'same', mates: ['C', 'B', 'B', 'A', 'gone'] }, known)).toEqual({ body: { view: 'same', with: ['B', 'C'] } });
    expect(viewBody(v, 'A', { view: 'own', mates: ['B'] }, known)).toEqual({ body: { view: 'own' } });
    expect(viewBody(v, 'C', { view: 'same', mates: [] }, known)).toHaveProperty('problem');
    expect(viewBody(v, 'C', { view: 'same', mates: ['gone'] }, known)).toHaveProperty('problem');
  });
  test('the default camera is sent only when it changed', () => {
    const [a, b] = normalizeCameras(CAMS).sort((x, y) => x.id.localeCompare(y.id));
    const f = { name: a.name, note: '', clock: 'local', propertyId: 1 };
    expect([a.isDefault, b.isDefault]).toEqual([true, false]);
    expect(cameraPatch(a, { ...f, isDefault: true })).toEqual({ body: {} });
    expect(cameraPatch(a, { ...f, isDefault: false })).toEqual({ body: { default: false } });
    expect(cameraPatch(b, { ...f, name: b.name, isDefault: true })).toEqual({ body: { default: true } });
    expect(normalizeCameras([{ camera: 'Z', default: 'yes' }])[0].isDefault).toBe(false);
  });
  test('copies, things and the notices are cleaned; counts read right', () => {
    const c = normalizeCopies({ ...COPIES, warning: WARNING, items: [...COPIES.items, { id: 0 }, { id: 5, name: 'x' }] });
    expect([c.items.length, c.more, c.total, c.warning?.version, c.items[0].when]).toEqual([6, 1, 8, 2, 'Nov 2, 2026, 6:10 AM']);
    const t = normalizeThings(THINGS)[0];
    expect(t.things.map((x) => [x.id, x.det, x.leftOut, x.more, x.ended, x.seen])).toEqual([[3, 31, 12, 2, false, 'Nov 1 to Nov 9'], [4, 0, 1, 0, true, '']]);
    expect(t.canMove).toBe(true);
    expect(normalizeNotices({ fixes_to_check: { note: 'Look at 2 photos.', list: [{ photo_id: 4, path: 'A/x.JPG' }, { photo_id: 'x' }] }, odd_times: { note: '3 photos have a date no camera has.' } })).toEqual({ fixes: { note: 'Look at 2 photos.', photos: [{ id: 4, path: 'A/x.JPG' }] }, odd: '3 photos have a date no camera has.' });
    expect([plural(1, 'copy', 'copies'), plural(1200, 'copy', 'copies')]).toEqual(['1 copy', '1,200 copies']);
    expect(new Set(CAMTOOLS_ROUTES).size).toBe(CAMTOOLS_ROUTES.length);
  });
});

describe('the Cameras screen', () => {
  test('the default camera is named in its row; the checkbox sits under Note and saves with the form', async () => {
    const w = await page();
    expect(w.get('[data-test="cam-A"]').text()).toContain('Default');
    await w.get('[data-test="cam-B"]').trigger('click');
    const form = w.get('[data-test="cam-form-B"]');
    const order = form.findAll('[data-test]').map((x) => x.attributes('data-test'));
    expect(order.indexOf('cam-default')).toBeGreaterThan(order.indexOf('cam-note'));
    expect((form.get('[data-test="cam-default"]').element as HTMLInputElement).checked).toBe(false);
    await form.get('[data-test="cam-default"]').setValue(true);
    await form.trigger('submit');
    await flushPromises();
    expect(of('PATCH', '/cameras/B')[0].body).toEqual({ default: true });
    expect(w.get('[data-test="cam-B"]').text()).toContain('Default');
    expect(w.get('[data-test="cam-A"]').text()).not.toContain('Default');
  });
  test('“Same spot as”: several cameras can be checked; none checked is refused; nothing is sent when nothing changed', async () => {
    const w = await page();
    expect(w.get('[data-test="views-line"]').text()).toBe('Water hole and Ridge watch the same spot.');
    await w.get('[data-test="cam-C"]').trigger('click');
    const form = w.get('[data-test="cam-form-C"]');
    expect((form.get('[data-test="cam-same-auto"]').element as HTMLInputElement).checked).toBe(true);
    expect(form.find('[data-test="cam-same-with-A"]').exists()).toBe(false);
    await form.get('[data-test="cam-same-same"]').setValue(true);
    await form.trigger('submit');
    expect(w.get('[data-test="form-problem"]').text()).toContain('Check at least one camera');
    await form.get('[data-test="cam-same-with-A"]').setValue(true);
    await form.get('[data-test="cam-same-with-B"]').setValue(true);
    await form.trigger('submit');
    await flushPromises();
    expect(of('PUT', '/cameras/C/view')[0].body).toEqual({ view: 'same', with: ['A', 'B'] });
    expect(of('PATCH', '/cameras/C')).toHaveLength(0);
    await w.get('[data-test="cam-A"]').trigger('click');
    expect((w.get('[data-test="cam-form-A"] [data-test="cam-same-with-B"]').element as HTMLInputElement).checked).toBe(true);
    await w.get('[data-test="cam-form-A"]').trigger('submit');
    await flushPromises();
    expect(of('PUT', '/view')).toHaveLength(1);
  });
  test('Delete copies: the list first, then a question with a red button, then a few at a time, then what stayed', async () => {
    const w = await page();
    expect(w.get('[data-test="cam-copies-A"]').text()).toContain('8 files are copies');
    expect(w.get('[data-test="cam-copies-B"]').find('[data-test="cam-copies-open"]').exists()).toBe(false);
    expect(w.find('[data-test="cam-copies-C"]').exists()).toBe(false);
    await w.get('[data-test="cam-copies-A"] [data-test="cam-copies-open"]').trigger('click');
    await flushPromises();
    expect(of('GET', '/admin/copies')[0].query).toBe('?camera=A');
    expect(w.findAll('[data-test="copies-item"]')).toHaveLength(6);
    expect(w.get('[data-test="copies-item"]').text()).toMatch(/Delete IMG_1 \(1\)\.JPG.*Keep IMG_1\.JPG/);
    expect(w.get('[data-test="copies-stays"]').text()).toContain('The photo it copies is gone.');
    expect(of('POST', '/copies/delete')).toHaveLength(0);
    await w.get('[data-test="copies-go"]').trigger('click');
    expect(w.get('[data-test="copies"]').text()).toContain('Deleting is final');
    expect(w.get('[data-test="copies-yes"]').classes().join(' ')).toMatch(/danger/);
    await w.get('[data-test="copies-cancel"]').trigger('click');
    expect(of('POST', '/copies/delete')).toHaveLength(0);
    await w.get('[data-test="copies-go"]').trigger('click');
    await w.get('[data-test="copies-yes"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/copies/delete').map((c) => c.body.ids.length)).toEqual([5, 1]);
    expect(of('POST', '/copies/delete')[0].body.warning).toBeNull();
    expect(w.get('[data-test="copies"]').text()).toContain('4 copies deleted');
    expect(w.findAll('[data-test="copies-skipped"] li')).toHaveLength(2);
    await w.get('[data-test="copies-done"]').trigger('click');
    expect(w.find('[data-test="copies"]').exists()).toBe(false);
  });
  test('Delete copies on a storage never written to: the warning must be accepted first; a failure stops and says why', async () => {
    answer = (c) => (c.path.endsWith('/admin/copies') ? { body: { ...COPIES, warning: WARNING } } : c.path.endsWith('/copies/delete') ? { status: 409, body: { detail: 'The storage can’t be reached.' } } : undefined);
    const w = await page();
    await w.get('[data-test="cam-copies-open"]').trigger('click');
    await flushPromises();
    await w.get('[data-test="copies-go"]').trigger('click');
    expect(w.get('[data-test="copies-yes"]').attributes('disabled')).toBeDefined();
    await w.get('[data-test="copies-accept"]').setValue(true);
    await w.get('[data-test="copies-yes"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/copies/delete')).toHaveLength(1);
    expect(of('POST', '/copies/delete')[0].body.warning).toEqual({ accept: true, version: 2 });
    expect(w.get('[data-test="copies-problem"]').text()).toBe('The storage can’t be reached.');
    expect(w.get('[data-test="copies"]').text()).toContain('Nothing was deleted');
  });
  test('things that aren’t animals: the count on the right, Remove, I moved this camera, and clearing more with Undo', async () => {
    const w = await page();
    const rows = w.findAll('[data-test="thing"]');
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toMatch(/Thing 1 \(at night\).*Nov 1 to Nov 9.*12.*photos left out/);
    expect(rows[1].text()).toContain('the camera was moved');
    expect(rows[1].find('[data-test="thing-see"]').exists()).toBe(false);
    // the small picture opens the whole photo; a thing without one has nothing to open
    await rows[0].get('button[data-test="thing-photo"]').trigger('click');
    expect(document.querySelector('.hz-viewer img')!.getAttribute('src')).toMatch(/crop\/31\?view=small$/);
    (document.querySelector('.hz-viewer .hz-x') as HTMLElement).click();
    expect(rows[1].find('[data-test="thing-photo"]').exists()).toBe(false);
    await rows[0].get('[data-test="thing-see"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/objects/offer')[0].body).toEqual({ object_id: 3 });
    // "Whole photo" under one of them opens it here too; one that isn't there opens nothing
    const panel = w.findComponent('[data-test="same-fake"]') as VueWrapper;
    expect(panel.attributes()).toHaveProperty('can-open');
    panel.vm.$emit('open', 99);
    expect(document.querySelector('.hz-viewer')).toBeNull();
    panel.vm.$emit('open', 0);
    expect(document.querySelector('.hz-viewer img')!.getAttribute('src')).toMatch(/crop\/\d+\?view=small$/);
    (document.querySelector('.hz-viewer .hz-x') as HTMLElement).click();
    await w.get('[data-test="same-fake"]').trigger('click');
    await flushPromises();
    expect(same.clearSame).toHaveBeenCalledTimes(1);
    expect(w.get('[data-test="things-note"]').text()).toContain('2 photos cleared');
    await w.get('[data-test="things-undo"]').trigger('click');
    await flushPromises();
    expect(same.undoClear).toHaveBeenCalledWith([7]);
    await w.findAll('[data-test="thing-remove"]')[1].trigger('click');
    await flushPromises();
    expect(of('DELETE', '/objects/4')).toHaveLength(1);
    await w.get('[data-test="things-moved"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/objects/camera/A/moved')).toHaveLength(1);
  });
  test.each(JUNK)('junk from the tools’ routes (%j): the screen still lists the cameras', async (raw) => {
    answer = (c) => (/camera-views|status|objects|copies/.test(c.path) ? { body: raw } : undefined);
    const w = await page();
    expect(w.find('[data-test="cam-A"]').exists()).toBe(true);
    expect(w.find('[data-test="things-none"]').exists()).toBe(true);
  });
  test('the tools’ routes down: the cameras still open and save', async () => {
    answer = (c) => (/camera-views|status|objects/.test(c.path) ? { status: 500, body: {} } : undefined);
    const w = await page();
    await w.get('[data-test="cam-B"]').trigger('click');
    await w.get('[data-test="cam-name"]').setValue('Ridge two');
    await w.get('[data-test="cam-form-B"]').trigger('submit');
    await flushPromises();
    expect(of('PATCH', '/cameras/B')[0].body).toEqual({ name: 'Ridge two' });
    expect(of('PUT', '/view')).toHaveLength(0);
  });
});

describe('the two notices', () => {
  const Viewer = defineComponent({ props: ['items'], emits: ['close'], setup: (p) => () => h('div', { 'data-test': 'viewer-fake' }, (p.items as { caption: string }[]).map((x) => x.caption).join(',')) });
  const notices = async () => {
    const { default: OwnerNotices } = await import('../../src/server/parts/OwnerNotices.vue');
    const w = mount(OwnerNotices, { global: { stubs: { PhotoViewer: Viewer } } });
    await flushPromises();
    return w;
  };
  const STATUS = { fixes_to_check: { photos: 2, note: 'Two photos were read again. Check their labels.', list: [{ photo_id: 4, path: 'A/x.JPG' }, { photo_id: 5, path: 'A/y.JPG' }] }, odd_times: { note: '3 photos have a date no camera has. They’re left out.' } };
  test('each is a card with its buttons on a line of their own; Look opens the photos, Done and OK close them', async () => {
    let left: unknown = { photos: 1, note: 'One more came in.', list: [{ photo_id: 9, path: 'A/z.JPG' }] };
    answer = (c) => (c.path.endsWith('/api/v1/status') ? { body: STATUS } : c.path.endsWith('/fixes-to-check/seen') ? { body: { fixes_to_check: left } } : undefined);
    const w = await notices();
    const fix = w.get('[data-test="notice-fixes"]');
    expect(fix.element.children[0].tagName).toBe('P');
    expect(fix.element.children[1].querySelectorAll('button')).toHaveLength(2);
    await w.get('[data-test="notice-fixes-look"]').trigger('click');
    expect(w.get('[data-test="viewer-fake"]').text()).toBe('A/x.JPG,A/y.JPG');
    await w.get('[data-test="notice-fixes-done"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/fixes-to-check/seen')[0].body).toEqual({ photo_ids: [4, 5] });
    expect(w.get('[data-test="notice-fixes"]').text()).toContain('One more came in.');
    left = null;
    await w.get('[data-test="notice-fixes-done"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="notice-fixes"]').exists()).toBe(false);
    await w.get('[data-test="notice-odd-ok"]').trigger('click');
    await flushPromises();
    expect(of('POST', '/odd-times/seen')).toHaveLength(1);
    expect(w.find('[data-test="notice-odd"]').exists()).toBe(false);
  });
  test('a refusal keeps the notice and says why; no notices and a server that is down show nothing', async () => {
    answer = (c) => (c.path.endsWith('/api/v1/status') ? { body: STATUS } : { status: 500, body: {} });
    const w = await notices();
    await w.get('[data-test="notice-odd-ok"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="notice-odd"]').exists()).toBe(true);
    expect(w.get('[data-test="notice-problem"]').text()).not.toBe('');
    answer = () => ({ status: 500, body: {} });
    expect((await notices()).text()).toBe('');
    answer = () => ({ body: {} });
    expect((await notices()).text()).toBe('');
  });
});
