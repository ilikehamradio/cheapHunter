// The server shell's Cameras & properties screen against a fake server (fetch faked; names and coordinates made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: () => {},
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn() }),
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import PlacesPage from '../../src/server/views/PlacesPage.vue';

type Call = { method: string; path: string; body: any };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | undefined;
const RUT = { peak: '11-15', source: 'preset', preset: '11-15', label: 'typical for Tennessee, estimate', advice: '', fallback: '' };
const props = () => [
  { property_id: 1, name: 'River farm', note: '', lat: 36.07, lon: -84.87, default: true, delete_blocked: 'the first property can’t be deleted: new cameras land there. Rename it instead.', cameras: [{ camera: 'A' }], rut: RUT },
  { property_id: 2, name: 'Back forty', note: '', lat: null, lon: null, default: false, delete_blocked: null, cameras: [], rut: { peak: '', label: 'no date yet', advice: 'Set this property’s location to get a typical date, or enter your own.' } },
];
const cams = () => [{ camera: 'A', name: 'Water hole', note: '', clock: 'local', property_id: 1 }];
const trips = () => [{ refill_id: 5, ts: '2026-12-20T07:15:00', note: 'new batteries', camera: 'A', property_id: 1, kind: 'card' }];

beforeEach(() => {
  calls = [];
  answer = () => undefined;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const c = { method: init.method ?? 'GET', path: new URL(url).pathname, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const a = answer(c) ?? { body: c.path.endsWith('/properties') ? props() : c.path.endsWith('/cameras') ? cams() : c.path.endsWith('/refills') ? trips() : {} };
      return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
const writes = () => calls.filter((c) => c.method !== 'GET');

test('lists properties with what each needs on the right, cameras with their property, and trips', async () => {
  const w = mount(PlacesPage);
  await flushPromises();
  expect(w.find('[data-test=prop-1]').text()).toContain('Rut Nov 15');
  expect(w.find('[data-test=prop-2]').text()).toContain('Needs a location');
  expect(w.find('[data-test=cam-A]').text()).toContain('River farm');
  expect(w.find('[data-test=trip-5]').text()).toMatch(/Water hole.*new batteries.*Dec 20, 7:15 AM/);
});

test.each([
  ['its own location', { values: { lat: 36, lon: -84.8 }, location_used: { source: 'default', lat: 36, lon: -84.8 } }, 'Uses the server’s location'],
  ['an older server that has one', { values: { lat: 36, lon: -84.8 } }, 'Uses the server’s location'],
  ['only camera spots', { values: { lat: null, lon: null }, location_used: { source: 'cameras', lat: 36, lon: -84.8 } }, 'Uses your cameras’ spots'],
  ['nothing', { values: {}, location_used: { source: null } }, 'Needs a location'],
  ['junk', { values: 'x', location_used: [7] }, 'Needs a location'],
])('a property with no location of its own, and a server with %s', async (_n, body, said) => {
  answer = (c) => (c.path.endsWith('/admin/settings') ? { body } : c.method === 'PATCH' ? { body: { ...props()[1], note: 'gate code' } } : undefined);
  const w = mount(PlacesPage);
  await flushPromises();
  expect(w.find('[data-test=prop-2]').text()).toContain(said);
  await w.find('[data-test=prop-2]').trigger('click');
  expect(w.find('[data-test=prop-uses]').exists()).toBe(said.startsWith('Uses'));
  // its other fields can be saved while the server's location does
  await w.find('[data-test=prop-note]').setValue('gate code');
  await w.find('[data-test=prop-form-2]').trigger('submit');
  await flushPromises();
  expect(writes().map((c) => c.body)).toEqual(said.startsWith('Uses') ? [{ note: 'gate code' }] : []);
});

test('the rut date is picked from lists and saved as the owner’s own; the typical date is one tap back', async () => {
  answer = (c) => (c.method === 'PATCH' ? { body: { ...props()[0], rut: { ...RUT, peak: '11-20', source: 'manual', label: 'your own date' } } } : undefined);
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=prop-1]').trigger('click');
  expect(w.findAll('[data-test=prop-form-1] input').every((i) => !/date|MM|DD/i.test(i.attributes('placeholder') ?? '') || i.attributes('data-test') === 'prop-spot')).toBe(true);
  expect(w.find('[data-test=prop-rut-words]').text()).toBe('Typical for Tennessee, estimate');
  await w.find('[data-test=prop-rut-day]').setValue('20');
  expect(w.find('[data-test=prop-rut-words]').text()).toBe('Your own date');
  expect(w.find('[data-test=prop-rut-typical]').text()).toBe('Use the typical date (Nov 15)');
  await w.find('[data-test=prop-form-1]').trigger('submit');
  await flushPromises();
  expect(writes()).toEqual([{ method: 'PATCH', path: '/api/v1/properties/1', body: { rut_peak: '11-20' } }]);
  expect(w.find('[data-test=prop-form-1]').exists()).toBe(false);
  expect(w.find('[data-test=prop-1]').text()).toContain('Rut Nov 20');
  expect(w.find('[data-test=prop-keep]').exists()).toBe(false);
});

test('February never offers a 30th; a month change keeps the day inside the month', async () => {
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=prop-1]').trigger('click');
  await w.find('[data-test=prop-rut-day]').setValue('31').catch(() => {});
  await w.find('[data-test=prop-rut-month]').setValue('1');
  await w.find('[data-test=prop-rut-day]').setValue('31');
  await w.find('[data-test=prop-rut-month]').setValue('2');
  expect(w.findAll('[data-test=prop-rut-day] option')).toHaveLength(29);
  expect((w.find('[data-test=prop-rut-day]').element as HTMLSelectElement).value).toBe('29');
});

test('a property can’t be saved or added without a real location; nothing is sent', async () => {
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=prop-2]').trigger('click');
  await w.find('[data-test=prop-form-2]').trigger('submit');
  expect(w.find('[data-test=form-problem]').text()).toMatch(/^Add the location/);
  await w.find('[data-test=prop-spot]').setValue('95, 200');
  await w.find('[data-test=prop-form-2]').trigger('submit');
  expect(w.find('[data-test=form-problem]').text()).toMatch(/latitude/);
  await w.find('[data-test=prop-cancel]').trigger('click');
  await w.find('[data-test=prop-add]').trigger('click');
  await w.find('[data-test=prop-new-form] [data-test=prop-name]').setValue('Ridge lease');
  await w.find('[data-test=prop-new-form]').trigger('submit');
  expect(w.find('[data-test=form-problem]').text()).toMatch(/^Add the location/);
  expect(writes()).toEqual([]);
  answer = (c) => (c.method === 'POST' ? { status: 201, body: { ...props()[1], property_id: 3, name: 'Ridge lease', lat: 33.3, lon: -108.45 } } : undefined);
  await w.find('[data-test=prop-new-form] [data-test=prop-spot]').setValue('33.30, -108.45');
  await w.find('[data-test=prop-new-form]').trigger('submit');
  await flushPromises();
  expect(writes()).toEqual([{ method: 'POST', path: '/api/v1/properties', body: { name: 'Ridge lease', lat: 33.3, lon: -108.45 } }]);
  expect(w.find('[data-test=prop-3]').exists()).toBe(true);
});

