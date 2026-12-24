// The Server screen (A12): the Forecast page's "Server" button opens it. Pairing, the http note, the server's status
// and every admin tool live here, off the forecast's scroll. Ionic's plumbing is stubbed; the fake server and keys
// are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const alerts = vi.hoisted(() => [] as { header?: string; message?: string; buttons?: unknown[] }[]);
const opened = vi.hoisted(() => [] as string[]);
const pushed = vi.hoisted(() => [] as string[]);
/** What the next confirm dialogs answer. */
const answer = vi.hoisted(() => ({ role: 'confirm' as string }));
vi.mock('../../src/lib/platform/share', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/platform/share')>()),
  openExternal: vi.fn(async (url: string) => {
    opened.push(url);
    return true;
  }),
}));
vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  useIonRouter: () => ({ push: vi.fn((p: string) => pushed.push(p)), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  alertController: {
    create: vi.fn(async (o: { header?: string; message?: string; buttons?: unknown[] }) => {
      alerts.push(o);
      const confirm = (o.buttons ?? []).length > 1;
      return { present: async () => {}, onDidDismiss: async () => ({ role: confirm ? answer.role : 'cancel' }) };
    }),
  },
  useBackButton: vi.fn(),
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import ForecastPairPage from '../../src/views/ForecastPairPage.vue';

const URL_ = 'https://forecast.example.com';
/** More fields GET /status answers with. */
let statusExtra: Record<string, unknown> = {};
let down = new Set<string>();
/** A photo a few minutes ago, in the server's local-time form (never yesterday). */
const recentTs = (() => {
  const now = new Date();
  const d = new Date(Math.max(now.getTime() - 3 * 60e3, new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()));
  const z = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:00`;
})();

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = true;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  statusExtra = {};
  down = new Set();
  alerts.length = 0;
  opened.length = 0;
  pushed.length = 0;
  answer.role = 'confirm';
  resetLaunchStateForTests();
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    if (down.has(new URL(url).protocol)) throw new TypeError('Failed to fetch');
    const path = new URL(url).pathname;
    const tok = (init.headers?.Authorization ?? '').replace('Bearer ', '');
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (path === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    if (path === '/api/v1/whoami') return res(200, tok === 'test-token' ? { role: 'admin' } : { role: 'share', scopes: ['forecast'], cameras: null });
    if (path === '/api/v1/status')
      return tok === 'test-token'
        ? res(200, { data_as_of: recentTs, forecast_built_at: recentTs, queue: { pending: 2 }, cameras: [{ camera: 'cam-a', name: 'Feeder', photos: 3, last_photo: recentTs }], ...statusExtra })
        : res(403, {});
    if (path === '/api/v1/admin/web-signin') return res(tok === 'test-token' ? 200 : 403, { code: 'abc123', expires_in: 60 });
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
  const w = mount(ForecastPairPage);
  mounted.push(w);
  await flushPromises();
  await flushPromises();
  return w;
}
const row = (w: Awaited<ReturnType<typeof show>>, label: string) => w.findAll('button').find((b) => b.text().includes(label));

test('admin: every server tool that left the forecast is here, plus status, the connection and Disconnect (no dead ends)', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const tools = w.get('[data-test="server-tools"]').text();
  for (const t of ['Share with someone', 'Upload photos', 'Photos & storage', 'Server settings', 'Open web control panel']) expect(tools).toContain(t);
  for (const t of ['Test the connection', 'Disconnect from this server', 'Connect to another server']) expect(w.text()).toContain(t);
  await row(w, 'Upload photos')!.trigger('click');
  await row(w, 'Photos & storage')!.trigger('click');
  await row(w, 'Share with someone')!.trigger('click');
  expect(pushed).toEqual(['/forecast/upload', '/forecast/storage', '/forecast/share']);
  // the web control panel: asks first, then the browser
  await w.get('[data-test="web-panel"]').trigger('click');
  await flushPromises();
  expect(opened).toEqual([`${URL_}/`]);
});

test('the order: Connected, Server tools, Status, Test or disconnect, then Connect to another server', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const t = w.text();
  const at = (x: string) => t.indexOf(x);
  expect(at('Connected')).toBeGreaterThanOrEqual(0);
  expect(at('Connected')).toBeLessThan(at('Server tools'));
  expect(at('Server tools')).toBeLessThan(at('Status'));
  expect(at('Status')).toBeLessThan(at('Test or disconnect'));
  expect(at('Test or disconnect')).toBeLessThan(at('Connect to another server'));
});

test('A23: no network jargon on the Server screen ("http", "unpair", "re-check") outside the risk notes', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const rows = w.findAll('.label').map((l) => l.text()).join(' | ');
  expect(rows).not.toMatch(/https?\b|unpair|re-check|\bpair\b/i);
  const heads = w.findAll('h2').map((h) => h.text()).join(' | ');
  expect(heads).not.toMatch(/https?\b|unpair|\bpair/i);
});

test('admin: the server status, photo times by the day only (never a time of day: not a live game alert)', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const st = w.get('[data-test="server-status"]').text();
  expect(st).toContain('2 waiting');
  expect(st).toContain('Photos up to');
  expect(st).toContain('3 photos');
  expect(st).toContain('Last photo: Today');
  expect(st).not.toMatch(/\bago\b|\bminutes?\b|\b\d{1,2}:\d{2}\b/);
});

test('a share key: no status and no admin tools, never asks for the status', async () => {
  await pair(manualPairing(URL_, 'chs_test-share-token'));
  const w = await show();
  expect(w.find('[data-test="server-tools"]').exists()).toBe(false);
  expect(w.find('[data-test="server-status"]').exists()).toBe(false);
  const buttons = w.findAll('button').map((b) => b.text()).join(' | ');
  for (const t of ['Upload photos', 'Photos & storage', 'Server settings', 'Open web control panel', 'Check for new versions']) expect(buttons).not.toContain(t);
  expect(w.text()).toContain('Test the connection');
  const paths = (globalThis.fetch as any).mock.calls.map((c: any[]) => new URL(c[0]).pathname);
  expect(paths).not.toContain('/api/v1/status');
});

test('offline: the tools still show (no status), no crash', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  down.add('https:');
  down.add('http:');
  const w = await show();
  expect(w.find('[data-test="server-status"]').exists()).toBe(false);
  expect(w.get('[data-test="server-tools"]').text()).toContain('Upload photos');
});

test('A23: an http server on the home network says "Home network only", with the risk kept in plain words', async () => {
  down.add('https:');
  await pair(manualPairing('http://192.168.1.20:8080', 'test-token'), { confirmInsecure: async () => true });
  const w = await show();
  const c = w.get('[data-test="connection-row"]').text();
  expect(c).toContain('Home network only');
  expect(c).toContain('Safe on your home Wi-Fi. Not safe over the internet');
  expect(c).toMatch(/switches to a secure link \(https\) on its own/);
  expect(c).toMatch(/You allowed it on /);
  expect(w.get('[data-test="http-off"]').text()).toContain('Turn off home-network mode');
});

test('A23: an http server outside the home network says "Not secure" and why', async () => {
  down.add('https:');
  await pair(manualPairing('http://forecast.example.com:8080', 'test-token'), { confirmInsecure: async () => true });
  const w = await show();
  const c = w.get('[data-test="connection-row"]').text();
  expect(c).toContain('Not secure');
  expect(c).toMatch(/anyone on the network between you and the server can copy your key/);
  expect(w.get('[data-test="http-off"]').text()).toContain('Stop using the unencrypted link');
});

test('A23: an https server: "Secure", no http rows', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.get('[data-test="connection-row"]').text()).toContain('Secure');
  expect(w.text()).not.toContain('Not secure');
  expect(w.find('[data-test="http-off"]').exists()).toBe(false);
});

test('A23: Disconnect asks in plain words; canceling keeps the server', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  answer.role = 'cancel';
  await w.get('[data-test="disconnect"]').trigger('click');
  await flushPromises();
  expect(alerts.at(-1)?.header).toBe('Disconnect from this server?');
  expect(forecastServer.pairing).not.toBeNull();
  answer.role = 'confirm';
  await w.get('[data-test="disconnect"]').trigger('click');
  await flushPromises();
  expect(forecastServer.pairing).toBeNull();
});

test('photos waiting for a camera: the status says so and leads to Server settings (admin only)', async () => {
  statusExtra = { waiting_for_camera: { total: 12, storages: [{ storage: 2, photos: 12 }] } };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const r = w.get('[data-test="waiting-for-camera"]');
  expect(r.text()).toContain('12 photos at the top of a storage are waiting for a camera.');
  expect(r.text()).toContain('Pick one in Server settings → Folders & cameras.');
  expect(r.element.tagName).toBe('BUTTON');
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(() => {});
  await r.trigger('click');
  await flushPromises();
  const paths = (globalThis.fetch as any).mock.calls.map((c: any[]) => new URL(c[0]).pathname);
  expect(paths).toContain('/api/v1/admin/web-signin');
  submit.mockRestore();
});

test('photos waiting for a camera: nothing shown for none, or from a server that does not say', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  let w = await show();
  expect(w.text()).toContain('Photo queue');
  expect(w.find('[data-test="waiting-for-camera"]').exists()).toBe(false);
  w.unmount();
  mounted.splice(mounted.indexOf(w), 1);
  statusExtra = { waiting_for_camera: { total: 0, storages: [] } };
  w = await show();
  expect(w.find('[data-test="waiting-for-camera"]').exists()).toBe(false);
});

test('no location set: says so and leads to Server settings', async () => {
  statusExtra = { location_set: false };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const r = w.get('[data-test="no-location"]');
  expect(r.text()).toContain('No location set: no weather forecast');
  expect(r.element.tagName).toBe('BUTTON');
});

describe('check for new versions (the server’s setting)', () => {
  const NEWER = { version: '0.1.29', update_check: true, update_available: true, latest_version: '0.1.30', checked_at: '2026-12-20T09:00:00',
    release_url: 'https://github.com/ilikehamradio/CheapHunterForecast/releases/tag/v0.1.30' };

  test('a newer version: a small notice in the status that opens the server’s How-to', async () => {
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
    expect(w.text()).toContain('Server tools');
    expect(w.find('[data-test="update-notice"]').exists()).toBe(false);
    expect(w.find('[data-test="update-check-row"]').exists()).toBe(false);
  });
});

