// The trail-cam forecast screen: admins get server tools, share keys get the forecast only.
// Ionic's page plumbing is stubbed; the fake server and keys are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const enterHooks = vi.hoisted(() => [] as (() => unknown)[]);
const leaveHooks = vi.hoisted(() => [] as (() => unknown)[]);
const alerts = vi.hoisted(() => [] as { header?: string; message?: string }[]);
const opened = vi.hoisted(() => [] as string[]);
vi.mock('../../src/lib/platform/share', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/platform/share')>()),
  openExternal: vi.fn(async (url: string) => {
    opened.push(url);
    return true;
  }),
}));
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', { class: name }, slots.default?.()) });
  return {
    onIonViewWillEnter: (f: () => void) => {
      enterHooks.push(f);
      onMounted(f);
    },
    useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
    IonRefresher: pass('ion-refresher'),
    IonRefresherContent: pass('ion-refresher-content'),
    onIonViewDidLeave: (f: () => void) => leaveHooks.push(f),
    alertController: {
      create: vi.fn(async (o: { header?: string; message?: string }) => {
        alerts.push(o);
        return { present: async () => {}, onDidDismiss: async () => ({ role: 'cancel' }) };
      }),
    },
    toastController: { create: vi.fn() },
    actionSheetController: { create: vi.fn() },
  };
});
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { getDb } from '../../src/lib/db';
import { cachedForecast, DOWNGRADE_MESSAGE, FORECAST_SETUP_GUIDE_URL, forecastPick, forecastServer, manualPairing, pair, resetLaunchStateForTests, SETUP_REQUIRED_MESSAGE } from '../../src/lib/forecastServer';
import { readFileSync } from 'node:fs';
import ForecastPage from '../../src/views/ForecastPage.vue';