test('the server’s no keeps the form open with its reason; the first property says why it can’t be deleted', async () => {
  answer = (c) => (c.method === 'PATCH' ? { status: 422, body: { detail: 'lat: 0, 0 is in the ocean, not a hunting spot.' } } : undefined);
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=prop-1]').trigger('click');
  expect(w.find('[data-test=prop-keep]').text()).toMatch(/^Can’t be deleted: the first property/);
  expect(w.find('[data-test=prop-delete]').exists()).toBe(false);
  await w.find('[data-test=prop-name]').setValue('Home place');
  await w.find('[data-test=prop-form-1]').trigger('submit');
  await flushPromises();
  expect(w.find('[data-test=form-problem]').text()).toMatch(/^Not saved\./);
  expect((w.find('[data-test=prop-name]').element as HTMLInputElement).value).toBe('Home place');
});

test('Delete on a property asks first; Keep it sends nothing', async () => {
  answer = (c) => (c.method === 'DELETE' ? { status: 204, body: null } : undefined);
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=prop-2]').trigger('click');
  await w.find('[data-test=prop-delete]').trigger('click');
  expect(w.find('[data-test=prop-delete-ask]').text()).toContain('can’t be undone');
  await w.find('[data-test=prop-delete-no]').trigger('click');
  expect(writes()).toEqual([]);
  await w.find('[data-test=prop-delete]').trigger('click');
  await w.find('[data-test=prop-delete-yes]').trigger('click');
  await flushPromises();
  expect(writes().map((c) => [c.method, c.path])).toEqual([['DELETE', '/api/v1/properties/2']]);
});

