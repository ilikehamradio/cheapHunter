// The guide screenshot script (scripts/dev/guide-screenshots.mjs) and the forecast server's phone shots
// (tools/screenshots/phone.cjs there) walk the pair screen: Scan the code, Other ways to connect, Type the address,
// fill the two boxes, Connect. The key box was renamed once ("Access key" to "Access key or pairing code"), which
// stopped the shots. Here the script's own selectors (guideShotSelectors.mjs) are run against the real screen, the
// same walk: each must find exactly one thing, and what is filled must be what the app connects with.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: vi.fn(),
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  alertController: { create: vi.fn(async () => ({ present: async () => {}, onDidDismiss: async () => ({ role: 'confirm' }) })) },
  useBackButton: vi.fn(),
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('vue-router', async (orig) => {
  const { routeLocationKey } = await orig<typeof import('vue-router')>();
  return { routeLocationKey };
});

import { PAIR } from '../../scripts/dev/guideShotSelectors.mjs';
import ForecastConnectChoices from '../../src/components/ForecastConnectChoices.vue';
import { forecastServer } from '../../src/lib/forecastServer';
import ForecastPairPage from '../../src/views/ForecastPairPage.vue';

const calls: { url: string; token: string }[] = [];
beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = true;
  forecastServer.pairing = null;
  calls.length = 0;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    calls.push({ url, token: (init.headers?.Authorization ?? '').replace('Bearer ', '') });
    const path = new URL(url).pathname;
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (path === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    if (path === '/api/v1/whoami') return res(200, { role: 'admin' });
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

async function show(query: Record<string, string> = {}) {
  const { routeLocationKey } = await import('vue-router');
  const w = mount(ForecastPairPage, { global: { provide: { [routeLocationKey as symbol]: { query } } } });
  mounted.push(w);
  await flushPromises();
  return w;
}
/** The one element a selector finds, as the script's `visible(sel)` must (Playwright stops on two). */
function one(w: { findAll: (s: string) => any[] }, sel: string) {
  const found = w.findAll(sel);
  expect(found.map((f: any) => f.html()), sel).toHaveLength(1);
  return found[0];
}

describe('guide screenshot selectors, on the real pair screen', () => {
  test("the Forecast tab's question: the script's Scan the code and Type the address choices open those steps", async () => {
    const w = mount(ForecastConnectChoices);
    mounted.push(w);
    expect(w.findAll(PAIR.choices)).toHaveLength(1);
    await one(w, PAIR.scan).trigger('click');
    await one(w, PAIR.type).trigger('click');
    expect(w.emitted('pick')).toEqual([['scan'], ['type']]);
  });

  test('the walk the script takes: Scan the code, Other ways to connect, Type the address, both boxes, Connect', async () => {
    const w = await show({ way: 'scan' }); // where the Forecast tab's Scan the code lands
    one(w, PAIR.stepScan);
    await one(w, PAIR.otherWays).trigger('click');
    one(w, PAIR.choices);
    await one(w, PAIR.type).trigger('click');
    // the two boxes are different boxes, and each takes what its name says
    const address = one(w, PAIR.address);
    const key = one(w, PAIR.key);
    expect(address.element).not.toBe(key.element);
    await address.setValue('https://forecast.example.com');
    await key.setValue('demo-admin-token-not-a-real-secret');
    // the key shows as dots and the address as text: the forecast server's phone.cjs finds them by that
    expect(one(w, '[data-test="step-type"] input[type="url"]').element).toBe(address.element);
    expect(one(w, '[data-test="step-type"] input[type="password"]').element).toBe(key.element);
    const connect = w.findAll('[data-test="step-type"] button').filter((b) => b.text() === PAIR.connect);
    expect(connect).toHaveLength(1);
    expect(connect[0].attributes('disabled')).toBeUndefined();
    await connect[0].trigger('click');
    await flushPromises();
    // the app connected with what was filled in: that address, that key
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.url.startsWith('https://forecast.example.com/'))).toBe(true);
    expect(calls.some((c) => c.token === 'demo-admin-token-not-a-real-secret')).toBe(true);
    expect(forecastServer.pairing?.url).toBe('https://forecast.example.com');
  });

  test('a box the script cannot find is caught: the old name of the key box finds nothing', async () => {
    const w = await show({ way: 'type' });
    expect(w.findAll('input[aria-label="Access key"]')).toHaveLength(0);
    expect(w.findAll(PAIR.key)).toHaveLength(1);
  });
});
