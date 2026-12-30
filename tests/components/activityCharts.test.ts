// The "Activity charts" screen, and the Forecast page's hour by hour card (a fake server; every name and count made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const pushed = vi.hoisted(() => [] as string[]);
const enter = vi.hoisted(() => [] as (() => unknown)[]);
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }));
vi.mock('vue-router', async (orig) => ({ ...(await orig<typeof import('vue-router')>()), useRoute: () => route }));
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return { IonRefresher: pass('r'), IonRefresherContent: pass('rc'), onIonViewWillEnter: (f: () => void) => { enter.push(f); onMounted(f); }, onIonViewDidLeave: () => {}, useBackButton: () => ({ unregister: () => {} }), useIonRouter: () => ({ push: (p: string) => pushed.push(p), canGoBack: () => false }) };
});
vi.mock('../../src/components/ui/AppPage.vue', () => ({ default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.overlay?.(), slots.default?.()]) }) }));

import HourChances from '../../src/components/HourChances.vue';
import { forecastServer, localIso } from '../../src/lib/forecastServer';
import { hourlyOf } from '../../src/lib/hourly';
import ForecastActivityPage from '../../src/views/ForecastActivityPage.vue';
import ForecastPage from '../../src/views/ForecastPage.vue';

const answer = (animal = 'deer_all', o = {}) => ({
  from: '2026-10-05', to: '2026-10-11', animal, name: animal === 'buck' ? 'Buck' : 'Any deer', animals: [{ key: 'deer_all', name: 'Any deer', visits: 5 }, { key: 'buck', name: 'Buck', visits: 2 }],
  outcome: 'at least one deer photographed in the hour', range_note: 'Whole weeks are compared.',
  clock: Array.from({ length: 24 }, (_, hour) => ({ hour, hit: hour === 6 ? 14 : 0, watched: hour < 3 ? 0 : 170, pct: hour < 3 ? null : hour === 6 ? 8 : 0, low: 0, high: 12 })),
  heatmap: [{ start: '2026-10-05', hits: Array(24).fill(0), watched: Array.from({ length: 24 }, (_, i) => (i < 3 ? 0 : 7)) }],
  days: [{ date: '2026-10-05', visits: 0, hit_hours: 0, watched_hours: 21 }, { date: '2026-10-06', visits: 0, hit_hours: 0, watched_hours: 0 }, { date: '2026-10-07', visits: 4, hit_hours: 3, watched_hours: 21 }],
  weeks: [{ start: '2026-10-05', visits: 4, hit_hours: 3, watched_hours: 147, pct: 2, low: 1, high: 5 }], sample: { watched_hours: 147, hit_hours: 3, visits: 4, days: 7, confidence: 'limited', text: '4 visits in 147 hours a camera watched.' },
  cameras: Array.from({ length: 10 }, (_, i) => ({ camera: `c${i}`, name: `Stand ${i}`, property_id: 1, watched_hours: 100, hit_hours: i, pct: i, low: 0, high: 20, visits: i })),
  spots: [{ key: 'v1', name: 'Stand 0 and Stand 1', cameras: ['c0', 'c1'], watched_hours: 100, hit_hours: 4, pct: 4, low: 1, high: 9, visits: 4 }],
  changes: [{ date: '2026-10-07T09:00:00', kind: 'moved', text: 'Stand 1 was moved' }], encounters: { text: '1 of 4 visits was seen twice.' }, ...o,
});
let reply: (q: URLSearchParams) => { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;
let forecast: any = {};
let asked: string[] = [];
const PROPS = [{ property_id: 1, name: 'Home', cameras: [{ camera: 'c0', name: 'Stand 0' }, { camera: 'c1', name: 'Stand 1' }] }, { property_id: 2, name: 'Far', cameras: [{ camera: 'z', name: 'Pond' }] }];
const settle = async () => { for (let i = 0; i < 6; i++) await flushPromises(); };
function serve(role: 'admin' | 'share' = 'admin') {
  forecastServer.loaded = true;
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 'test-token', role } as any;
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const u = new URL(url), path = u.pathname.replace('/api/v1', '');
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (path === '/activity') {
      asked.push(u.search.slice(1));
      const r = await reply(u.searchParams);
      return json(r.body ?? { detail: 'Not Found' }, r.status ?? 200);
    }
    if (path === '/properties') return json(PROPS);
    if (path === '/forecast') return json(forecast);
    if (path === '/whoami') return json({ role });
    return json({ detail: 'Not Found' }, 404);
  }));
}
async function show(role: 'admin' | 'share' = 'admin') {
  serve(role);
  const w = mount(ForecastActivityPage);
  await settle();
  return w;
}
beforeEach(() => {
  reply = (q) => ({ body: answer(q.get('animal')!) });
  asked = [];
  route.query = {};
  pushed.length = enter.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  forecastServer.pairing = null;
});

