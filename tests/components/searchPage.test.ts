/** The Search screen (A9): the keyboard's Enter / Search key looks a place up like the button, and an empty local result says why. */
import { flushPromises, mount } from '@vue/test-utils';
import { onMounted } from 'vue';

const router = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }));
vi.mock('@ionic/vue', async () => {
  const { defineComponent: dc, h: hh } = await import('vue');
  const box = () => dc({ setup: (_p, { slots }) => () => hh('div', [slots.default?.()]) });
  return {
  IonPage: box(),
  IonHeader: box(),
  IonToolbar: box(),
  IonButtons: box(),
  IonBackButton: box(),
  IonContent: box(),
  useIonRouter: () => router,
  onIonViewDidEnter: (f: () => void) => onMounted(f),
  };
});
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }) }));
const geo = vi.hoisted(() => ({ searchPlaces: vi.fn(async (_q: string) => [{ label: 'Silver City, Grant County, New Mexico', lon: -108.27, lat: 32.77 }]) }));
vi.mock('../../src/lib/geocode', () => ({ OSM_COPYRIGHT_URL: 'https://example.invalid/copyright', searchPlaces: geo.searchPlaces }));

import { mapBus } from '../../src/lib/mapBus';
import SearchPage from '../../src/views/SearchPage.vue';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  geo.searchPlaces.mockClear();
  router.navigate.mockClear();
  mapBus.reset();
});
afterEach(() => vi.useRealTimers());

async function typed(text: string) {
  const w = mount(SearchPage);
  await flushPromises();
  await w.find('[data-test=search-input]').setValue(text);
  await vi.advanceTimersByTimeAsync(300);
  await flushPromises();
  return w;
}

test('nothing on the phone matches: says so, and the button is green and names the words', async () => {
  const w = await typed('Silver City');
  expect(w.find('[data-test=search-nothing]').text()).toBe('Nothing on this phone matches. Press Enter or the button to look it up online (OpenStreetMap).');
  const btn = w.find('[data-test=search-online]');
  expect(btn.text()).toBe('Search the internet for “Silver City”');
  expect(btn.classes()).toContain('primary');
  expect(geo.searchPlaces).not.toHaveBeenCalled(); // nothing is sent until asked
});

test('the keyboard Search key (Enter) looks it up online, like the button', async () => {
  const w = await typed('Silver City');
  await w.find('[data-test=search-input]').trigger('keydown', { key: 'Enter' });
  await flushPromises();
  expect(geo.searchPlaces).toHaveBeenCalledWith('Silver City');
  expect(w.text()).toContain('Silver City, Grant County, New Mexico');
  expect(w.find('[data-test=search-nothing]').exists()).toBe(false);
});

test('Enter on coordinates goes straight there (no online lookup)', async () => {
  const w = await typed('33.30, -108.45');
  await w.find('[data-test=search-input]').trigger('keydown', { key: 'Enter' });
  await flushPromises();
  expect(geo.searchPlaces).not.toHaveBeenCalled();
  expect(mapBus.flyTarget?.center).toEqual([-108.45, 33.3]);
  expect(router.navigate).toHaveBeenCalled();
});

test('Enter on too few letters does nothing', async () => {
  const w = await typed('Si');
  await w.find('[data-test=search-input]').trigger('keydown', { key: 'Enter' });
  await flushPromises();
  expect(geo.searchPlaces).not.toHaveBeenCalled();
});

test('the search field has a name a screen reader keeps reading after the placeholder is gone', async () => {
  const w = await typed('Silver City');
  const input = w.find('[data-test=search-input]');
  expect(input.attributes('aria-label')).toBe('Search for a place, parcel ID, spot or coordinates');
  expect((input.element as HTMLInputElement).value).toBe('Silver City'); // typed: the placeholder no longer shows
});
