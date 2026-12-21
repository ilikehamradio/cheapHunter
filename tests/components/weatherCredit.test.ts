// Weather credits: Open-Meteo (CC BY 4.0) needs a visible, linked credit wherever its data shows; the NWS is
// public domain but is still named and linked. Links open through openExternal (the system browser on native).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

const opened = vi.hoisted(() => [] as string[]);
vi.mock('../../src/lib/platform/share', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/platform/share')>()),
  openExternal: vi.fn(async (url: string) => {
    opened.push(url);
    return true;
  }),
}));
vi.mock('@ionic/vue', async () => {
  const { defineComponent, h, onMounted } = await import('vue');
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', { class: name }, slots.default?.()) });
  return {
    useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
    onIonViewWillEnter: (f: () => void) => onMounted(f),
    onIonViewDidLeave: () => {},
    IonRefresher: pass('ion-refresher'),
    IonRefresherContent: pass('ion-refresher-content'),
  };
});
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/lib/weather', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/weather')>()),
  getForecast: vi.fn(async () => ({
    stale: false,
    forecast: {
      place: 'Test',
      fetched: Date.now(),
      hourly: [{ start: new Date().toISOString(), temp: 40, tempUnit: 'F', windMph: 5, windDir: 'NW', windFromDeg: 315, precipPct: 0, humidity: 50, short: 'Clear', isDay: true }],
      daily: [],
    },
  })),
}));

import WeatherCredit from '../../src/components/WeatherCredit.vue';
import { mapBus } from '../../src/lib/mapBus';
import { CC_BY_4_URL, NWS_URL, OPEN_METEO_URL } from '../../src/lib/weatherCredits';
import ConditionsPage from '../../src/views/ConditionsPage.vue';
import LicensesPage from '../../src/views/LicensesPage.vue';

beforeEach(() => {
  opened.length = 0;
  mapBus.center = [-89.8, 39.9];
  (globalThis as any).fetch = vi.fn(async () => ({ ok: false, status: 404, text: async () => '' }));
});

test('Open-Meteo credit: the required wording, linked to open-meteo.com and the CC BY 4.0 license', async () => {
  const w = mount(WeatherCredit, { props: { source: 'open-meteo' } });
  expect(w.text()).toContain('Weather data by Open-Meteo.com');
  expect(w.text()).toContain('CC BY 4.0');
  const site = w.get('[data-test="open-meteo-link"]');
  const lic = w.get('[data-test="cc-by-link"]');
  expect(site.attributes('href')).toBe('https://open-meteo.com/');
  expect(lic.attributes('href')).toBe('https://creativecommons.org/licenses/by/4.0/');
  await site.trigger('click');
  await lic.trigger('click');
  expect(opened).toEqual([OPEN_METEO_URL, CC_BY_4_URL]);
});

test('NWS credit names the source and links weather.gov', async () => {
  const w = mount(WeatherCredit, { props: { source: 'nws' } });
  expect(w.text()).toContain('National Weather Service');
  const a = w.get('[data-test="nws-link"]');
  expect(a.attributes('href')).toBe(NWS_URL);
  await a.trigger('click');
  expect(opened).toEqual([NWS_URL]);
});

test('Conditions screen (NWS weather, wind, scent cone) shows the linked NWS credit, not Open-Meteo', async () => {
  const w = mount(ConditionsPage);
  await flushPromises();
  expect(w.text()).toContain('Wind from NW');
  expect(w.find('[data-test="nws-link"]').exists()).toBe(true);
  expect(w.find('[data-test="open-meteo-link"]').exists()).toBe(false);
  w.unmount();
});

test('Open-source licenses: data credits include the linked Open-Meteo credit and the NWS', async () => {
  const w = mount(LicensesPage);
  await flushPromises();
  expect(w.text()).toContain('National Weather Service');
  expect(w.find('[data-test="open-meteo-link"]').exists()).toBe(true);
  expect(w.find('[data-test="cc-by-link"]').exists()).toBe(true);
  w.unmount();
});