test('the charts: sample, confidence and what counts in words; unwatched is not zero; changes marked and listed', async () => {
  const w = await show();
  expect(w.get('[data-test=activity-sample]').text()).toBe('4 visits in 147 hours a camera watched.');
  expect(w.get('[data-test=activity-confidence]').text()).toBe('Limited confidence');
  expect(w.get('[data-test=activity-outcome]').text()).toContain('at least one deer photographed in the hour');
  const clock = w.get('[data-test=chart-clock]');
  expect(clock.get('[data-key="0"]').classes()).toContain('unwatched');
  expect(clock.get('[data-key="0"]').find('.ab-bar').exists()).toBe(false);
  expect(clock.get('[data-key="5"]').classes()).not.toContain('unwatched');
  expect(clock.get('[data-key="5"]').find('.ab-bar').exists()).toBe(true);
  const cells = w.findAll('[data-week] > i');
  expect([cells[0].classes(), cells[5].classes()]).toEqual([['no'], ['l0']]);
  expect(w.get('[data-week]').classes()).toContain('changed');
  expect(w.findAll('[data-test=chart-days] [data-test=bar-mark]')).toHaveLength(1);
  expect(w.findAll('[data-test=chart-weeks] [data-test=bar-mark]')).toHaveLength(1);
  expect(w.get('[data-test=activity-changes]').text()).toContain('Stand 1 was moved');
  expect(w.text()).toContain('Check your state’s regulations');
});

test('read with the keyboard and with ‹ ›: the words are shown and read out; the numbers are in a table', async () => {
  const w = await show();
  const c = w.get('[data-test=chart-clock]'), plot = c.get('[data-test=bars-plot]');
  expect(c.get('[data-test=readout]').text()).toContain('Tap or point at a bar');
  await plot.trigger('keydown', { key: 'Home' });
  expect(c.get('[data-test=readout]').text()).toContain('12–1 AM: No camera watched then.');
  for (let i = 0; i < 6; i++) await c.get('[data-test=readout-next]').trigger('click');
  expect(plot.attributes('aria-valuetext')).toBe('6–7 AM: 8% of the hours, likely 0 to 12%. 14 of 170 watched hours.');
  const heat = w.get('[data-test=heatmap]');
  await heat.get('[data-test=heat-grid]').trigger('keydown', { key: 'ArrowRight' });
  expect(heat.get('[data-test=readout]').text()).toMatch(/Week of Oct 5.*12–1 AM: no camera watched then\..*Stand 1 was moved/s);
  const d = w.findAll('[data-test=numbers]')[0];
  expect(d.find('table').exists()).toBe(false);
  (d.element as HTMLDetailsElement).open = true;
  await d.trigger('toggle');
  expect(d.findAll('tbody tr')).toHaveLength(24);
  expect(d.findAll('tbody tr')[6].text()).toContain('14 of 170');
});

test('the filters are sent; the old charts stay while loading, and a late answer for an old choice is dropped', async () => {
  const w = await show();
  expect(asked).toEqual(['animal=deer_all']);
  let slow!: (r: any) => void;
  reply = (q) => (q.get('animal') === 'buck' ? new Promise((r) => (slow = r)) : { body: answer('deer_all', { sample: { watched_hours: 9, text: 'Just the spot.' } }) });
  await w.get('[data-test=activity-animal]').setValue('buck');
  await settle();
  expect(w.get('[data-test=activity-charts]').classes()).toContain('busy');
  expect(w.find('[data-test=activity-sample]').exists()).toBe(true);
  await w.get('[data-test=activity-animal]').setValue('deer_all');
  await w.get('[data-test=activity-place]').setValue('s:v1');
  await settle();
  slow({ body: answer('buck', { sample: { watched_hours: 9, text: 'LATE' } }) });
  await settle();
  expect(w.get('[data-test=activity-sample]').text()).toBe('Just the spot.');
  expect(asked.at(-1)).toBe('animal=deer_all&spot=v1');
  // a property without that site: back to all its cameras
  await w.get('[data-test=activity-property]').setValue('2');
  await settle();
  expect(asked.at(-1)).toBe('animal=deer_all&property=2');
  expect(w.get('[data-test=activity-place]').text()).toContain('Pond');
  expect(w.get('[data-test=activity-place]').text()).not.toContain('Stand 0');
});

