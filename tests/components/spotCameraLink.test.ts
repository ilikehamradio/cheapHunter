/**
 * The spot editor's facing control and the optional link to a forecast-server camera, with real SQL and a fake
 * server. Everything works with no server paired. Keys, cameras and places are made up (the demo area only).
 */
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';

const router = vi.hoisted(() => ({ push: vi.fn(), back: vi.fn(), navigate: vi.fn(), canGoBack: () => true }));
vi.mock('@ionic/vue', async () => {
  const { defineComponent, h } = await import('vue');
  const slot = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', slots.default?.()) });
  return {
    IonBackButton: slot('IonBackButton'), IonButtons: slot('IonButtons'), IonContent: slot('IonContent'), IonHeader: slot('IonHeader'),
    IonPage: slot('IonPage'), IonTitle: slot('IonTitle'), IonToolbar: slot('IonToolbar'), IonFooter: slot('IonFooter'),
    useIonRouter: () => router,
    useBackButton: (_p: number, h: () => void) => { backHandler.fn = h; },
  };
});
const backHandler = vi.hoisted(() => ({ fn: null as null | (() => void) }));
const route = vi.hoisted(() => ({ params: { id: 'new' } as Record<string, string>, query: {} as Record<string, string> }));
vi.mock('vue-router', () => ({ useRoute: () => route }));
vi.mock('@capacitor/camera', () => ({ Camera: {}, MediaTypeSelection: { Photo: 'photo' } }));
vi.mock('../../src/lib/platform/location', () => ({ lastKnownFix: vi.fn(async () => null) }));
const dialogs = vi.hoisted(() => ({ confirmDialog: vi.fn(async (..._a: unknown[]) => true), showAlert: vi.fn(), toast: vi.fn(), choose: vi.fn(async (..._a: unknown[]) => 'discard'), promptDialog: vi.fn(async (..._a: unknown[]) => null as string | null) }));
vi.mock('../../src/composables/dialogs', () => dialogs);
vi.mock('../../src/composables/shareSpot', () => ({ shareSpot: vi.fn() }));
vi.mock('../../src/composables/mapApp', () => ({ openInMapApp: vi.fn() }));

import WaypointPage from '../../src/views/WaypointPage.vue';
import FacingEditor from '../../src/components/FacingEditor.vue';
import { getDb } from '../../src/lib/db';
import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import { draftWaypoint, getWaypoint, insertWaypoint } from '../../src/lib/markups';
import { WEB_PHOTOS_NOTE } from '../../src/lib/serverPhotos';

const URL_ = 'https://forecast.example.com';
const LAT = 33.3;
const LON = -108.45;
const NEAR = LAT + 0.00018; // ~20 m north
/** Extra fields for the made-up forecast's Any deer (a test sets them, the next one starts clean). */
let deerExtra: Record<string, unknown> = {};
const TOMORROW = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
const PROPS: any[] = [
  {
    property_id: 1, name: 'Demo tract',
    cameras: [
      { camera: 'cam-a', name: 'Creek cam', lat: NEAR, lon: LON, facing: 45, fov: 70 },
      { camera: 'cam-b', name: 'Ridge cam', lat: LAT + 0.01, lon: LON, facing: null, fov: null },
    ],
  },
];
const KEYS: Record<string, any> = {
  admin: { role: 'admin' },
  'share-a': { role: 'share', scopes: ['forecast', 'activity'], properties: null, cameras: ['cam-a'] },
};
let calls: { method: string; path: string; body?: any }[] = [];
let missing = new Set<string>();
/** The server's "which cameras watch the same spot" answer (null: an older server without it). */
let VIEWS: any = null;