const URL_ = 'https://forecast.example.com';
/** Tomorrow (local date): the fixture's best sit is always still ahead, whatever day the tests run. */
const TOMORROW = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
})();
const forecast = {
  status: 'ok',
  hours: [],
  notes: ["Shooting hours shown are approximate: check your state's regulations."],
  animals: {
    deer_all: { name: 'Any deer', usual: 0.05, recent_per_day: 1.8846153846, windows: [{ start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.42 }], hours: [{ ts: `${TOMORROW}T16:00:00`, p: 0.2, heat: 'hot' }] },
  },
};
let properties: { status: number; body: any } = { status: 404, body: { detail: 'Not Found' } };
/** The cameras GET /status lists (null: the one default camera). */
let statusCameras: any[] | null = null;
/** More fields GET /status answers with (e.g. waiting_for_camera). */
let statusExtra: Record<string, unknown> = {};
/** Schemes the fake server doesn't answer on. */
let down = new Set<string>();
/** A server reset to first-run setup: everything but health answers 503 setup_required. */
let unclaimed = false;
/** The server refuses the key on everything but health (401/403); 0: it doesn't. */
let refuse = 0;
/** A photo a few minutes ago, in the server's local-time form. */
const recentTs = (() => {
  const now = new Date();
  // 3 minutes ago, but never yesterday (a run just after midnight)
  const d = new Date(Math.max(now.getTime() - 3 * 60e3, new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()));
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:00`;
})();

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  properties = { status: 404, body: { detail: 'Not Found' } };
  statusCameras = null;
  statusExtra = {};
  down = new Set();
  alerts.length = 0;
  unclaimed = false;
  refuse = 0;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    if (down.has(new URL(url).protocol)) throw new TypeError('Failed to fetch');
    const path = new URL(url).pathname;
    const tok = (init.headers?.Authorization ?? '').replace('Bearer ', '');
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (path === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    if (unclaimed) return res(503, { detail: "This server isn't set up yet.", setup_required: true, setup_url: '/setup' });
    if (refuse) return res(refuse, { detail: 'not allowed' });
    if (path === '/api/v1/whoami') return res(200, tok === 'test-token' ? { role: 'admin' } : { role: 'share', scopes: ['forecast'], cameras: null });
    if (path === '/api/v1/forecast') return new URL(url).host === 'down.example.com' ? res(502, {}) : res(200, forecast);
    if (path === '/api/v1/properties') return res(properties.status, properties.body);
    if (path === '/api/v1/status') return tok === 'test-token' ? res(200, { data_as_of: recentTs, forecast_built_at: recentTs, queue: { pending: 2 }, cameras: statusCameras ?? [{ camera: 'cam-a', name: 'Feeder', photos: 3, last_photo: recentTs }], ...statusExtra }) : res(403, {});
    if (path === '/api/v1/admin/update-check' && init.method === 'PUT') {
      if (tok !== 'test-token') return res(403, {});
      statusExtra = { ...statusExtra, update_check: JSON.parse(init.body).enabled };
      return res(200, { version: '0.1.29', update_check: statusExtra.update_check, update_available: false, latest_version: null, checked_at: null, release_url: null });
    }
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

async function show() {
  const w = mount(ForecastPage);
  mounted.push(w);
  await flushPromises();
  await flushPromises();
  return w;
}

test('not paired: offers pairing, no forecast', async () => {
  const w = await show();
  expect(w.text()).toContain('No forecast server paired');
  expect(w.text()).toContain('Pair a server');
});

test('not paired: links to the forecast server setup guide, opened in the system browser', async () => {
  opened.length = 0;
  const w = await show();
  expect(w.text()).toContain('To set up your own forecast server, see the CheapHunter Forecast setup guide on GitHub.');
  await w.get('[data-test="forecast-setup-guide-link"]').trigger('click');
  expect(opened).toEqual(['https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/setup-guide.md']);
  expect(FORECAST_SETUP_GUIDE_URL).toBe(opened[0]);
});

test('paired: no setup guide link on the forecast', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.find('[data-test="forecast-setup-guide"]').exists()).toBe(false);
});

test('admin: best sits plus server tools', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.text()).toContain('Best sits');
  expect(w.text()).toContain('42%');
  expect(w.text()).toContain('Log a visit');
  expect(w.text()).toContain('Open web control panel');
  expect(w.text()).toContain('2 waiting');
  // the server's raw average, rounded for people
  expect(w.text()).toContain('Lately 1.9 visits a day.');
  expect(w.text()).not.toContain('1.884');
  // photo times: the day only, never a time of day or minutes (not a live game alert)
  expect(w.text()).toContain('3 photos');
  expect(w.text()).toContain('Last photo: Today');
  expect(w.text()).not.toMatch(/ago|minutes?|d{1,2}:d{2}/);
  expect(w.text()).toMatch(/check your state's regulations/);
});

test('best sits: the chance is just a big N% on the right (the words for screen readers only), never 100%', async () => {
  const original = forecast.animals.deer_all;
  forecast.animals.deer_all = { ...original, windows: [
    { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: 0.997 },
    { start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.42 },
  ] } as any;
  try {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const ps = w.findAll('[data-test="win-p"]');
    expect(ps.map((p) => p.text().replace(/\s+/g, ' '))).toEqual(['99% chance of a visit', '42% chance of a visit']);
    expect(ps[0].get('b').text()).toBe('99%');                     // the big number: a rough guess, never "100%"
    expect(ps[0].get('.win-p-label').text().trim()).toBe('chance of a visit');   // read aloud, not shown
    expect(ps[0].find('i').exists()).toBe(false);                  // no visible two-line label under the %
    expect(w.text()).not.toContain('100%');
    // on the right of the card, after the day and time
    expect(ps[1].element.previousElementSibling?.classList.contains('win-body')).toBe(true);
    w.unmount();
  } finally {
    forecast.animals.deer_all = original;
  }
});

test('best sits: long names wrap beside the chance, never under it; the chance keeps its width', () => {
  const css = readFileSync('src/views/ForecastPage.vue', 'utf8');
  expect(css).toMatch(/\.win-body \{\s*flex: 1;\s*min-width: 0;\s*overflow-wrap: anywhere;/);
  expect(css).toMatch(/\.win-p \{\s*flex: none;[^}]*text-align: right;/);
  expect(css).toMatch(/\.win-p \{\s*flex: none;\s*align-self: center;/);       // centered top to bottom in the card
  expect(css).toMatch(/\.win-p b \{\s*display: block;\s*font-size: 28px;/);
  // the words under the % are for screen readers only: visually hidden, never shown
  expect(css).toMatch(/\.win-p-label \{\s*position: absolute;\s*width: 1px;\s*height: 1px;\s*overflow: hidden;\s*clip: rect\(0 0 0 0\);/);
});

test('photos waiting for a camera: the Server section says so and leads to Server settings (admin only)', async () => {
  statusExtra = { waiting_for_camera: { total: 12, storages: [{ storage: 2, photos: 12 }] } };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const row = w.find('[data-test="waiting-for-camera"]');
  expect(row.exists()).toBe(true);
  expect(row.text()).toContain('12 photos at the top of a storage are waiting for a camera.');
  expect(row.text()).toContain('Pick one in Server settings → Folders & cameras.');
  expect(row.element.tagName).toBe('BUTTON');
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
  await row.trigger('click');
  await flushPromises();
  const paths = (globalThis.fetch as any).mock.calls.map((c: any[]) => new URL(c[0]).pathname);
  expect(paths).toContain('/api/v1/admin/web-signin');
  submit.mockRestore();
  w.unmount();
});

test('photos waiting for a camera: nothing shown for none, or from a server that does not say', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  let w = await show();
  expect(w.text()).toContain('Photo queue');
  expect(w.find('[data-test="waiting-for-camera"]').exists()).toBe(false);
  w.unmount();
  statusExtra = { waiting_for_camera: { total: 0, storages: [] } };
  w = await show();
  expect(w.find('[data-test="waiting-for-camera"]').exists()).toBe(false);
  w.unmount();
});

test('share key: forecast only, no edit controls or admin links', async () => {
  await pair(manualPairing(URL_, 'chs_test-share-token'));
  const w = await show();
  expect(w.text()).toContain('Best sits');
  expect(w.text()).toContain('42%');
  expect(w.text()).not.toContain('Log a visit');
  expect(w.text()).not.toContain('Open web control panel');
  expect(w.text()).toContain('Read-only share key');
  const paths = (globalThis.fetch as any).mock.calls.map((c: any[]) => new URL(c[0]).pathname);
  expect(paths).not.toContain('/api/v1/status');
});

test('a key the server now calls share loses admin tools even if saved as admin', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  forecastServer.pairing = { ...forecastServer.pairing!, token: 'chs_downgraded' };
  const w = await show();
  expect(forecastServer.pairing?.role).toBe('share');
  expect(w.text()).not.toContain('Log a visit');
});

test('property picker shows only when the server lists properties', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  let w = await show();
  expect(w.text()).not.toContain('All properties');
  properties = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [] }, { property_id: 2, name: 'South tract', cameras: [] }] };
  w = await show();
  expect(w.text()).toContain('All properties');
  expect(w.text()).toContain('South tract');
});

test('7-day grid (A13): a tap on a square shows its hour and % in a bubble (a phone has no hover); the property picker is in the card', async () => {
  properties = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [] }, { property_id: 2, name: 'South tract', cameras: [] }] };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.get('[data-test="grid-which"]').text()).toContain('Tap a square to see that hour.');
  const pick = w.get('[data-test="grid-property"]');
  expect((pick.element as HTMLSelectElement).value).toBe('1');
  expect(pick.findAll('option').map((o) => o.text())).toEqual(['North tract', 'South tract']);
  expect(w.find('[data-test="grid-bubble"]').exists()).toBe(false);
  const cell = w.get('button.cell');
  const day = new Date(`${TOMORROW}T16:00:00`).toLocaleDateString([], { weekday: 'short' });
  expect(cell.attributes('aria-label')).toBe(`${day} 4 PM · 20% · best`);
  await cell.trigger('click');
  expect(w.get('[data-test="grid-bubble"]').text()).toBe(`${day} 4 PM · 20% · best · North tract`);
  expect(cell.classes()).toContain('picked');
  expect(cell.attributes('aria-pressed')).toBe('true');
  expect(w.find('[title]').exists()).toBe(false); // no hover-only tooltip left
  // the same square again closes the bubble
  await cell.trigger('click');
  expect(w.find('[data-test="grid-bubble"]').exists()).toBe(false);
});

test('gridHourLabel: day, hour, %, plain-words color, the property', async () => {
  const { gridHourLabel } = await import('../../src/lib/forecastServer');
  const day = new Date(`${TOMORROW}T00:00:00`).toLocaleDateString([], { weekday: 'short' });
  expect(gridHourLabel(TOMORROW, { hour: 18, p: 0.32, heat: 'hot' }, 'West Fork')).toBe(`${day} 6 PM · 32% · best · West Fork`);
  expect(gridHourLabel(TOMORROW, { hour: 0, p: 0.05, heat: 'cold' })).toBe(`${day} 12 AM · 5% · quiet`);
  expect(gridHourLabel(TOMORROW, { hour: 12, p: 0.1, heat: 'warm', past: true })).toBe(`${day} 12 PM · 10% · busy · passed`);
});

test('regression: after pairing another server, the old server\'s forecast is not shown', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  enterHooks.length = 0;
  const w = await show();
  expect(w.text()).toContain('42%');
  await pair(manualPairing('https://down.example.com', 'test-token')); // its forecast fails, nothing saved for it
  await enterHooks.at(-1)!();
  await flushPromises();
  expect(w.text()).not.toContain('42%');
  expect(w.text()).toContain('server had a problem');
});

test('an agreed http server: a quiet "Not encrypted (http)" label, no dialogs, even across visits and outages', async () => {
  down.add('https:');
  await pair(manualPairing('http://192.168.1.20:8080', 'test-token'), { confirmInsecure: async () => true });
  enterHooks.length = 0;
  const w = await show();
  expect(w.text()).toContain('Not encrypted (http)');
  expect(w.text()).toContain('42%');
  down.add('http:'); // server off
  await enterHooks.at(-1)!();
  await flushPromises();
  expect(w.text()).toContain('Offline');
  expect(w.text()).not.toContain('Re-check connection'); // offline is just offline
  down.delete('http:');
  await enterHooks.at(-1)!();
  await flushPromises();
  expect(alerts).toEqual([]);
  expect(w.text()).not.toContain('Something is wrong');
});

test('an https server that now only answers over http: a clear alert, a block banner, no admin writes, no way to agree', async () => {
  await pair(manualPairing('forecast.example.com', 'test-token'));
  enterHooks.length = 0;
  const w = await show();
  expect(w.text()).not.toContain('Not encrypted');
  down.add('https:');
  await enterHooks.at(-1)!();
  await flushPromises();
  await flushPromises();
  expect(forecastServer.blocked).toBe(DOWNGRADE_MESSAGE);
  expect(alerts.map((a) => a.header)).toEqual(['Something is wrong with the connection']);
  expect(w.text()).toContain('used to work over a secure (https) connection');
  expect(w.text()).not.toContain('Re-check connection');
  expect(w.text()).toContain('42%'); // the saved forecast still shows
  // https back: clears by itself
  down.delete('https:');
  await enterHooks.at(-1)!();
  await flushPromises();
  expect(forecastServer.blocked).toBeNull();
  expect(w.text()).not.toContain('used to work over a secure');
});

test('the forecast (built from Open-Meteo weather by the server) shows the linked Open-Meteo credit', async () => {
  for (const key of ['test-token', 'chs_test-share-token']) {
    await pair(manualPairing(URL_, key));
    const w = await show();
    expect(w.text()).toContain('Best sits');
    expect(w.text()).toContain('Weather data by Open-Meteo.com');
    expect(w.get('[data-test="open-meteo-link"]').attributes('href')).toBe('https://open-meteo.com/');
    expect(w.get('[data-test="cc-by-link"]').attributes('href')).toBe('https://creativecommons.org/licenses/by/4.0/');
    w.unmount();
    mounted.splice(mounted.indexOf(w), 1);
  }
});

const twoProps = [
  { property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }, { camera: 'cam-b', name: 'Trail' }] },
  { property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Creek' }] },
];

test('offline: the property and camera choices still show, from the saved list', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  properties = { status: 200, body: twoProps };
  enterHooks.length = 0;
  let w = await show();
  expect(w.text()).toContain('South tract');
  w.unmount();
  mounted.splice(mounted.indexOf(w), 1);
  // a fresh screen (as after a restart) with no connection
  down.add('https:');
  down.add('http:');
  w = await show();
  expect(w.text()).toContain('Offline');
  expect(w.text()).toContain('All properties');
  expect(w.text()).toContain('South tract');
  expect(w.text()).toContain('All cameras');
  expect(w.text()).toContain('Trail');
  // a property with no saved copy: the choices stay, so you can switch back
  await w.get('[data-test=pick-property]').setValue('2');
  await flushPromises();
  expect(w.text()).toContain('All properties');
});

test('a guest with one property: only the camera choice, no property choice; all in one compact row of drop-downs', async () => {
  down.add('https:');
  await pair(manualPairing('http://192.168.1.20:8080', 'chs_test-share-token'), { confirmInsecure: async () => true });
  properties = { status: 200, body: [twoProps[0]] };
  const w = await show();
  expect(w.text()).toContain('Not encrypted (http)');
  expect(w.find('[data-test=pick-property]').exists()).toBe(false);
  expect(w.get('[data-test=filters] [data-test=pick-camera]').text()).toContain('All cameras');
  expect(w.findAll('button.chip')).toHaveLength(0);
});
test("the Season log's Cameras picker is the same choice: changed there, the forecast follows it on return", async () => {
  await pair(manualPairing(URL_, 'test-token'));
  properties = { status: 200, body: twoProps };
  enterHooks.length = 0;
  leaveHooks.length = 0;
  const w = await show();
  expect((w.get('[data-test=pick-camera]').element as HTMLSelectElement).value).toBe('');
  await Promise.all(leaveHooks.map((f) => f()));
  forecastPick.propertyId = 1;
  forecastPick.cameraId = 'cam-b';
  (globalThis.fetch as any).mockClear();
  await enterHooks.at(-1)!();
  await flushPromises();
  expect((w.get('[data-test=pick-camera]').element as HTMLSelectElement).value).toBe('cam-b');
  const asked = (globalThis.fetch as any).mock.calls.map((c: any[]) => c[0] as string).filter((u: string) => u.includes('/api/v1/forecast'));
  expect(asked.some((u: string) => u.includes('cameras=cam-b'))).toBe(true);
  // and a pick here is the Season log's too
  await w.get('[data-test=pick-camera]').setValue('');
  await flushPromises();
  expect(forecastPick.cameraId).toBeUndefined();
});
test('a paired server reset to first-run setup: the explanation, Pair again, no old forecast', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  enterHooks.length = 0;
  const w = await show();
  expect(w.text()).toContain('42%');
  unclaimed = true;
  await enterHooks.at(-1)!();
  await flushPromises();
  expect(w.text()).toContain(SETUP_REQUIRED_MESSAGE);
  expect(w.text()).toContain('Pair again');
  expect(w.text()).not.toContain('42%');
  expect(w.text()).toMatch(/check your state's regulations/);
});

// ---------------------------------------------------------------- the forecast saved on the phone

const localTs = (offsetH: number) => {
  const d = new Date(Date.now() + offsetH * 3600e3);
  d.setMinutes(0, 0, 0);
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:00:00`;
};

/** Make every saved forecast copy look `hours` old. */
async function ageSaved(hours: number) {
  const db = await getDb();
  await db.run("UPDATE kv SET updated = ? WHERE k LIKE 'forecast-server:%|forecast|%'", Date.now() - hours * 3600e3);
}

describe('check for new versions (the server’s setting)', () => {
  const NEWER = { version: '0.1.29', update_check: true, update_available: true, latest_version: '0.1.30', checked_at: '2026-12-20T09:00:00',
    release_url: 'https://github.com/ilikehamradio/CheapHunterForecast/releases/tag/v0.1.30' };

  test('a newer version: a small notice in the Server section that opens the server’s How-to', async () => {
    statusExtra = NEWER;
    opened.length = 0;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const row = w.get('[data-test="update-notice"]');
    expect(row.text()).toContain('Version 0.1.30 is out (you have 0.1.29)');
    expect(row.text()).toContain('Tap for the steps to update your server');
    await row.trigger('click');
    await flushPromises();
    expect(opened).toEqual(['https://forecast.example.com/howto#update-the-server']);
    const paths = (globalThis.fetch as any).mock.calls.map((c: any[]) => new URL(c[0]).host);
    expect(paths.every((h: string) => h === 'forecast.example.com')).toBe(true); // never GitHub
  });

  test('the notice’s ✕ hides it until the next version, kept on the phone', async () => {
    statusExtra = NEWER;
    opened.length = 0;
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    const x = w.get('[data-test="update-notice-hide"]');
    expect(x.attributes('aria-label')).toBe('Hide until the next version');
    await x.trigger('click');
    await flushPromises();
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false);
    expect(opened).toEqual([]); // the ✕ doesn't also open the How-to
    expect(w.find('[data-test="update-check-row"]').exists()).toBe(true); // the switch stays
    expect((await Preferences.get({ key: 'forecastUpdateDismissed' })).value).toBe('0.1.30');
    w.unmount();
    w = await show(); // the page again: still hidden
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false);
    w.unmount();
    statusExtra = { ...NEWER, latest_version: '0.1.31' }; // a newer one: shown again
    w = await show();
    expect(w.get('[data-test="update-notice"]').text()).toContain('Version 0.1.31 is out');
  });

  test('the switch shows the setting and turns it on through the admin API', async () => {
    statusExtra = { version: '0.1.29', update_check: false, update_available: false, latest_version: null, checked_at: null };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const row = w.get('[data-test="update-check-row"]');
    expect(row.text()).toContain('Check for new versions');
    expect(row.text()).toContain('Nothing about you is sent.');
    const box = row.get('input[type="checkbox"]');
    expect((box.element as HTMLInputElement).checked).toBe(false);
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false);
    (box.element as HTMLInputElement).checked = true;
    await box.trigger('change');
    await flushPromises();
    const put = (globalThis.fetch as any).mock.calls.find((c: any[]) => c[1]?.method === 'PUT');
    expect(new URL(put[0]).pathname).toBe('/api/v1/admin/update-check');
    expect(JSON.parse(put[1].body)).toEqual({ enabled: true });
    expect((w.get('[data-test="update-check-row"] input').element as HTMLInputElement).checked).toBe(true);
  });

  test('an older server without the setting: no switch, no notice', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.text()).toContain('Photo queue');
    expect(w.find('[data-test="update-check-row"]').exists()).toBe(false);
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false);
  });

  test('a share key: never the switch or the notice', async () => {
    statusExtra = NEWER;
    await pair(manualPairing(URL_, 'chs_test-share-token'));
    const w = await show();
    expect(w.find('[data-test="update-check-row"]').exists()).toBe(false);
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false);
  });

  test('offline: no crash, no notice, no switch', async () => {
    statusExtra = NEWER;
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    w.unmount();
    mounted.splice(mounted.indexOf(w), 1);
    down.add('https:');
    down.add('http:');
    w = await show();
    expect(w.text()).toContain('Best sits');
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false);
    expect(w.find('[data-test="update-check-row"]').exists()).toBe(false);
  });
});