test('many cameras: eight at first, all on a tap', async () => {
  const w = await show();
  expect(w.findAll('[data-test=stats-cameras] tbody tr')).toHaveLength(8);
  await w.get('[data-test=cameras-all]').trigger('click');
  expect(w.findAll('[data-test=stats-cameras] tbody tr')).toHaveLength(10);
  expect(w.get('[data-test=stats-spots]').text()).toContain('likely 1 to 9%');
});

test('empty, an older server, an error with Try again, and a share key', async () => {
  reply = () => ({ body: { clock: [], heatmap: [] } });
  expect((await show()).get('[data-test=activity-empty]').text()).toContain('No watched hours yet');
  reply = () => ({ status: 404 });
  expect((await show()).get('[data-test=activity-old]').text()).toContain('needs an update');
  reply = () => ({ status: 500 });
  const w = await show();
  expect(w.find('[data-test=activity-charts]').exists()).toBe(false);
  reply = () => ({ body: answer() });
  await w.get('[data-test=activity-error] button').trigger('click');
  await settle();
  expect(w.find('[data-test=activity-error]').exists()).toBe(false);
  expect(w.find('[data-test=activity-charts]').exists()).toBe(true);
  asked = [];
  const g = await show('share');
  expect(g.find('[data-test=activity-owner-only]').exists()).toBe(true);
  expect(asked).toEqual([]);
});

test('a failed change of filter never shows the old numbers under the new name; a failed refresh keeps them', async () => {
  const w = await show();
  reply = () => ({ status: 500 });
  await enter.at(-1)!();
  await settle();
  expect(w.find('[data-test=activity-error]').exists()).toBe(true);
  expect(w.find('[data-test=activity-charts]').exists()).toBe(true);
  await w.get('[data-test=activity-animal]').setValue('buck');
  await settle();
  expect(w.find('[data-test=activity-charts]').exists()).toBe(false);
  expect((w.get('[data-test=activity-animal]').element as HTMLSelectElement).value).toBe('buck');
});

test('opened for an animal that is gone: any deer, and it says so; an older server is still told apart', async () => {
  route.query = { animal: 'coyote' };
  reply = (q) => (q.get('animal') === 'coyote' ? { status: 404 } : { body: answer(q.get('animal')!) });
  const w = await show();
  expect(asked).toEqual(['animal=coyote', 'animal=deer_all']);
  expect(w.find('[data-test=activity-old]').exists()).toBe(false);
  expect(w.get('[data-test=activity-notice]').text()).toContain('any deer');
  asked = [];
  reply = () => ({ status: 404 });
  const old = await show();
  expect(asked).toEqual(['animal=coyote', 'animal=deer_all']);
  expect(old.find('[data-test=activity-old]').exists()).toBe(true);
});

test('opened for a camera that is gone: everything, and it says so; another server starts clean', async () => {
  route.query = { animal: 'buck', property: '1', camera: 'gone' };
  reply = (q) => (q.get('camera') === 'gone' ? { status: 404 } : { body: answer(q.get('animal')!) });
  const w = await show();
  expect(asked).toEqual(['animal=buck&property=1&camera=gone', 'animal=buck']);
  expect(w.get('[data-test=activity-notice]').text()).toContain('isn’t on your server any more');
  route.query = {};
  forecastServer.pairing = { url: 'https://other.example.com', token: 't2', role: 'admin' } as any;
  let done!: (r: any) => void;
  reply = () => new Promise((r) => (done = r));
  void enter.at(-1)!();
  await settle();
  expect(w.find('[data-test=activity-charts]').exists()).toBe(false);
  expect(w.find('[data-test=activity-notice]').exists()).toBe(false);
  done({ body: answer() });
  await settle();
  expect(asked.at(-1)).toBe('animal=deer_all');
});

// ---------------------------------------------------------------- the Forecast page