beforeEach(async () => {
  router.push.mockClear();
  router.back.mockClear();
  dialogs.confirmDialog.mockClear();
  await Preferences.clear();
  Object.assign(forecastServer, { loaded: false, pairing: null, blocked: null });
  resetLaunchStateForTests();
  calls = [];
  missing = new Set();
  VIEWS = null;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const method = init.method ?? 'GET';
    calls.push({ method, path: u.pathname + u.search, body: init.body ? JSON.parse(init.body) : undefined });
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body, text: async () => JSON.stringify(body), headers: new Headers() });
    if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    const who = KEYS[(init.headers?.Authorization ?? '').replace('Bearer ', '')];
    if (!who) return res(401, {});
    if (u.pathname === '/api/v1/whoami') return res(200, who);
    if (u.pathname === '/api/v1/properties')
      return res(200, who.role === 'admin' ? PROPS : PROPS.map((p) => ({ ...p, cameras: p.cameras.filter((c: any) => who.cameras.includes(c.camera)).map(({ camera, name }: any) => ({ camera, name })) })));
    const cam = u.searchParams.get('cameras');
    if (cam && (missing.has(cam) || (who.cameras && !who.cameras.includes(cam)))) return res(missing.has(cam) ? 404 : 403, { detail: 'no such camera' });
    if (u.pathname === '/api/v1/forecast')
      return res(200, { status: 'ok', hours: [], animals: { deer_all: { name: 'Any deer', usual: 0.05, hours: [], windows: [{ start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.42 }], ...deerExtra } } });
    // the camera's season log: today a doe came twice (two visits, however many photos), and a raccoon once
    if (u.pathname === '/web/api/season')
      return res(200, {
        groups: ['doe', 'raccoon'], names: { doe: 'Doe', raccoon: 'Raccoon' }, cameras: [{ camera: cam, name: 'Creek cam', property_id: 1 }],
        log: { doe: [[`${TODAY}T07:00:00`, `${TODAY}T07:10:00`, 1, cam, null, 0.9, 'model'], [`${TODAY}T18:00:00`, `${TODAY}T18:05:00`, 2, cam, null, 0.9, 'model']], raccoon: [[`${TODAY}T02:00:00`, `${TODAY}T02:00:00`, 1, cam, null, 0.8, 'model']] },
        first: TODAY, last: TODAY, days: {},
      });
    if (u.pathname === '/api/v1/camera-views' && VIEWS) return who.role === 'admin' ? res(200, VIEWS) : res(403, {});
    if (u.pathname.endsWith('/view') && method === 'PUT' && VIEWS) return res(200, VIEWS);
    if (u.pathname.startsWith('/api/v1/cameras/') && method === 'PATCH') return res(200, { camera: 'cam-a', name: 'Creek cam', ...JSON.parse(init.body) });
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));
const settle = async (n = 8) => {
  for (let i = 0; i < n; i++) await flushPromises();
};
async function open(id: string, query: Record<string, string> = {}) {
  route.params = { id };
  route.query = query;
  const w = mount(WaypointPage);
  mounted.push(w);
  await settle();
  return w;
}
const typeCell = (w: any, label: string) => w.findAll('button.cell').find((b: any) => b.text() === label)!;
const button = (w: any, text: string) => w.findAll('button').find((b: any) => b.text().trim() === text)!;
const save = async (w: any) => {
  await button(w, 'Save').trigger('click');
  await settle(3);
};
const cameraSpot = async (over: Record<string, unknown> = {}) => {
  const s = { ...draftWaypoint(LON, LAT, 'camera', 'My cam'), id: 'cam-spot', ...over };
  await insertWaypoint(s);
  return s;
};

