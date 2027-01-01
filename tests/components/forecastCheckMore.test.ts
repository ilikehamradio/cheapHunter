// The newer server's parts of "Cameras and accuracy": quick actions, same spot, spots, weeks, what was tested (all made up).
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const toasts = vi.hoisted(() => [] as string[]);
const guard = vi.hoisted(() => ({ dirty: (): boolean => false }));
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return { IonRefresher: pass('r'), IonRefresherContent: pass('rc'), onIonViewWillEnter: (f: () => void) => onMounted(f), useIonRouter: () => ({ push: () => {}, canGoBack: () => false }) };
});
vi.mock('../../src/composables/dialogs', () => ({ showAlert: vi.fn(async (_: string, m: string) => void toasts.push(m)), toast: vi.fn(async (m: string) => void toasts.push(m)), confirmDialog: vi.fn(async () => true) }));
vi.mock('../../src/composables/unsaved', () => ({ useUnsaved: (d: () => boolean) => void (guard.dirty = d) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({ default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.default?.()]) }) }));

import { forecastServer } from '../../src/lib/forecastServer';
import ForecastCheckPage from '../../src/views/ForecastCheckPage.vue';

const cam = (id: string, name: string, state = 'running', o: object = {}) => ({
  camera: id, name, property_id: 1, state, state_text: 'x', photos: 5, first_photo: '2026-10-01T00:00:00', last_photo: '2026-10-06T07:30:00', last_received: null, hours: 10, covered_pct: 40,
  segments: [], gaps: [], events: [], delivery: 'live', reliability: { outages: 0 }, ...o,
});
const spot = (cameras: string[]) => ({ key: cameras.join('+'), name: cameras.join(' and '), property_id: 1, cameras, hours: 100, covered_pct: 80, bridged_hours: 7, state: 'running', segments: [], gaps: [] });
const week = (start: string, said = 0.2) => ({ start, said, seen: 0.1, hours: 100, error: 0.1, usual_error: 0.12 });
const place = (key: string) => ({ camera: key, key, name: key, hours: 100, said: 0.2, seen: 0.1, low: 0.05, high: 0.15 });
let cams: unknown[], spots: unknown, animal: Record<string, unknown>, fail: Record<string, number>, calls: { method: string; path: string; body: any }[];
let w: VueWrapper;
async function show() {
  forecastServer.loaded = true;
  forecastServer.pairing = { url: 'https://forecast.example.com', token: 'test-token', role: 'admin' } as any;
  vi.stubGlobal('fetch', vi.fn(async (url: string, o: any = {}) => {
    const path = new URL(url).pathname.replace('/api/v1', ''), method = o.method ?? 'GET';
    calls.push({ method, path, body: o.body ? JSON.parse(o.body) : null });
    const body: any = {
      '/coverage': { from: '2026-10-01T00:00:00', to: '2026-10-11T00:00:00', cameras: cams, properties: [], feeders: [], spots, changes: [{ date: '2026-10-13', text: 'Creek was moved' }] },
      '/forecast/check': { animals: { deer_all: { name: 'Any deer', ...animal } } }, '/refills': [],
      '/camera-views': { groups: [], cameras: { c1: { view: 'auto', group: null }, c2: { view: 'auto', group: null } } }, '/cameras/c1/view': { groups: [], cameras: {} },
    }[path] ?? {};
    return new Response(JSON.stringify(fail[path] ? { detail: 'no' } : body), { status: fail[path] ?? 200, headers: { 'Content-Type': 'application/json' } });
  }));
  w = mount(ForecastCheckPage, { attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return w;
}
beforeEach(() => {
  // The response fixtures are dated October 2026, not relative to the runner.
  // Keep async UI timers real so mounting and flushPromises still work.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 10, 15, 12));
  cams = [cam('c1', 'Creek', 'quiet'), cam('c2', 'Ridge')];
  spots = [spot(['c1']), spot(['c2'])];
  animal = {};
  fail = {};
  calls = [];
  toasts.length = 0;
});
afterEach(() => {
  w?.unmount();
  vi.unstubAllGlobals();
  forecastServer.pairing = null;
  vi.useRealTimers();
});
const open = async (id: string) => {
  const c = w.get(`[data-test=cam-${id}]`);
  await c.get('[data-test=cam-open]').trigger('click');
  return c;
};

test('a silent camera asks why; No signal starts at its last photo and is saved as such', async () => {
  await show();
  expect(w.get('[data-test=glance-cameras]').text()).toContain('1 of 2 sending photos. Silent: Creek');
  const c = await open('c1');
  expect(c.text()).toContain('Do you know why it’s silent?');
  await c.get('[data-test=quick-signal]').trigger('click');
  await flushPromises();
  expect(c.text()).toContain('When did it lose its signal?');
  expect((c.get('[data-test=visit-time]').element as HTMLInputElement).value).toBe('2026-10-06T07:30');
  await c.get('[data-test=visit-save]').trigger('click');
  await flushPromises();
  expect(calls.find((x) => x.method === 'POST')).toMatchObject({ path: '/refills', body: { camera: 'c1', kind: 'signal', ts: '2026-10-06T07:30:00' } });
  expect(toasts[0]).toContain('Creek lost its signal');
  expect(document.activeElement).toBe(c.get('[data-test=cam-open]').element);
});

test('every quick action picks its kind; a stopped camera is offered Running again', async () => {
  cams = [cam('c1', 'Creek', 'off'), cam('c2', 'Ridge')];
  await show();
  const c = await open('c2');
  for (const [k, label] of [['off', 'Found it stopped'], ['awaiting', 'Its card is still in it'], ['removed', 'Took the camera down'], ['moved', 'Moved or re-aimed it']]) {
    await c.get(`[data-test=quick-${k}]`).trigger('click');
    expect(c.get('[data-test=visit-kind] [aria-pressed=true]').text()).toBe(label);
    await c.get('[data-test=visit-cancel]').trigger('click');
  }
  const d = await open('c1');
  expect(d.find('[data-test=quick-on]').exists()).toBe(true);
  expect(d.find('[data-test=quick-off]').exists()).toBe(false);
});

test('same spot, right there: read, changed, saved with the other camera, then read again', async () => {
  await show();
  const c = await open('c1');
  await c.get('[data-test=cam-spot]').trigger('click');
  await flushPromises();
  expect(guard.dirty()).toBe(false);
  await c.get('[data-test=cam-same-same]').setValue(true);
  expect(guard.dirty()).toBe(true);
  await c.get('[data-test=spot-form]').trigger('submit');
  expect(c.get('[data-test=spot-problem]').text()).toContain('Check at least one camera');
  await c.get('[data-test=cam-same-with-c2]').setValue(true);
  // folding keeps it
  await c.get('[data-test=cam-open]').trigger('click');
  await c.get('[data-test=cam-open]').trigger('click');
  expect((c.get('[data-test=cam-same-with-c2]').element as HTMLInputElement).checked).toBe(true);
  fail['/cameras/c1/view'] = 500;
  await c.get('[data-test=spot-form]').trigger('submit');
  await flushPromises();
  expect(c.get('[data-test=spot-problem]').text()).toMatch(/^Not saved/);
  fail = {};
  calls = [];
  await c.get('[data-test=spot-form]').trigger('submit');
  await flushPromises();
  expect(calls[0]).toMatchObject({ method: 'PUT', path: '/cameras/c1/view', body: { view: 'same', with: ['c2'] } });
  expect(calls.some((x) => x.path === '/coverage')).toBe(true);
  expect(c.find('[data-test=spot-form]').exists()).toBe(false);
});

test('same spot: couldn’t read it, Try again; closing it leaves a half-typed log alone', async () => {
  fail['/camera-views'] = 500;
  await show();
  const c = await open('c1');
  await c.get('[data-test=cam-log]').trigger('click');
  await c.get('[data-test=visit-note]').setValue('batteries');
  await c.get('[data-test=cam-spot]').trigger('click');
  await flushPromises();
  fail = {};
  await c.get('[data-test=spot-retry]').trigger('click');
  await flushPromises();
  await c.get('[data-test=spot-cancel]').trigger('click');
  expect((c.get('[data-test=visit-note]').element as HTMLInputElement).value).toBe('batteries');
});

test('an older server: no new kinds, no same spot, none of the new parts', async () => {
  spots = undefined;
  cams = [cam('c1', 'Creek', 'quiet', { reliability: undefined }), cam('c2', 'Ridge')];
  await show();
  const c = await open('c1');
  for (const t of ['quick-signal', 'quick-awaiting', 'cam-spot', 'cam-numbers']) expect(c.find(`[data-test=${t}]`).exists()).toBe(false);
  await c.get('[data-test=cam-log]').trigger('click');
  expect(c.get('[data-test=visit-kind]').text()).not.toContain('card is still in it');
  for (const t of ['spots', 'weekly', 'factors', 'by-camera', 'by-spot', 'check-drift']) expect(w.find(`[data-test=${t}]`).exists()).toBe(false);
});

test('spots: shared ones in full, the rest in a line; none shared says how', async () => {
  await show();
  expect(w.get('[data-test=spots]').text()).toContain('Each camera watches its own spot');
  w.unmount();
  cams = [...cams, cam('c3', 'Gate')];
  spots = [spot(['c1', 'c2']), spot(['c3'])];
  await show();
  expect(w.findAll('[data-test=spot]')).toHaveLength(1);
  expect(w.get('[data-test=spots]').text()).toMatch(/For 7 hours of them, one camera covered.*The other spot has one camera/s);
});

test.each([2026, 2027])('week by week in %i: the newest week is read out, arrow keys and a tap pick another, the table has them all', async (year) => {
  vi.setSystemTime(new Date(year, year === 2026 ? 10 : 0, 2, 12));
  animal = { weekly: [week('2026-10-05', 0.3), week('2026-10-12'), week('2026-10-26')], drift: { state: 'drifting', text: 'It says too much lately.' }, honest: { bss: 0.1, low: 0.05, weeks: 9 } };
  await show();
  expect(w.get('[data-test=check-drift]').text()).toBe('It says too much lately.');
  expect(w.get('[data-test=glance-forecast]').text()).toContain('its chances are off lately');
  const plot = w.get('[data-test=week-plot]');
  expect(w.get('[data-test=week-read]').text()).toContain('Week of Oct 26');
  await plot.trigger('keydown', { key: 'ArrowLeft' });
  const suffix = year === 2026 ? '' : ', 2026';
  expect(plot.attributes('aria-valuetext')).toBe(`Week of Oct 12${suffix}: said 20%, happened 10%, over 100 hours. Oct 13${suffix}: Creek was moved`);
  await plot.trigger('keydown', { key: 'Home' });
  expect(plot.attributes('aria-valuenow')).toBe('1');
  (plot.element as HTMLElement).getBoundingClientRect = () => ({ left: 0, width: 400 }) as DOMRect;
  await plot.trigger('click', { clientX: 250 });                                             // the empty week: the nearest one
  expect(w.get('[data-test=week-read]').text()).toMatch(/Oct (12|26)/);
  await plot.trigger('click', { clientX: 390 });
  expect(w.get('[data-test=week-read]').text()).toContain('Oct 26');
  expect(w.findAll('[data-test=weekly-table] tbody tr')).toHaveLength(3);
  expect(w.findAll('[data-test=week-plot]')[0].findAll('[data-test=week-change]')).toHaveLength(1);
});

test('too few weeks, what was tested, camera by camera and spot by spot', async () => {
  animal = {
    weekly: [week('2026-10-05')], by_camera: ['A', 'B', 'C', 'D', 'E'].map(place), by_spot: [{ ...place('S'), cameras: ['A', 'B'] }],
    factors: [{ key: 'wind', name: 'Wind', verdict: 'no_help', change_pct: 1 }, { key: 'light', name: 'Light', verdict: 'helps', in_use: true, change_pct: -3 }, { key: 'snow', name: 'Snow', verdict: 'no_data' }],
  };
  await show();
  expect(w.get('[data-test=weekly-few]').text()).toContain('1 of 3 weeks');
  expect(w.get('[data-test=factors]').text()).toMatch(/^What helps: light\. No help so far: wind\./);
  expect(w.get('[data-test=factor-light]').text()).toContain('In use · 3% less error with it');
  expect(w.get('[data-test=factors-waiting]').text()).toContain('Snow');
  expect(w.get('[data-test=by-camera]').text()).toContain('2 more');
  expect(w.get('[data-test=by-spot]').text()).toContain('2 cameras');
});

test('the check fails, the cameras stay; Try again brings it', async () => {
  fail['/forecast/check'] = 500;
  await show();
  expect(w.find('[data-test=cam-c1]').exists()).toBe(true);
  expect(w.find('[data-test=check-error]').exists()).toBe(false);
  const e = w.get('[data-test=check-part-error]');
  fail = {};
  await e.get('button').trigger('click');
  await flushPromises();
  expect(w.find('[data-test=check-part-error]').exists()).toBe(false);
  expect(w.find('[data-test=check-verdict]').exists()).toBe(true);
});

test('many cameras: eight at first, the silent ones among them, all on a tap', async () => {
  cams = [...Array.from({ length: 11 }, (_, i) => cam(`x${i}`, `Camera ${i}`)), cam('late', 'Late one', 'quiet')];
  await show();
  const seen = () => w.findAll('.cam').filter((c) => (c.element as HTMLElement).style.display !== 'none');
  expect(seen()).toHaveLength(8);
  expect(seen()[0].text()).toContain('Late one');
  await w.get('[data-test=cams-all]').trigger('click');
  expect(seen()).toHaveLength(12);
});
