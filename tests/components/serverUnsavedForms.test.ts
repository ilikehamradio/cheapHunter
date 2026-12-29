// The server shell's settings forms: what was typed and not saved is asked about before it goes (fetch faked; names
// and coordinates made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';

const confirmDialog = vi.hoisted(() => vi.fn());
vi.mock('../../src/composables/dialogs', () => ({ confirmDialog, showAlert: vi.fn(), toast: vi.fn() }));
vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn() }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { guardUnsaved } from '../../src/composables/unsaved';
import { normalizeCrops } from '../../src/server/teach';
import LocationPage from '../../src/server/views/LocationPage.vue';
import PlacesPage from '../../src/server/views/PlacesPage.vue';
import SharingPage from '../../src/server/views/SharingPage.vue';

const view = defineComponent({ render: () => h('div') });
const router = createRouter({ history: createMemoryHistory(), routes: ['/a', '/b'].map((path) => ({ path, component: view })) });
guardUnsaved(router);
const cams = ['A', 'B'].map((camera) => ({ camera, name: `Cam ${camera}`, note: '', clock: 'local', property_id: 1 }));
let settings: any;

beforeEach(async () => {
  confirmDialog.mockReset().mockResolvedValue(true);
  await router.push('/a');
  settings = { lat: 33.3, lon: -108.45, tz: 'America/Denver', camera_clock: 'local', weather_enabled: true, season_opener: '', rut_peak: '', public_url: 'https://forecast.example.com' };
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit = {}) => {
    const path = new URL(url).pathname;
    if (init.method === 'PUT') settings = { ...settings, ...JSON.parse(String(init.body)) };
    const body = path.endsWith('/timezones') ? ['America/Denver', 'UTC'] : path.endsWith('/properties') ? [{ property_id: 1, name: 'River farm', note: '', lat: 33.3, lon: -108.45, cameras: [], rut: {} }]
      : path.endsWith('/cameras') ? cams : path.endsWith('/refills') ? [] : { values: settings };
    return new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } });
  }));
});
afterEach(() => vi.unstubAllGlobals());

test('Location & time: as it was or saved, nothing is asked; changed, it asks, and leaving puts it back', async () => {
  const w = mount(LocationPage);
  await flushPromises();
  await router.push('/b');
  expect(confirmDialog).not.toHaveBeenCalled();
  const spot = w.find<HTMLInputElement>('[data-test=loc-spot]');
  const was = spot.element.value;
  await spot.setValue('33.4, -108.5');
  await router.push('/a');
  expect(confirmDialog).toHaveBeenCalledTimes(1);
  await flushPromises();
  expect(spot.element.value).toBe(was);
  await spot.setValue('33.4, -108.5');
  await w.find('[data-test=loc-form]').trigger('submit');
  await flushPromises();
  await router.push('/b');
  expect(confirmDialog).toHaveBeenCalledTimes(1);
  w.unmount();
});

test('Cameras & properties: another camera’s form, or the same row again, asks before the open one goes', async () => {
  const w = mount(PlacesPage);
  await flushPromises();
  const open = (t: string) => w.find(`[data-test=${t}]`).trigger('click').then(() => flushPromises());
  await open('cam-A');
  await open('cam-B'); // nothing typed: no question
  expect(confirmDialog).not.toHaveBeenCalled();
  await w.find('[data-test=cam-name]').setValue('By the creek');
  confirmDialog.mockResolvedValue(false);
  for (const t of ['cam-A', 'cam-B', 'prop-1', 'prop-add', 'trip-add']) await open(t);
  expect(confirmDialog).toHaveBeenCalledTimes(5);
  expect(w.find<HTMLInputElement>('[data-test=cam-form-B] [data-test=cam-name]').element.value).toBe('By the creek');
  confirmDialog.mockResolvedValue(true);
  await open('cam-A');
  expect(w.find<HTMLInputElement>('[data-test=cam-form-A] [data-test=cam-name]').element.value).toBe('Cam A');
  // the visit form, with a note typed
  await open('trip-add');
  await w.find('[data-test=trip-form] input:not([type=datetime-local])').setValue('new batteries');
  confirmDialog.mockClear();
  await router.push('/b');
  expect(confirmDialog).toHaveBeenCalledTimes(1);
  expect(w.find('[data-test=trip-form]').exists()).toBe(false);
  w.unmount();
});

test('Sharing: a changed address is asked about, and Keep editing keeps it', async () => {
  const w = mount(SharingPage);
  await flushPromises();
  confirmDialog.mockResolvedValue(false);
  const box = w.find<HTMLInputElement>('[data-test=address-form] input');
  await box.setValue('https://other.example.com');
  await router.push('/b');
  expect(router.currentRoute.value.path).toBe('/a');
  expect(box.element.value).toBe('https://other.example.com');
  w.unmount();
});

test('Teach names a camera as its owner did, and by its folder on an older server', () => {
  const crop = { det_id: 1, photo_id: 1, camera: 'CAM_01' };
  expect(normalizeCrops({ crops: [{ ...crop, camera_name: 'Water hole' }] })[0].camera).toBe('Water hole');
  expect(normalizeCrops({ crops: [crop] })[0].camera).toBe('CAM_01');
});