describe('the facing control', () => {
  const editor = (props: Record<string, unknown> = {}) => {
    const w: any = mount(FacingEditor, {
      props: {
        modelValue: null,
        fov: null,
        icon: 'camera',
        ...props,
        'onUpdate:modelValue': (v: number | null) => w.setProps({ modelValue: v }),
        'onUpdate:fov': (v: number | null) => w.setProps({ fov: v }),
      },
    });
    return w;
  };
  const val = (w: any, t: string) => (w.find(`[data-test=${t}]`).element as HTMLInputElement).value;

  test('compass words: eight buttons round "Which way does it face?"; the pick is said in words; Clear', async () => {
    const w = editor();
    expect(w.get('[data-test=facing-rose]').text()).toContain('Which way does it face?');
    expect(w.findAll('button.dir').map((b: any) => b.text())).toEqual(['Northwest', 'North', 'Northeast', 'West', 'East', 'Southwest', 'South', 'Southeast']);
    expect(w.text()).not.toContain('Not set'); // said once, by the mini map (none here without a place)
    expect(w.text()).not.toContain('true north'); // the degrees and the note are folded away
    expect(w.find('[data-test=facing-slider]').exists()).toBe(false);
    expect(w.find('[data-test=facing-picked]').exists()).toBe(false);
    await w.get('[data-test=facing-dir-NW]').trigger('click');
    expect(w.props('modelValue')).toBe(315);
    expect(w.get('[data-test=facing-dir-NW]').attributes('aria-pressed')).toBe('true');
    expect(w.get('[data-test=facing-picked]').text()).toContain('Faces Northwest · 315° · 50° view');
    await w.setProps({ modelValue: 300 });
    expect(w.get('[data-test=facing-picked]').text()).toContain('West-northwest');
    expect(w.findAll('button.dir.on')).toHaveLength(0);
    await w.get('[data-test=facing-clear]').trigger('click');
    expect(w.props('modelValue')).toBeNull();
    w.unmount();
  });

  test('Point my phone that way: the live compass reading, Use this takes it, Cancel keeps the old one', async () => {
    const w = editor({ modelValue: 90 });
    await w.get('[data-test=facing-point]').trigger('click');
    expect(w.get('[data-test=facing-reading]').text()).toBe('Waiting for the compass…');
    expect(w.get('[data-test=facing-point-use]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-test=facing-pointing]').text()).toMatch(/magnetic north/);
    const evt = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    window.dispatchEvent(Object.assign(new Event(evt), { absolute: true, alpha: 360 - 312, beta: 0, gamma: 0 }));
    await flushPromises();
    expect(w.get('[data-test=facing-reading]').text()).toBe('Northwest · 312°');
    await w.get('[data-test=facing-point-use]').trigger('click');
    expect(w.props('modelValue')).toBe(312);
    expect(w.find('[data-test=facing-pointing]').exists()).toBe(false);
    await w.get('[data-test=facing-point]').trigger('click');
    await w.get('[data-test=facing-point-cancel]').trigger('click');
    expect(w.props('modelValue')).toBe(312);
    w.unmount();
  });

  test('the quick edit (compact): the slider sets the number box, typing moves the slider, Clear goes back to "not set"', async () => {
    const w = editor({ compact: true });
    expect(w.find('[data-test=facing-unset]').text()).toContain('Optional');
    expect(w.find('[data-test=facing-label]').text()).toBe('Not set');
    expect(w.find('[data-test=facing-rose]').exists()).toBe(false);
    expect(w.find('[data-test=fov-slider]').exists()).toBe(false); // no cone until a facing is set
    await w.find('[data-test=facing-slider]').setValue('135');
    expect(val(w, 'facing-degrees')).toBe('135');
    expect(w.find('[data-test=facing-label]').text()).toBe('SE · 135°');
    expect(w.find('[data-test=facing-unset]').exists()).toBe(false);
    await w.find('[data-test=facing-degrees]').setValue('270');
    expect(val(w, 'facing-slider')).toBe('270');
    await w.find('[data-test=facing-degrees]').setValue('400');
    expect(w.text()).toContain('Enter 0 to 359.');
    expect(val(w, 'facing-slider')).toBe('270'); // not taken
    await w.findAll('button.chip').find((b: any) => b.text() === 'NE')!.trigger('click');
    expect(val(w, 'facing-degrees')).toBe('45');
    await w.find('[data-test=facing-clear]').trigger('click');
    expect(w.find('[data-test=facing-unset]').exists()).toBe(true);
    expect(val(w, 'facing-degrees')).toBe('');
    w.unmount();
  });

  test('Exact degrees and view width: the degrees box, and the field of view at the type default with Reset', async () => {
    const w = editor({ modelValue: 90 });
    expect(w.find('[data-test=fov-slider]').exists()).toBe(false);
    await w.get('[data-test=facing-exact]').trigger('click');
    expect(w.get('[data-test=facing-exact]').attributes('aria-expanded')).toBe('true');
    expect(val(w, 'facing-degrees')).toBe('90');
    expect(w.text()).toContain('true north (map north)');
    expect(w.findAll('[data-test=facing-clear]')).toHaveLength(1); // one Clear, by the words
    expect(val(w, 'fov-degrees')).toBe('50');
    expect(val(w, 'fov-slider')).toBe('50');
    expect(w.find('[data-test=fov-note]').text()).toBe('Default for this type');
    await w.find('[data-test=fov-slider]').setValue('80');
    expect(w.props('fov')).toBe(80);
    expect(val(w, 'fov-degrees')).toBe('80');
    await w.find('[data-test=fov-degrees]').setValue('120');
    expect(val(w, 'fov-slider')).toBe('120');
    await w.find('[data-test=fov-degrees]').setValue('0');
    expect(w.text()).toContain('Enter 1 to 360.');
    expect(w.props('fov')).toBe(120);
    await w.find('[data-test=fov-reset]').trigger('click');
    expect(w.props('fov')).toBeNull();
    expect(val(w, 'fov-degrees')).toBe('50');
    await w.setProps({ icon: 'blind' });
    expect(val(w, 'fov-degrees')).toBe('100'); // a default follows the type
    w.unmount();
  });
});

