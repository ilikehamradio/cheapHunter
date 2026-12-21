// Hunt Conditions with no signal: the forecast saved on the phone, a plain-words banner, and a fresh try when the
// connection is back. Fake weather service, test coordinates only.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => {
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

import { getDb } from '../../src/lib/db';
import { mapBus } from '../../src/lib/mapBus';
import ConditionsPage from '../../src/views/ConditionsPage.vue';

const hourIso = (offsetH: number) => {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  return new Date(d.getTime() + offsetH * 3600e3).toISOString();
};
let offline = false;
let calls = 0;
let wind = 'NW';
/** Hourly periods from `from` hours from now, for `n` hours. */
let range = { from: -1, n: 48 };

beforeEach(() => {
  offline = false;
  calls = 0;
  wind = 'NW';
  range = { from: -1, n: 48 };
  mapBus.center = [-89.8, 39.9];
  (globalThis as any).fetch = vi.fn(async (url: string) => {
    calls++;
    if (offline) throw new TypeError('Failed to fetch');
    const body = url.includes('/points/')
      ? { properties: { forecastHourly: 'https://api.weather.gov/gridpoints/X/1,1/forecast/hourly', forecast: 'https://api.weather.gov/gridpoints/X/1,1/forecast' } }
      : url.endsWith('/hourly')
        ? {
            properties: {
              periods: Array.from({ length: range.n }, (_, i) => ({
                startTime: hourIso(range.from + i), temperature: 30, temperatureUnit: 'F', windSpeed: '5 mph', windDirection: wind, shortForecast: 'Clear', isDaytime: true,
              })),
            },
          }
        : { properties: { periods: [] } };
    return { ok: true, status: 200, json: async () => body };
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

async function show() {
  const w = mount(ConditionsPage);
  mounted.push(w);
  await flushPromises();
  await flushPromises();
  return w;
}

/** Make the saved copy look `hours` old. */
async function age(hours: number) {
  const db = await getDb();
  const t = Date.now() - hours * 3600e3;
  const rows = await db.all<{ k: string; v: string }>("SELECT k, v FROM kv WHERE k LIKE 'wx:%'");
  for (const r of rows) await db.run('UPDATE kv SET v = ?, updated = ? WHERE k = ?', JSON.stringify({ ...JSON.parse(r.v), fetched: t }), t, r.k);
}

test('online: the live forecast, no saved-copy banner', async () => {
  const w = await show();
  expect(w.text()).toContain('Wind from NW');
  expect(w.find('[data-test="saved-copy-banner"]').exists()).toBe(false);
});

test('no signal: the saved forecast, with when it was saved and why it will not update; the regulations note stays', async () => {
  let w = await show();
  w.unmount();
  mounted.splice(mounted.indexOf(w), 1);
  await age(2);
  offline = true;
  w = await show();
  const banner = w.get('[data-test="saved-copy-banner"]');
  expect(banner.text()).toMatch(/^Offline: showing the forecast saved at .+ \(2 hours ago\)\./);
  expect(banner.text()).toContain("It won't update until you have signal.");
  expect(w.find('[data-test="saved-copy-old"]').exists()).toBe(false);
  expect(w.text()).toContain('Wind from NW');
  expect(w.text()).toMatch(/Check your state’s regulations/);
});

test('an old saved copy: a clear warning; once every hour has passed, no wind is shown as "now"', async () => {
  range = { from: -1, n: 3 };
  let w = await show();
  w.unmount();
  mounted.splice(mounted.indexOf(w), 1);
  await age(20);
  offline = true;
  w = await show();
  expect(w.get('[data-test="saved-copy-old"]').text()).toMatch(/more than 12 hours old/);
  // later still, past the last of its three hours
  const later = Date.now() + 6 * 3600e3;
  const spy = vi.spyOn(Date, 'now').mockReturnValue(later);
  try {
    w.unmount();
    mounted.splice(mounted.indexOf(w), 1);
    w = await show();
    expect(w.text()).toContain('The saved forecast has run out');
    expect(w.text()).not.toContain('Wind from');
  } finally {
    spy.mockRestore();
  }
});

test('signal back: it fetches again by itself and the banner goes', async () => {
  let w = await show();
  w.unmount();
  mounted.splice(mounted.indexOf(w), 1);
  await age(1);
  offline = true;
  w = await show();
  expect(w.find('[data-test="saved-copy-banner"]').exists()).toBe(true);
  offline = false;
  wind = 'SE';
  const before = calls;
  window.dispatchEvent(new Event('online'));
  await flushPromises();
  await flushPromises();
  expect(calls).toBeGreaterThan(before);
  expect(w.find('[data-test="saved-copy-banner"]').exists()).toBe(false);
  expect(w.text()).toContain('Wind from SE');
});
