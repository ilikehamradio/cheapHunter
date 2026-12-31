// The "Cameras and accuracy" screen, and the Forecast page's link to it (a fake server; cameras and counts made up).
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const pushed = vi.hoisted(() => [] as string[]);
const toasts = vi.hoisted(() => [] as string[]);
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return { IonRefresher: pass('r'), IonRefresherContent: pass('rc'), onIonViewWillEnter: (f: () => void) => onMounted(f), useIonRouter: () => ({ push: (p: string) => pushed.push(p), canGoBack: () => false }) };
});
vi.mock('../../src/composables/dialogs', () => ({ showAlert: vi.fn(async (_: string, m: string) => void toasts.push(m)), toast: vi.fn(async (m: string) => void toasts.push(m)), confirmDialog: vi.fn(async () => true) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({ default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.default?.()]) }) }));

import DayChance from '../../src/components/DayChance.vue';
import { dayChanceOf } from '../../src/lib/accuracy';
import { forecastServer } from '../../src/lib/forecastServer';
import ForecastCheckPage from '../../src/views/ForecastCheckPage.vue';

const cam = (id: string, name: string, state = 'running') => ({
  camera: id, name, property_id: 1, state, state_text: 'x', photos: 5, first_photo: '2026-10-01T00:00:00', last_photo: '2026-10-06T07:30:00', last_received: null, hours: 10, covered_pct: 40, animal_hours: 2,
  segments: [{ start: '2026-10-01T00:00:00', end: '2026-10-06T00:00:00' }], gaps: [], events: [],
});
let cams: unknown[] = [];
let calls: { method: string; path: string; body: any }[] = [];
let status = 200;
const animals = { deer_all: { name: 'Any deer', honest: { bss: 0.03, low: -0.1, high: 0.1, brier: 0.14, weeks: 9 }, baselines: { season: 0.15 }, calibration: [{ from: 0, to: 0.1, n: 9, said: 0.05, seen: 0.04 }] }, buck: { name: 'Buck' } };
async function show(role: 'admin' | 'share' = 'admin') {
  forecastServer.loaded = true;
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 'test-token', role } as any;
  vi.stubGlobal('fetch', vi.fn(async (url: string, o: any = {}) => {
    const path = new URL(url).pathname.replace('/api/v1', '');
    calls.push({ method: o.method ?? 'GET', path, body: o.body ? JSON.parse(o.body) : null });
    const body = path === '/coverage' ? { from: '2026-10-01T00:00:00', to: '2026-10-11T00:00:00', cameras: cams, properties: [], feeders: [] } : path === '/forecast/check' ? { animals } : path === '/refills' && (o.method ?? 'GET') === 'GET' ? Array.from({ length: 12 }, (_, i) => ({ refill_id: i + 1, ts: '2026-10-02T08:00:00', camera: 'c1', kind: 'off', note: '' })) : {};
    return new Response(JSON.stringify(status === 200 ? body : { detail: 'no' }), { status, headers: { 'Content-Type': 'application/json' } });
  }));
  const w = mount(ForecastCheckPage);
  await flushPromises();
  await flushPromises();
  return w;
}
beforeEach(() => {
  cams = [cam('c1', 'Creek', 'quiet'), cam('c2', 'Ridge')];
  calls = [];
  status = 200;
  pushed.length = toasts.length = 0;
});
afterEach(() => {
  vi.unstubAllGlobals();
  forecastServer.pairing = null;
});

test('a silent camera: opened in place, It stopped starts at its last photo, saved for that camera, then read again', async () => {
  const w = await show();
  expect(w.get('[data-test=cov-lead]').text()).toContain('1 of 2 cameras are sending photos');
  const c = w.get('[data-test=cam-c1]');
  expect(c.find('[data-test=cam-more]').exists()).toBe(false);
  await c.get('[data-test=cam-open]').trigger('click');
  expect(c.get('[data-test=cam-open]').attributes('aria-expanded')).toBe('true');
  await c.get('[data-test=cam-stopped]').trigger('click');
  expect((c.get('[data-test=visit-time]').element as HTMLInputElement).value).toBe('2026-10-06T07:30');
  expect(c.text()).toContain('When did it stop?');
  // folded and opened again: what was typed stays
  await c.get('[data-test=visit-note]').setValue('dead batteries');
  await c.get('[data-test=cam-open]').trigger('click');
  await c.get('[data-test=cam-open]').trigger('click');
  expect((c.get('[data-test=visit-note]').element as HTMLInputElement).value).toBe('dead batteries');
  calls = [];
  await c.get('[data-test=visit-save]').trigger('click');
  await flushPromises();
  expect(calls[0]).toMatchObject({ method: 'POST', path: '/refills', body: { ts: '2026-10-06T07:30:00', camera: 'c1', kind: 'off', note: 'dead batteries', property_id: 1 } });
  expect(calls.some((x) => x.path === '/coverage')).toBe(true);
  expect(toasts[0]).toContain('Creek stopped');
  expect(c.find('[data-test=visit-form]').exists()).toBe(false);
});