describe('with no forecast server paired', () => {
  test('a camera spot has the facing control, no forecast camera section, and nothing is sent anywhere', async () => {
    const w = await open('new', { lon: String(LON), lat: String(LAT) });
    await typeCell(w, 'Trail Camera').trigger('click');
    expect(w.find('[data-test=facing-rose]').exists()).toBe(true);
    await w.get('[data-test=facing-exact]').trigger('click');
    expect(w.find('[data-test=facing-slider]').exists()).toBe(true);
    expect(w.find('[data-test=camlink-section]').exists()).toBe(false);
    await w.find('[data-test=facing-slider]').setValue('200');
    await w.find('[data-test=fov-slider]').setValue('70');
    await save(w);
    expect(await (await getDb()).first('SELECT icon, facing, fov, server_camera FROM waypoints')).toEqual({ icon: 'camera', facing: 200, fov: 70, server_camera: null });
    expect(calls).toEqual([]);
  });

  test('every type offers it, optional and unset by default', async () => {
    for (const type of ['Pin', 'Ground Blind', 'Water']) {
      const w = await open('new', { lon: String(LON), lat: String(LAT) });
      await typeCell(w, type).trigger('click');
      expect(w.find('[data-test=facing-rose]').exists()).toBe(true);
      expect(w.find('[data-test=facing-picked]').exists()).toBe(false); // unset
      w.unmount();
    }
    const w = await open('new', { lon: String(LON), lat: String(LAT) });
    await save(w);
    expect(await (await getDb()).first('SELECT facing, fov FROM waypoints')).toEqual({ facing: null, fov: null });
  });
});

