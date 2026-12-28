// The server shell's Patterns screen: photos dated in the future are named for the owner, in the server's words (fetch
// faked; cameras and counts made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { forecastServer } from '../../src/lib/forecastServer';
import PatternsPage from '../../src/server/views/PatternsPage.vue';

const NOTE = "3 photos from Creek are dated in the future (as late as 2099-01-01): that camera's clock is wrong.";
async function show(role: 'admin' | 'share', extra: object) {
  forecastServer.loaded = true;
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 'test-token', role, scopes: ['forecast', 'activity'] } as any;
  const season = { groups: [], names: {}, log: {}, tod: {}, summary: [], tiles: { photos: 0, visits: 0, camera_days: 0 }, cameras: [], properties: [], days: {}, first: '2099-01-01', last: '2099-01-01', ...extra };
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const path = new URL(url).pathname;
    return new Response(JSON.stringify(path.endsWith('/season') ? season : { animals: {}, hours: [] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  const w = mount(PatternsPage, { global: { mocks: { $router: { push: vi.fn() } } } });
  await flushPromises();
  await flushPromises();
  expect(w.find('[data-test=patterns-tiles]').exists()).toBe(true);
  return w.find('[data-test=patterns-future]');
}
afterEach(() => {
  vi.unstubAllGlobals();
  forecastServer.pairing = null;
});

test('the owner sees which camera has photos dated in the future', async () => {
  expect((await show('admin', { future_note: NOTE })).text()).toBe(NOTE);
});
test.each([undefined, null, 7, {}, [], '  '])('%j: no line', async (v) => {
  expect((await show('admin', { future_note: v })).exists()).toBe(false);
});
test('a share key never sees it', async () => {
  expect((await show('share', { future_note: NOTE })).exists()).toBe(false);
});
test('a Privileged key without Patterns: said so, nothing asked of the server', async () => {
  forecastServer.loaded = true;
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 'chs_x', role: 'share', tier: 'privileged', scopes: ['forecast', 'activity'] } as any;
  const ask = vi.fn();
  vi.stubGlobal('fetch', ask);
  const w = mount(PatternsPage, { global: { mocks: { $router: { push: vi.fn() } } } });
  await flushPromises();
  expect(w.find('[data-test=patterns-no-scope]').exists()).toBe(true);
  expect(ask).not.toHaveBeenCalled();
});
