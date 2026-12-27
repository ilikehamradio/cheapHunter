// The camera picker on the forecast screen, and its Activity entry (the Season log, which took over Recent activity).
// Ionic's page plumbing is stubbed; the fake server, keys and data are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[] }));
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }));
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', { class: name }, slots.default?.()) });
  return {
    onIonViewWillEnter: (f: () => void) => onMounted(f),
    onIonViewDidLeave: () => {},
    useBackButton: () => ({ unregister: () => {} }),
    useIonRouter: () => ({ push: (p: string) => nav.pushed.push(p), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
    IonRefresher: pass('ion-refresher'),
    IonRefresherContent: pass('ion-refresher-content'),
    alertController: { create: vi.fn(async () => ({ present: async () => {}, onDidDismiss: async () => ({ role: 'cancel' }) })) },
    toastController: { create: vi.fn() },
    actionSheetController: { create: vi.fn() },
  };
});
vi.mock('vue-router', () => ({ useRoute: () => route }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.overlay?.(), slots.default?.()]) }),
}));

import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import ForecastPage from '../../src/views/ForecastPage.vue';

const URL_ = 'https://forecast.example.com';
const ALL = [
  { property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Water hole' }, { camera: 'cam-b', name: 'Trail' }] },
  { property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Meadow' }] },
];
/** Tomorrow (local date): the fixture's best sit is always still ahead, whatever day the tests run. */
const TOMORROW = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
const forecast = {
  status: 'ok',
  hours: [],
  animals: { deer_all: { name: 'Any deer', usual: 0.05, windows: [{ start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.42 }], hours: [] } },
};
/** What each made-up key is. */
const KEYS: Record<string, any> = {
  'test-token': { role: 'admin' },
  'chs_forecast-only': { role: 'share', scopes: ['forecast'], properties: [1], cameras: null },
  'chs_one-camera': { role: 'share', scopes: ['forecast', 'activity'], properties: null, cameras: ['cam-c'] },
  'chs_two-cameras': { role: 'share', scopes: ['forecast', 'activity'], properties: [1], cameras: null },
};
const visible = (who: any) =>
  who.role === 'admin' || (!who.properties && !who.cameras)
    ? ALL
    : ALL.map((p) => ({ ...p, cameras: p.cameras.filter((c) => who.properties?.includes(p.property_id) || who.cameras?.includes(c.camera)) })).filter((p) => p.cameras.length);
let calls: string[] = [];
let revoked = false;

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  calls = [];
  revoked = false;
  nav.pushed.length = 0;
  route.query = {};
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    calls.push(u.pathname + u.search);
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    const who = KEYS[(init.headers?.Authorization ?? '').replace('Bearer ', '')];
    if (!who || revoked) return res(401, { detail: 'invalid or revoked token' });
    if (u.pathname === '/api/v1/whoami') return res(200, who);
    if (u.pathname === '/api/v1/properties') return res(200, visible(who));
    if (u.pathname === '/api/v1/forecast') return res(200, forecast);
    if (u.pathname === '/api/v1/status') return who.role === 'admin' ? res(200, { cameras: [] }) : res(403, {});
    if (u.pathname === '/api/v1/visits' || u.pathname === '/api/v1/sightings') {
      if (who.role !== 'admin' && !who.scopes.includes('activity')) return res(403, { detail: 'this key has no activity scope' });
      return u.pathname === '/api/v1/visits'
        ? res(200, [{ visit_id: 9, property_id: 2, start_ts: '2026-12-19T17:00:00', end_ts: '2026-12-19T17:06:00', animals_max: { doe: 2 }, cameras: ['cam-c'], photo_url: 'https://forecast.example.com/p.jpg' }])
        : res(200, [{ label: 'doe', camera: 'cam-c', thumbnail: 'data:image/jpeg;base64,AAAA' }]);
    }
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));
async function show(c: any) {
  const w = mount(c);
  mounted.push(w);
  for (let i = 0; i < 4; i++) await flushPromises();
  return w;
}
const openMenu = (w: any) => w.get('[data-test="menu-button"]').trigger('click');
const chip = (w: any, label: string) => w.findAll('button.chip').find((b: any) => b.text() === label);
/** The forecast screen's one Cameras picker (places and cameras): pick the option with this text. */
const pick = async (w: any, label: string) => {
  const sel = w.get('[data-test=pick-cameras]');
  const opt = sel.findAll('option').find((o: any) => o.text() === label);
  await sel.setValue(opt.element.value);
};

describe('camera picker', () => {
  test('opened for one camera (a linked spot\'s "Open in Forecast"): that camera is picked', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    route.query = { camera: 'cam-b', property: '1' };
    await show(ForecastPage);
    expect(calls).toContain('/api/v1/forecast?cameras=cam-b');
  });

  test('admin: one Cameras picker for every place and camera, and asks the server for the choice', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastPage);
    expect(w.text()).toContain('All properties');
    expect(w.text()).toContain('Meadow');
    await pick(w, 'All cameras at South tract');
    await flushPromises();
    expect(calls).toContain('/api/v1/forecast?properties=2');
    await pick(w, 'All cameras at North tract');
    await flushPromises();
    expect(calls).toContain('/api/v1/forecast?properties=1');
    // the other places stay in the list: one picker, the way back is right there
    expect(w.get('[data-test=pick-cameras]').text()).toContain('Meadow');
    await pick(w, 'Trail');
    await flushPromises();
    expect(calls).toContain('/api/v1/forecast?cameras=cam-b');
  });

  test('a share key limited to one camera sees no picker and no other camera', async () => {
    await pair(manualPairing(URL_, 'chs_one-camera'));
    const w = await show(ForecastPage);
    expect(w.text()).not.toContain('All cameras');
    expect(w.text()).not.toMatch(/Water hole|Trail|North tract/);
  });

  test("a share key's picker lists only the cameras it may see", async () => {
    await pair(manualPairing(URL_, 'chs_two-cameras'));
    const w = await show(ForecastPage);
    expect(w.text()).toContain('All cameras');
    expect(w.text()).toContain('Water hole');
    expect(w.text()).not.toContain('Meadow');
  });
});

describe('activity entry on the forecast screen', () => {
  test('hidden for a forecast-only key, and nothing asked of /visits or /sightings', async () => {
    await pair(manualPairing(URL_, 'chs_forecast-only'));
    const w = await show(ForecastPage);
    expect(w.text()).toContain('4 times better than usual');
    await openMenu(w);
    expect(w.text()).not.toContain('Season log');
    expect(w.find('[data-test="season-row"]').exists()).toBe(false);
    expect(calls.some((c) => /visits|sightings|season/.test(c))).toBe(false);
  });

  test('shown for admins and activity keys; opens with the current selection, fetching nothing until then', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastPage);
    expect(calls.some((c) => /visits|sightings|season/.test(c))).toBe(false);
    await pick(w, 'All cameras at North tract');
    await flushPromises();
    await openMenu(w);
    await w.get('[data-test="season-row"]').trigger('click');
    expect(nav.pushed).toEqual(['/forecast/season?property=1']);
  });

  test('one activity screen: no Recent activity row any more, the Season log row names the last 14 days', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastPage);
    await openMenu(w);
    const rows = w.get('[data-test="menu"]').findAll('button.row').map((b: any) => b.text());
    expect(rows.some((t: string) => /Recent activity/.test(t))).toBe(false);
    expect(rows.filter((t: string) => /Season log/.test(t))).toHaveLength(1);
    expect(w.get('[data-test="season-row"]').text()).toContain('The last 14 days, or any days you pick');
  });
});