describe('admin access key', () => {
  beforeEach(async () => {
    await pair(manualPairing(URL_, 'admin'));
    calls = [];
  });

  test('suggests the camera 20 m away; Link and Save store the camera and the server', async () => {
    await cameraSpot();
    const w = await open('cam-spot');
    expect(w.find('[data-test=camlink-suggest]').text()).toMatch(/This spot is [\d.]+ (m|ft) from “Creek cam”\. Link\?/);
    await w.find('[data-test=camlink-suggest-yes]').trigger('click');
    await settle();
    const panel = w.find('[data-test=camlink-panel]');
    expect(panel.text()).toContain('Creek cam');
    // the chance, then how it compares with usual in plain words, as on the best-sit cards (F4): never "×"
    expect(panel.find('[data-test=camlink-sits]').text()).toMatch(/Next best sit: .* · 42%, 4 times better than usual/);
    expect(panel.find('[data-test=camlink-sits] b').text()).toBe('42%');
    expect(panel.find('[data-test=camlink-sits]').text()).not.toMatch(/×|hourly odds/);
    // the odds carry the forecast's own notes: a guess, not a promise; check your state's regulations; Open-Meteo credit
    const note = panel.find('[data-test=camlink-forecast-note]').text();
    expect(note).toContain('not a promise');
    expect(note).toContain("check your state's regulations");
    expect(note).toContain('Weather data by Open-Meteo.com');
    // in visits, the Season log's unit (A15): never sightings
    const vis = panel.find('[data-test=camlink-sightings]');
    expect(vis.text()).toContain('Visits, last 14 days');
    expect(vis.text()).toContain('Doe 2');
    expect(vis.text()).toContain('Raccoon 1');
    expect(vis.text()).not.toMatch(/\d+ sightings?|Sightings,/); // (the state-law notice still says "sightings")
    expect(vis.find('.bars').attributes('aria-label')).toBe('3 visits in 14 days');
    expect(panel.find('[data-test=camlink-photos-app-only]').text()).toBe(WEB_PHOTOS_NOTE); // the web build
    expect(calls.map((c) => c.path)).toEqual(expect.arrayContaining(['/api/v1/forecast?cameras=cam-a']));
    expect(calls.some((c) => c.path.startsWith('/web/api/season?cameras=cam-a'))).toBe(true);
    expect(calls.some((c) => c.path.startsWith('/api/v1/sightings'))).toBe(false);
    expect(calls.some((c) => c.path.startsWith('/api/v1/visits'))).toBe(false);
    await save(w);
    expect(await (await getDb()).first('SELECT server_camera, server_id FROM waypoints')).toEqual({ server_camera: 'cam-a', server_id: 'forecast.example.com' });
  });

  test('a newer server: how often it came by time of day at this camera, nothing predicted', async () => {
    const part = (a: string, b: string, hits: number) => ({ start: `${TOMORROW}T${a}:00`, end: `${TOMORROW}T${b}:00`, hits, days: 18, pct: 39, low: 20, high: 55 });
    deerExtra = { show_pct: true, windows: [{ start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.3, pct: 31, ratio: 2.6 }], odds: { morning: part('06:30', '08:30', 7), midday: null, evening: part('15:00', '17:00', 1) } };
    try {
      await cameraSpot();
      const w = await open('cam-spot');
      await w.find('[data-test=camlink-suggest-yes]').trigger('click');
      await settle();
      expect(w.findAll('[data-test=camlink-count]').map((x) => x.text().replace(/\s/g, ' '))).toEqual(['Morning, 6:30–8:30 AM: 7 of 18 mornings', 'Evening, 3–5 PM: 1 of 18 evenings']);
      expect(w.find('[data-test=camlink-sits]').text()).not.toMatch(/%|best sit/);
      w.unmount();
    } finally {
      deerExtra = {};
    }
  });

  test("the next best sit: the server's own % and ratio; none while it isn't reliable yet", async () => {
    deerExtra = { show_pct: true, windows: [{ start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.3, pct: 31, ratio: 2.6 }] };
    try {
      await cameraSpot();
      let w = await open('cam-spot');
      await w.find('[data-test=camlink-suggest-yes]').trigger('click');
      await settle();
      expect(w.find('[data-test=camlink-sits]').text()).toMatch(/· 31%, 3 times better than usual/);
      w.unmount();
      deerExtra = { show_pct: false, pct_note: 'Checking the forecast against your photos…', windows: [{ start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: null, pct: null, ratio: 2.6 }] };
      w = await open('cam-spot');
      await w.find('[data-test=camlink-suggest-yes]').trigger('click');
      await settle();
      const text = w.find('[data-test=camlink-sits]').text();
      expect(text).toMatch(/· checking…, 3 times better than usual/);   // its first check still running
      expect(text).not.toMatch(/\d%/);
      w.unmount();
      deerExtra = { ...deerExtra, pct_note: 'Not enough data yet for a percentage.' };
      w = await open('cam-spot');
      await w.find('[data-test=camlink-suggest-yes]').trigger('click');
      await settle();
      expect(w.find('[data-test=camlink-sits]').text()).toMatch(/· not enough data yet, 3 times better than usual/);
      expect(text).not.toMatch(/\d%/);
      w.unmount();
    } finally {
      deerExtra = {};
    }
  });

  test('"Open in Forecast" and "Season log" go to that camera', async () => {
    await cameraSpot({ serverCamera: 'cam-a', serverId: 'forecast.example.com' });
    const w = await open('cam-spot');
    await w.find('[data-test=camlink-forecast]').trigger('click');
    expect(router.push).toHaveBeenLastCalledWith('/forecast?camera=cam-a&property=1');
    await w.find('[data-test=camlink-season]').trigger('click');
    expect(router.push).toHaveBeenLastCalledWith('/forecast/season?camera=cam-a&property=1');
  });

  test('saving to the server asks first, says which copy wins, then PATCHes location and facing', async () => {
    await cameraSpot({ facing: 90, serverCamera: 'cam-a', serverId: 'forecast.example.com' });
    const w = await open('cam-spot');
    expect(w.find('[data-test=camlink-server-place]').text()).toMatch(/from this spot · facing NE · 45°, 70° view/);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false); // never on its own
    dialogs.confirmDialog.mockResolvedValueOnce(false);
    await w.find('[data-test=camlink-save]').trigger('click');
    await settle(3);
    expect(dialogs.confirmDialog.mock.calls.at(-1)![1]).toMatch(/This spot's copy wins/);
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
    await w.find('[data-test=camlink-save]').trigger('click');
    await settle();
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({ method: 'PATCH', path: '/api/v1/cameras/cam-a', body: { lat: LAT, lon: LON, facing: 90, fov: null } });
  });

  test("using the server's copy fills the spot (kept on Save), after a confirm", async () => {
    await cameraSpot({ serverCamera: 'cam-a', serverId: 'forecast.example.com' });
    const w = await open('cam-spot');
    await w.find('[data-test=camlink-adopt]').trigger('click');
    await settle(3);
    expect(dialogs.confirmDialog.mock.calls.at(-1)![1]).toMatch(/The server's copy wins/);
    await save(w);
    expect(await getWaypoint('cam-spot')).toMatchObject({ lat: NEAR, lon: LON, facing: 45, fov: 70 });
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });

  test('an older server without facing: only "Save location to the server", and no facing sent', async () => {
    const saved = PROPS[0].cameras.map((c: any) => [c.facing, c.fov]);
    PROPS[0].cameras.forEach((c: any) => (delete c.facing, delete c.fov));
    try {
      await cameraSpot({ facing: 90, serverCamera: 'cam-a', serverId: 'forecast.example.com' });
      const w = await open('cam-spot');
      expect(w.find('[data-test=camlink-save]').text()).toBe('Save location to the server');
      await w.find('[data-test=camlink-save]').trigger('click');
      await settle();
      expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ lat: LAT, lon: LON });
    } finally {
      PROPS[0].cameras.forEach((c: any, i: number) => ([c.facing, c.fov] = saved[i]));
    }
  });

  test('a server with facing but no field of view yet: facing is saved, no fov sent', async () => {
    const saved = PROPS[0].cameras.map((c: any) => c.fov);
    PROPS[0].cameras.forEach((c: any) => delete c.fov);
    try {
      await cameraSpot({ facing: 90, fov: 80, serverCamera: 'cam-a', serverId: 'forecast.example.com' });
      const w = await open('cam-spot');
      expect(w.find('[data-test=camlink-save]').text()).toBe('Save location and facing to the server');
      await w.find('[data-test=camlink-save]').trigger('click');
      await settle();
      expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ lat: LAT, lon: LON, facing: 90 });
    } finally {
      PROPS[0].cameras.forEach((c: any, i: number) => (c.fov = saved[i]));
    }
  });

  test('a camera that is gone shows "No longer on your server"; Unlink and Save clear the link', async () => {
    await cameraSpot({ serverCamera: 'cam-gone', serverId: 'forecast.example.com' });
    const w = await open('cam-spot');
    expect(w.find('[data-test=camlink-gone]').text()).toContain('No longer on your server');
    expect(calls.some((c) => c.path.includes('cam-gone'))).toBe(false); // the fresh list already said so
    await w.find('[data-test=camlink-unlink]').trigger('click');
    await settle(3);
    await save(w);
    expect(await getWaypoint('cam-spot')).toMatchObject({ serverCamera: null, serverId: null });
  });

  test('a 404 from the server for the camera also shows it as gone', async () => {
    missing.add('cam-a');
    await cameraSpot({ serverCamera: 'cam-a', serverId: 'forecast.example.com' });
    const w = await open('cam-spot');
    expect(w.find('[data-test=camlink-gone]').exists()).toBe(true);
  });

  test('a spot linked on another server says so', async () => {
    await cameraSpot({ serverCamera: 'cam-a', serverId: 'other.example.org' });
    const w = await open('cam-spot');
    expect(w.find('[data-test=camlink-other]').exists()).toBe(true);
    expect(calls.some((c) => c.path.includes('cameras='))).toBe(false);
  });

  test('a non-camera spot never contacts the server', async () => {
    await insertWaypoint({ ...draftWaypoint(LON, LAT, 'stand', 'Stand'), id: 'st' });
    await open('st');
    expect(calls).toEqual([]);
  });

  test('"Add a spot for this camera" opens a linked camera spot at the camera, facing as on the server', async () => {
    const w = await open('new', { lon: String(LON), lat: String(NEAR), name: 'Creek cam', type: 'camera', camera: 'cam-a', facing: '45' });
    await save(w);
    expect(await (await getDb()).first('SELECT name, icon, lat, facing, server_camera, server_id FROM waypoints')).toEqual({
      name: 'Creek cam', icon: 'camera', lat: NEAR, facing: 45, server_camera: 'cam-a', server_id: 'forecast.example.com',
    });
  });
});