test('a camera: name, property and clock from lists; only what changed is sent', async () => {
  answer = (c) => (c.method === 'PATCH' ? { body: { ...cams()[0], clock: 'always_std', property_id: 2 } } : undefined);
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=cam-A]').trigger('click');
  await w.find('[data-test=cam-clock]').setValue('always_std');
  await w.find('[data-test=cam-property]').setValue('2');
  await w.find('[data-test=cam-form-A]').trigger('submit');
  await flushPromises();
  expect(writes()[0]).toEqual({ method: 'PATCH', path: '/api/v1/cameras/A', body: { clock: 'always_std', property_id: 2 } });
  expect(w.find('[data-test=places-note]').text()).toMatch(/photo times are being worked out again/);
});

test('deleting a trip takes it off at once; if the server says no it comes back with the reason', async () => {
  answer = (c) => (c.method === 'DELETE' ? { status: 500, body: {} } : undefined);
  const w = mount(PlacesPage);
  await flushPromises();
  w.find('[data-test=trip-delete-5]').trigger('click');
  await w.vm.$nextTick();
  expect(w.find('[data-test=trip-5]').exists()).toBe(false);
  await flushPromises();
  expect(w.find('[data-test=trip-5]').exists()).toBe(true);
  expect(w.find('[data-test=places-error]').text()).toMatch(/^That trip wasn’t deleted\./);
});

test('logging a trip uses the app’s own form and sends the camera with its property', async () => {
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=trip-add]').trigger('click');
  expect(w.find('[data-test=visit-form]').exists()).toBe(true);
  await w.find('[data-test=visit-form]').trigger('submit');
  await flushPromises();
  const post = writes().find((c) => c.method === 'POST');
  if (post) expect(post).toMatchObject({ path: '/api/v1/refills', body: { camera: 'A', property_id: 1 } });
  else expect(w.find('[data-test=visit-form]').text()).toMatch(/camera/i); // it asked which camera first
});

test.each([[{ status: 500, body: {} }, /The server had a problem/], [{ status: 200, body: 'junk' }, null]])('loading answers %j: no crash', async (a, words) => {
  answer = () => a as any;
  const w = mount(PlacesPage);
  await flushPromises();
  if (words) expect(w.find('[data-test=places-error]').text()).toMatch(words);
  else expect(w.find('[data-test=cams-none]').exists()).toBe(true);
  expect(w.text()).not.toMatch(/NaN|undefined/);
});

test('a camera with a wrong clock and its own reach: both from lists, only the change is sent; a value set elsewhere is kept', async () => {
  const cam = { ...cams()[0], offset_hours: 1.25, range_m: 33 };
  answer = (c) => (c.path.endsWith('/cameras') ? { body: [cam] } : c.path.endsWith('/status') ? { body: { cameras: [{ camera: 'A', photos: 1200, last_photo: '2026-12-26T18:05:00' }, { camera: 7 }] } } : c.method === 'PATCH' ? { body: { ...cam, offset_hours: -1, range_m: 20 } } : undefined);
  const w = mount(PlacesPage);
  await flushPromises();
  expect(w.find('[data-test=cam-A]').text()).toContain('1,200 photos, newest Dec 26, 6:05 PM');
  await w.find('[data-test=cam-A]').trigger('click');
  const chosen = (t: string) => { const el = w.find(`[data-test=${t}]`).element as HTMLSelectElement; return el.options[el.selectedIndex].text; };
  expect(chosen('cam-offset')).toBe('Add 1 hour 15 min');
  expect(chosen('cam-range')).toBe('33 m');
  await w.find('[data-test=cam-offset]').setValue('-1');
  await w.find('[data-test=cam-range]').setValue('20');
  await w.find('[data-test=cam-form-A]').trigger('submit');
  await flushPromises();
  expect(writes()).toEqual([{ method: 'PATCH', path: '/api/v1/cameras/A', body: { offset_hours: -1, range_m: 20 } }]);
  expect(w.find('[data-test=places-note]').text()).toContain('Its photo times are being worked out again');
});

test('adding a property says it is no place for details about people', async () => {
  const w = mount(PlacesPage);
  await flushPromises();
  await w.find('[data-test=prop-add]').trigger('click');
  expect(w.find('[data-test=prop-new-form]').text()).toContain('Don’t enter landowners’ names');
});
