// The camera picker on the forecast screen and the Recent activity screen. Ionic's page plumbing is stubbed; the
// fake server, keys and data are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted, reactive } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[] }));
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }));
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', { class: name }, slots.default?.()) });
  return {
    onIonViewWillEnter: (f: () => void) => onMounted(f),
    onIonViewDidLeave: () => {},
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
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { ACTIVITY_NOTICE, forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import ForecastActivityPage from '../../src/views/ForecastActivityPage.vue';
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
    expect(w.text()).toContain('42%');
    expect(w.text()).not.toContain('Recent activity');
    expect(calls.some((c) => /visits|sightings/.test(c))).toBe(false);
  });

  test('shown for admins and activity keys; opens with the current selection, fetching nothing until then', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastPage);
    expect(calls.some((c) => /visits|sightings/.test(c))).toBe(false);
    await pick(w, 'All cameras at North tract');
    await flushPromises();
    await w.findAll('button.row').find((b: any) => b.text().includes('Recent activity'))!.trigger('click');
    expect(nav.pushed).toEqual(['/forecast/activity?property=1']);
  });
});

describe('Recent activity screen', () => {
  test('the state-law notice shows, with visits and counts as text only, never an image', async () => {
    await pair(manualPairing(URL_, 'chs_one-camera'));
    route.query = { camera: 'cam-c' };
    const w = await show(ForecastActivityPage);
    expect(w.text()).toContain(ACTIVITY_NOTICE);
    expect(w.text()).toContain('2 doe');
    expect(w.text()).toContain('Meadow');
    expect(w.text()).toContain('1 sighting');
    expect(w.text()).toContain('Doe'); // species capitalized in the counts, as elsewhere in the app
    expect(w.find('img').exists()).toBe(false);
    expect(w.html()).not.toMatch(/jpg|data:image|base64/);
    expect(calls.filter((c) => /visits|sightings/.test(c)).every((c) => c.includes('cameras=cam-c'))).toBe(true);
  });

  test('the heading names the selection: all cameras for the admin, a property, or the key\'s own cameras', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show(ForecastActivityPage);
    expect(w.text()).toContain('Last 14 days · All cameras');
    route.query = { property: '1' };
    w = await show(ForecastActivityPage);
    expect(w.text()).toContain('Last 14 days · North tract');
    expect(calls).toContain(calls.find((c) => c.startsWith('/api/v1/visits?properties=1&')));
    await pair(manualPairing(URL_, 'chs_two-cameras'));
    route.query = {};
    w = await show(ForecastActivityPage);
    expect(w.text()).toContain('Every camera this key can see');
  });

  test('a forecast-only key: the notice still shows, nothing is fetched', async () => {
    await pair(manualPairing(URL_, 'chs_forecast-only'));
    const w = await show(ForecastActivityPage);
    expect(w.text()).toContain(ACTIVITY_NOTICE);
    expect(w.text()).toContain('forecast only');
    expect(calls.some((c) => /visits|sightings/.test(c))).toBe(false);
  });

  test('a 403 from the server (scope taken away) is explained, with the notice', async () => {
    await pair(manualPairing(URL_, 'chs_one-camera'));
    KEYS['chs_one-camera'] = { ...KEYS['chs_one-camera'], scopes: ['forecast'] };
    forecastServer.pairing = reactive({ ...forecastServer.pairing!, scopes: ['forecast', 'activity'] }); // the phone still thinks it may
    try {
      const w = await show(ForecastActivityPage);
      expect(w.text()).toContain("isn't allowed to see activity");
      expect(w.text()).toContain(ACTIVITY_NOTICE);
    } finally {
      KEYS['chs_one-camera'] = { ...KEYS['chs_one-camera'], scopes: ['forecast', 'activity'] };
    }
  });

  test('a revoked key: a clear message and a way to pair again', async () => {
    await pair(manualPairing(URL_, 'chs_one-camera'));
    revoked = true;
    const w = await show(ForecastActivityPage);
    expect(w.text()).toContain('no longer accepts this key');
    expect(w.text()).toContain('Pair again');
    expect(w.text()).toContain(ACTIVITY_NOTICE);
  });
});