describe('offline', () => {
  const original = structuredClone(forecast.animals.deer_all);
  afterEach(() => {
    vi.useRealTimers();
    forecast.animals.deer_all = structuredClone(original);
  });

  async function savedThenOffline(hours = 1) {
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    w.unmount();
    mounted.splice(mounted.indexOf(w), 1);
    await ageSaved(hours);
    down.add('https:');
    down.add('http:');
    w = await show();
    return w;
  }

  test('no signal: the saved forecast, when it was saved, why it will not update; the regulations note stays', async () => {
    const w = await savedThenOffline(3);
    const banner = w.get('[data-test="saved-copy-banner"]');
    expect(banner.text()).toMatch(/^Offline: showing the forecast saved at .+ \(3 hours ago\)\./);
    expect(banner.text()).toContain("It won't update until you have signal or your server is back.");
    expect(w.find('[data-test="saved-copy-old"]').exists()).toBe(false);
    expect(w.text()).toContain('Best sits');
    expect(w.text()).toMatch(/check your state's regulations/);
    expect(w.text()).toContain("It's a guess");
    // one message, not a second one that sends people to doubt the address (A30)
    expect(w.text()).not.toContain('Check your signal and the address');
  });

  test('no signal and nothing saved: one plain banner, no "check the address" (A30)', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    down.add('https:');
    down.add('http:');
    const w = await show();
    expect(w.get('[data-test="forecast-error"]').text()).toContain("Can't reach your server. Check your signal, or that the server is on.");
    expect(w.text()).not.toContain('the address');
  });

  test('older than 12 hours: a clear warning', async () => {
    const w = await savedThenOffline(15);
    expect(w.get('[data-test="saved-copy-old"]').text()).toMatch(/more than 12 hours old/);
  });

  test('the server down (an error answer): said so, the saved copy shows', async () => {
    await pair(manualPairing('https://down.example.com', 'test-token'));
    // a copy saved while it still worked
    const db = await getDb();
    await db.run('INSERT INTO kv (k, v, updated) VALUES (?, ?, ?)', 'forecast-server:down.example.com|forecast|', JSON.stringify(forecast), Date.now() - 3600e3);
    const w = await show();
    expect(w.get('[data-test="saved-copy-banner"]').text()).toMatch(/^Your server had a problem: showing the forecast saved at/);
    expect(w.text()).toContain('server had a problem (HTTP 502)');
  });

  test('windows that have ended are left out of an old copy; past hours in the grid are grayed out', async () => {
    // Local noon today: the hour 2 h back is still today (just after midnight it would be yesterday, which the grid
    // leaves out), so the result doesn't depend on the clock or time zone the tests run in.
    const d = new Date();
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0) });
    forecast.animals.deer_all = {
      ...original,
      windows: [
        { start: localTs(-30), end: localTs(-28), p: 0.77 },
        { start: localTs(20), end: localTs(22), p: 0.42 },
      ],
      hours: [
        { ts: localTs(-2), p: 0.2, heat: 'hot' },
        { ts: localTs(30), p: 0.1, heat: 'warm' },
      ],
    } as any;
    const w = await savedThenOffline(30);
    expect(w.text()).toContain('42%');
    expect(w.text()).not.toContain('77%');
    const cells = w.findAll('.cell');
    expect(cells.some((c) => c.classes('past'))).toBe(true);
    expect(cells.some((c) => !c.classes('past'))).toBe(true);
  });

  test('every window ended: says so plainly', async () => {
    forecast.animals.deer_all = { ...original, windows: [{ start: localTs(-30), end: localTs(-28), p: 0.77 }] } as any;
    const w = await savedThenOffline(30);
    expect(w.text()).toContain('No good windows left in this saved forecast.');
  });

  test('signal back: it fetches again by itself and the banner goes', async () => {
    const w = await savedThenOffline(2);
    expect(w.find('[data-test="saved-copy-banner"]').exists()).toBe(true);
    down.clear();
    window.dispatchEvent(new Event('online'));
    await flushPromises();
    await flushPromises();
    expect(w.find('[data-test="saved-copy-banner"]').exists()).toBe(false);
    expect(w.text()).toContain('42%');
  });

  test('a key the server now refuses (403): Pair again, the saved copy deleted, nothing old offline', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    enterHooks.length = 0;
    const w = await show();
    expect(w.text()).toContain('42%');
    refuse = 403;
    await enterHooks.at(-1)!();
    await flushPromises();
    expect(w.text()).toContain('Pair again');
    expect(w.text()).not.toContain('42%');
    expect(await cachedForecast()).toBeNull();
    refuse = 0;
    down.add('https:');
    down.add('http:');
    const again = await show();
    expect(again.text()).not.toContain('42%');
    expect(again.find('[data-test="saved-copy-banner"]').exists()).toBe(false);
  });
});