test('Log a change on a silent camera is about now; only Found it stopped starts at the last photo; a time picked stays', async () => {
  const w = await show();
  const c = w.get('[data-test=cam-c1]');
  await c.get('[data-test=cam-open]').trigger('click');
  await c.get('[data-test=cam-log]').trigger('click');
  const box = () => (c.get('[data-test=visit-time]').element as HTMLInputElement).value;
  const kind = (t: string) => c.findAll('[data-test=visit-kind] button').find((b) => b.text() === t)!.trigger('click');
  expect(box()).not.toBe('2026-10-06T07:30');
  await kind('Found it stopped');
  expect(box()).toBe('2026-10-06T07:30');
  await kind('Got it running again');
  expect(box()).not.toBe('2026-10-06T07:30');
  await c.get('[data-test=visit-time]').setValue('2026-10-08T12:00');
  await kind('Found it stopped');
  expect(box()).toBe('2026-10-08T12:00');
  // two forms open: each group keeps its own label
  const d = w.get('[data-test=cam-c2]');
  await d.get('[data-test=cam-open]').trigger('click');
  await d.get('[data-test=cam-log]').trigger('click');
  const ids = w.findAll('[id^=visit-]').map((x) => x.attributes('id'));
  expect(ids).toHaveLength(6);
  expect(new Set(ids).size).toBe(6);
});

test('a running camera has no “It stopped” shortcut, and every camera reaches its season log', async () => {
  const w = await show();
  const c = w.get('[data-test=cam-c2]');
  await c.get('[data-test=cam-open]').trigger('click');
  expect(c.find('[data-test=cam-stopped]').exists()).toBe(false);
  await c.get('[data-test=cam-season]').trigger('click');
  expect(pushed).toEqual(['/forecast/season?property=1&camera=c2']);
});

test('the log: eight at first, all on a tap, one deleted', async () => {
  const w = await show();
  expect(w.findAll('.log .del')).toHaveLength(8);
  await w.get('[data-test=log-all]').trigger('click');
  expect(w.findAll('.log .del')).toHaveLength(12);
  await w.get('[data-test=log-12] .del').trigger('click');
  await flushPromises();
  expect(calls.some((x) => x.method === 'DELETE' && x.path === '/refills/12')).toBe(true);
});

test('the verdict follows the animal picked', async () => {
  const w = await show();
  expect(w.get('[data-test=check-verdict]').text()).toContain('could be luck');
  expect(w.findAll('[data-test=check-against] tbody tr')).toHaveLength(2);
  await w.get('[data-test=check-animal]').setValue('buck');
  expect(w.get('[data-test=check-verdict]').text()).toContain('Not checked yet');
  expect(w.find('[data-test=said-seen]').exists()).toBe(false);
});

test('no cameras yet, an older server, an error, and a share key: said in words, with a way on', async () => {
  cams = [];
  expect((await show()).get('[data-test=cov-lead]').text()).toContain('No cameras yet');
  status = 404;
  expect((await show()).find('[data-test=check-old]').exists()).toBe(true);
  status = 500;
  expect((await show()).get('[data-test=check-error]').text()).toContain('Try again');
  calls = [];
  const g = await show('share');
  expect(g.find('[data-test=check-owner-only]').exists()).toBe(true);
  expect(calls).toEqual([]);                                                       // nothing is asked for
});

test('the day chance: the % is the forecast, the count is what was seen; a note stands in when there is none', () => {
  const x = { pct: 56, low: 45, high: 66, hits: 10, days: 21, property: 'Home', check: { tested_days: 75, said: 0.77, seen: 0.68 } };
  const w = mount(DayChance, { props: { data: dayChanceOf({ daylight: x, all_day: { ...x, pct: 89, low: 85, high: 93 } })!, showProperty: true } });
  expect(w.get('[data-test=day-daylight]').text()).toMatch(/At least one visit during shooting light.*Observed on 10 of the last 21 days with full coverage.*Home.*56%.*likely 45 to 66%/s);
  expect(w.get('[data-test=day-all_day]').text()).toMatch(/At least one visit in 24 hours.*89%/s);
  expect(w.text()).toContain('includes daytime and nighttime visits');
  expect(mount(DayChance, { props: { data: dayChanceOf(null, 'Mixed up.')! } }).text()).toBe('Mixed up.');
});