const soon = (k: number, hour: number) => {
  const d = new Date();
  return localIso(new Date(d.getFullYear(), d.getMonth(), d.getDate() + k, hour));
};
const hourly = (o = {}) => ({
  outcome: 'at least one deer on camera in the hour', source: 'model', source_text: 'From the forecast model: light.', confidence: 'limited', confidence_why: ['Only 6 weeks so far.'], usual_days: 40, current_days: 10, changed: true, held: null,
  hours: [1, 2].flatMap((k) => [6, 7].map((x) => ({ ts: soon(k, x), pct: 10 * k + x, low: 5, high: 40, usual: 9 }))), ...o,
});
async function page(o: any, role: 'admin' | 'share' = 'admin', animal: any = {}) {
  serve(role);
  forecast = { status: 'ok', hours: [], notes: [], animals: { deer_all: { name: 'Any deer', usual: 0.05, windows: [], hours: [], ...animal } }, ...o };
  const w = mount(ForecastPage);
  await settle();
  return w;
}

test('hour by hour: the range leads, prediction and usual apart, the source and confidence said, the day changed', async () => {
  const w = await page({}, 'admin', { hourly: hourly() });
  const c = w.get('[data-test=hour-chances]');
  expect(c.get('[data-test=hourly-top]').text()).toBe('Highest at 7–8 AM: likely 5 to 40%');
  expect(c.text()).toContain('An estimate, not a promise');
  expect(c.get('[data-test=hourly-basis]').text()).toMatch(/Limited confidence.*From the forecast model.*Season’s history40 daysCurrent camera history10 daysConditionsChanged recently.*Only 6 weeks so far/s);
  expect(c.text()).toContain('The chance of at least one deer on camera in the hour');
  expect(c.text()).toContain('about a new visit beginning');
  expect(c.get('[data-key="6"]').findAll('.ab-range, .ab-est, .ab-usual')).toHaveLength(3);
  expect(c.get('[data-key="8"]').classes()).toContain('blank');
  const first = c.get('[data-test=hourly-day]').text();
  await c.get('[data-test=hourly-next]').trigger('click');
  expect(c.get('[data-test=hourly-day]').text()).not.toBe(first);
  expect(c.get('[data-test=hourly-next]').attributes('disabled')).toBeDefined();
});

test('from history only: drawn apart from a prediction; no hours: why; an older server: nothing new at all', async () => {
  const h = hourlyOf(hourly({ source: 'history', source_text: 'From your history: lately' }), null, new Date())!;
  expect(mount(HourChances, { props: { data: h } }).get('[data-test=bars]').classes()).toContain('history');
  expect((await page({}, 'admin', { hourly: null, hourly_note: 'Too few visits.' })).get('[data-test=hourly-note]').text()).toBe('Too few visits.');
  const w = await page({});
  for (const t of ['hour-chances', 'recalibrating', 'fresh-row']) expect(w.find(`[data-test=${t}]`).exists()).toBe(false);
  await w.get('[data-test=menu-button]').trigger('click');
  expect(w.find('[data-test=activity-row]').exists()).toBe(false);
});

test('recalibrating takes the place of the setup-changed banner; freshness and the charts for the owner only', async () => {
  const o = {
    setup_changed: { text: 'A camera was moved.' }, recalibrating: { text: 'Historical estimates are being recalibrated.', days_in: 3, days_needed: 14 }, event_kinds: ['off'],
    freshness: [{ property_id: 1, property: 'Home', cameras: 2, running: 1, watched_7d_pct: 80, last_photo: null, last_received: null }],
  };
  const w = await page(o);
  expect(w.get('[data-test=recalibrating]').text()).toContain('Day 3 of 14.');
  expect(w.find('[data-test=setup-changed]').exists()).toBe(false);
  expect(w.get('[data-test=fresh-row]').text()).toContain('1 of 2 cameras running · watched 80% of the last 7 days');
  await w.get('[data-test=fresh-check]').trigger('click');
  expect(pushed.at(-1)).toBe('/forecast/check');
  await w.get('[data-test=menu-button]').trigger('click');
  await w.get('[data-test=activity-row]').trigger('click');
  expect(pushed.at(-1)).toBe('/forecast/activity?animal=deer_all');
  const g = await page(o, 'share');
  expect(g.find('[data-test=recalibrating]').exists()).toBe(true);
  expect(g.find('[data-test=fresh-row]').exists()).toBe(false);
  await g.get('[data-test=menu-button]').trigger('click');
  expect(g.find('[data-test=activity-row]').exists()).toBe(false);
});