describe('share key', () => {
  beforeEach(async () => {
    await pair(manualPairing(URL_, 'share-a'));
    calls = [];
  });

  test('the picker lists only the cameras the key can see; no suggestion, no location, no save to server', async () => {
    await cameraSpot();
    const w = await open('cam-spot');
    expect(w.find('[data-test=camlink-suggest]').exists()).toBe(false);
    await w.find('[data-test=camlink-open]').trigger('click');
    const picker = w.find('[data-test=camlink-picker]');
    expect(picker.text()).toContain('Creek cam');
    expect(picker.text()).not.toContain('Ridge cam');
    expect(picker.text()).not.toMatch(/from this spot|faces/);
    await picker.find('[data-test=camlink-pick-cam-a]').trigger('click');
    await settle();
    expect(w.find('[data-test=camlink-panel]').exists()).toBe(true);
    expect(w.find('[data-test=camlink-save]').exists()).toBe(false);
    expect(w.find('[data-test=camlink-server-place]').exists()).toBe(false);
    expect(w.find('[data-test=camlink-sits]').text()).toContain('4 times better than usual');
  });

  test('a camera the key may no longer see (403) shows as gone', async () => {
    await cameraSpot({ serverCamera: 'cam-b', serverId: 'forecast.example.com' });
    const w = await open('cam-spot');
    expect(w.find('[data-test=camlink-gone]').exists()).toBe(true);
  });
});

describe('which cameras watch the same spot (admin)', () => {
  const VIEWS_MAP = {
    default_range_m: 30,
    groups: [{ cameras: ['cam-a', 'cam-b'], names: ['Creek cam', 'Ridge cam'], how: 'map', text: 'Creek cam and Ridge cam watch the same spot' }],
    cameras: { 'cam-a': { view: 'auto', group: 0, placed: true, range_m: null }, 'cam-b': { view: 'auto', group: 0, placed: true, range_m: null } },
  };
  const withRange = async (fn: () => Promise<void>) => {
    PROPS[0].cameras.forEach((c: any) => (c.range_m = null));
    try {
      await fn();
    } finally {
      PROPS[0].cameras.forEach((c: any) => delete c.range_m);
    }
  };
  const adminSpot = async () => {
    await cameraSpot({ serverCamera: 'cam-a', serverId: 'forecast.example.com' });
    return open('cam-spot');
  };

  test('shows the group from the map and how far it sees', () =>
    withRange(async () => {
      VIEWS = structuredClone(VIEWS_MAP);
      await pair(manualPairing(URL_, 'admin'));
      const w = await adminSpot();
      expect(w.find('[data-test=camlink-view]').text()).toMatch(/Same spot as.*From the map: their sightings count as one visit.*Ridge cam/s);
      expect(w.find('[data-test=camlink-range]').text()).toMatch(/Sees up to.*\(usual\)/s);
    }));

  test('one tap opens the choices, one tap saves: PUT with the other camera', () =>
    withRange(async () => {
      VIEWS = structuredClone(VIEWS_MAP);
      await pair(manualPairing(URL_, 'admin'));
      const w = await adminSpot();
      dialogs.choose.mockResolvedValueOnce('own');
      await w.find('[data-test=camlink-view]').trigger('click');
      await settle();
      const opts = dialogs.choose.mock.calls.at(-1)![1] as any[];
      expect(opts.map((o) => o.value)).toEqual(['auto', 'own', 'same:cam-b']);
      expect(opts.map((o) => o.icon)).toEqual(['check', 'cctv', 'binoculars']); // the setting now is marked
      expect(calls.find((c) => c.method === 'PUT')).toEqual({ method: 'PUT', path: '/api/v1/cameras/cam-a/view', body: { view: 'own' } });
      dialogs.choose.mockResolvedValueOnce('same:cam-b');
      await w.find('[data-test=camlink-view]').trigger('click');
      await settle();
      expect(calls.filter((c) => c.method === 'PUT').at(-1)!.body).toEqual({ view: 'same', with: 'cam-b' });
      expect(dialogs.confirmDialog).not.toHaveBeenCalled(); // a simple, repeatable edit: no confirm step
      const puts = calls.filter((c) => c.method === 'PUT').length;
      dialogs.choose.mockResolvedValueOnce('auto'); // what's set already (the fake server still says auto): nothing sent
      await w.find('[data-test=camlink-view]').trigger('click');
      await settle();
      expect(calls.filter((c) => c.method === 'PUT').length).toBe(puts);
    }));

  test('how far it sees: a preset, the usual one (null) and a typed distance in feet', () =>
    withRange(async () => {
      VIEWS = structuredClone(VIEWS_MAP);
      await pair(manualPairing(URL_, 'admin'));
      const w = await adminSpot();
      const patches = () => calls.filter((c) => c.method === 'PATCH').map((c) => c.body);
      dialogs.choose.mockResolvedValueOnce('45');
      await w.find('[data-test=camlink-range]').trigger('click');
      await settle();
      dialogs.choose.mockResolvedValueOnce('usual');
      await w.find('[data-test=camlink-range]').trigger('click');
      await settle();
      dialogs.choose.mockResolvedValueOnce('type');
      dialogs.promptDialog.mockResolvedValueOnce('164');
      await w.find('[data-test=camlink-range]').trigger('click');
      await settle();
      dialogs.choose.mockResolvedValueOnce('type');
      dialogs.promptDialog.mockResolvedValueOnce('9999');
      await w.find('[data-test=camlink-range]').trigger('click');
      await settle();
      expect(patches()).toEqual([{ range_m: 45 }, { range_m: null }, { range_m: 50 }]); // 9999 ft: refused, nothing sent
      expect(dialogs.showAlert).toHaveBeenLastCalledWith('Not saved', expect.stringMatching(/feet/));
    }));

  test('an older server (no range_m) or a share key: no rows, no request', async () => {
    VIEWS = structuredClone(VIEWS_MAP);
    await pair(manualPairing(URL_, 'admin'));
    const w = await adminSpot();
    expect(w.find('[data-test=camlink-view]').exists()).toBe(false);
    expect(calls.some((c) => c.path === '/api/v1/camera-views')).toBe(false);
  });
});
