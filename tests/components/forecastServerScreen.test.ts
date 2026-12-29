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
  onIonViewDidLeave: vi.fn(),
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

import { disconnectWords, forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import ForecastPairPage from '../../src/views/ForecastPairPage.vue';

const URL_ = 'https://forecast.example.com';
/** More fields GET /status answers with. */
let statusExtra: Record<string, unknown> = {};
let down = new Set<string>();
/** Keys the server no longer accepts (a removed device, a changed key): 401 for everything but /health. */
let removedKeys = new Set<string>();
/** What GET /status answers instead of the status (a server error), or 0. */
let statusFails = 0;
/** What GET /forecast answers (null: 404, as before). */
let forecastAnswer: any = null;
/** What GET /recheck answers (null: an older server, 404), and the calls made to it. */
let recheckState: any = null;
const recheckCalls: { path: string; body: any; tok: string }[] = [];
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
  removedKeys = new Set();
  statusFails = 0;
  forecastAnswer = null;
  recheckState = null;
  recheckCalls.length = 0;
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
    if (removedKeys.has(tok)) return res(401, { detail: 'Invalid or revoked access key' });
    if (path === '/api/v1/status' && statusFails) return res(statusFails, {});
    if (path === '/api/v1/forecast' && forecastAnswer) return res(200, forecastAnswer);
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
    if (path.startsWith('/api/v1/recheck')) {
      if (tok !== 'test-token') return res(403, {});
      if (!recheckState) return res(404, {});
      recheckCalls.push({ path, body: init.body ? JSON.parse(init.body) : undefined, tok });
      if (path === '/api/v1/recheck/pause') recheckState.job.paused = true;
      if (path === '/api/v1/recheck/resume') recheckState.job.paused = false;
      if (path === '/api/v1/recheck/notice/dismiss') recheckState.notice = null;
      if (path === '/api/v1/recheck/undo') {
        recheckState.runs[0].undone = true;
        return res(200, { photos: 7, ...recheckState });
      }
      return res(200, recheckState);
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
  for (const t of ['Share with someone', 'Upload photos', 'Photos & storage', 'Server settings', 'Server settings in a browser']) expect(tools).toContain(t);
  for (const t of ['Test the connection', 'Disconnect from this server', 'Connect to another server']) expect(w.text()).toContain(t);
  await row(w, 'Upload photos')!.trigger('click');
  await row(w, 'Photos & storage')!.trigger('click');
  await row(w, 'Share with someone')!.trigger('click');
  expect(pushed).toEqual(['/forecast/upload', '/forecast/storage', '/forecast/share']);
  // A9: two clearly named ways to the same settings: here in the app (signed in for you) or in a browser (downloads)
  expect(row(w, 'Server settings')!.text()).toContain('here in the app, signed in for you');
  expect(w.get('[data-test="web-panel"]').text()).toContain('for downloads such as backups');
  // the browser one opens at once: no confirm (nothing changes), so answering "cancel" can't stop it
  answer.role = 'cancel';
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
  for (const t of ['Upload photos', 'Photos & storage', 'Server settings', 'Server settings in a browser', 'Check for new versions']) expect(buttons).not.toContain(t);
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
  await pair(manualPairing('http://192.168.50.20:8080', 'test-token'), { confirmInsecure: async () => true });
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

test('a fast double tap on Disconnect or on Turn off home-network mode asks once (made-up data)', async () => {
  down.add('https:');
  await pair(manualPairing('http://10.0.0.20:8080', 'test-token'), { confirmInsecure: async () => true }); // a made-up private address; the fake fetch answers
  const w = await show();
  answer.role = 'cancel';
  for (const [row, header] of [['disconnect', 'Disconnect from this server?'], ['http-off', '?']] as const) {
    alerts.length = 0;
    const el = w.get(`[data-test="${row}"]`);
    void el.trigger('click');
    void el.trigger('click');
    void el.trigger('click');
    await flushPromises();
    expect(alerts.filter((a) => (a as { header?: string }).header?.endsWith(header))).toHaveLength(1);
    expect(alerts).toHaveLength(1);
  }
  expect(forecastServer.pairing).not.toBeNull();
  // and the row still works afterwards
  alerts.length = 0;
  await w.get('[data-test="disconnect"]').trigger('click');
  await flushPromises();
  expect(alerts).toHaveLength(1);
});

test('the Disconnect box says what really happens: a device added by code loses its key on the server; another key keeps working', async () => {
  const words = (token: unknown) => disconnectWords({ token } as never);
  expect(words('chd_made-up-device-key')).toContain("This device's key is also removed from your server");
  expect(words('chd_made-up-device-key')).toContain('needs a new pairing code');
  expect(words('chd_made-up-device-key')).toContain("If the server can't be reached right now");
  for (const t of ['test-token', 'chs_test-share-token', '', 'CHD_x', ' chd_x']) {
    expect(words(t)).toContain('Nothing on the server changes and the key still works');
    expect(words(t)).not.toContain('removed from your server');
  }
  // junk: never a crash, never the old claim
  for (const p of [null, undefined, {}, { token: 5 }, { token: null }] as never[]) expect(disconnectWords(p)).toContain('Nothing on the server changes');
  for (const t of ['chd_x', 'test-token']) expect(words(t)).not.toMatch(/The server itself is not changed|undefined|null/);
  // on the screen
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  answer.role = 'cancel';
  await w.get('[data-test="disconnect"]').trigger('click');
  await flushPromises();
  expect((alerts.at(-1) as { message?: string }).message).toBe(disconnectWords({ token: 'test-token' }));
});

test('photos waiting for a camera: the status says so and leads to Server settings (admin only)', async () => {
  statusExtra = { waiting_for_camera: { total: 12, storages: [{ storage: 2, photos: 12 }] } };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const r = w.get('[data-test="waiting-for-camera"]');
  expect(r.text()).toContain('12 photos at the top of a storage are waiting for a camera.');
  expect(r.text()).toContain("Pick one on the server's web page: Settings › Photos & storage › Folders and cameras.");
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

test('the server has no animal models: a row says so and opens Server settings at Advanced; an older server or junk says nothing', async () => {
  statusExtra = { detector_installed: false };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const r = w.get('[data-test="no-models"]');
  expect(r.text()).toContain('The animal models are missing');
  expect(r.text()).toContain('Detection models');
  const sent: string[] = [];
  const submit = vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(function (this: HTMLFormElement) {
    sent.push(String(new FormData(this).get('section')));
  });
  await r.trigger('click');
  await flushPromises();
  submit.mockRestore();
  expect(sent).toEqual(['advanced']);
  for (const x of [{}, { detector_installed: true }, { detector_installed: null }, { detector_installed: 'no' }, { detector_installed: 0 }]) {
    statusExtra = x;
    expect((await show()).find('[data-test="no-models"]').exists()).toBe(false);
  }
});

test('no location set: says so and leads to Server settings', async () => {
  statusExtra = { location_set: false };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const r = w.get('[data-test="no-location"]');
  expect(r.text()).toContain('No location set: no sunrise, sunset, weather or week forecast');
  expect(r.element.tagName).toBe('BUTTON');
});

test('the server can\'t be reached: said at the top (not just "Connected"), with a tap to try again', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  down.add('https:');
  const w = await show();
  const r = w.get('[data-test="server-unreachable"]');
  expect(r.text()).toContain("Can't reach your server right now");
  expect(r.text()).toContain('Check your signal');
  down.clear();
  await r.trigger('click');
  await flushPromises();
  expect(w.find('[data-test="server-unreachable"]').exists()).toBe(false);
  expect(w.text()).toContain('Photo queue');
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


describe('Animal model: checking photos again after a better model (BioCLIP 2)', () => {
  const running = () => ({
    job: { id: 1, job: 'recheck:1', embed: true, done: 400, total: 1000, photos_total: 300, changed: 25, paused: false, minutes_left: 3 },
    notice: { from: 'bioclip', to: 'bioclip2', name: 'BioCLIP 2', from_name: 'BioCLIP' },
    below: 0.6,
    model: { id: 'bioclip2', name: 'BioCLIP 2' },
    runs: [],
  });

  test('the progress, the time left and the notice; Pause then Resume, with the admin key only', async () => {
    recheckState = running();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const card = w.get('[data-test="recheck"]');
    expect(card.text()).toContain('Now using BioCLIP 2, a better animal model');
    expect(card.text()).toContain('Your own fixes stay');
    const job = w.get('[data-test="recheck-job"]').text();
    expect(job).toContain('Checking photos again: 40% (400 of 1,000 animals in 300 photos)');
    expect(job).toContain('About 3 min left');
    expect(job).toContain('25 labels changed so far');
    expect(job).toContain('New photos come first');
    expect(w.get('[role="progressbar"]').attributes('aria-valuenow')).toBe('40');
    // between Server tools and Status
    const t = w.text();
    expect(t.indexOf('Server tools')).toBeLessThan(t.indexOf('Animal model'));
    expect(t.indexOf('Animal model')).toBeLessThan(t.indexOf('Photos up to'));

    await w.get('[data-test="recheck-pause"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="recheck-job"]').text()).toContain('Paused: 40%');
    expect(w.get('[data-test="recheck-job"]').text()).toContain('Resume to carry on where it stopped');
    expect(w.get('[data-test="recheck-pause"]').text()).toContain('Resume');
    await w.get('[data-test="recheck-pause"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="recheck-pause"]').text()).toContain('Pause');
    expect(recheckCalls.map((c) => c.path)).toEqual(expect.arrayContaining(['/api/v1/recheck/pause', '/api/v1/recheck/resume']));
    expect(recheckCalls.every((c) => c.tok === 'test-token')).toBe(true);
  });

  test('the notice closes with its ✕ (on the server, for the web page too)', async () => {
    recheckState = running();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await w.get('[data-test="recheck-notice-hide"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="recheck-notice"]').exists()).toBe(false);
    expect(recheckCalls.some((c) => c.path === '/api/v1/recheck/notice/dismiss')).toBe(true);
    expect(w.find('[data-test="recheck-job"]').exists()).toBe(true);
  });

  test('done: the last check can be undone, after a question; the owner’s fixes stay', async () => {
    recheckState = { ...running(), job: null, notice: null, runs: [{ job: 'recheck:1', boxes: 12, photos: 7, at: '2026-12-20T09:00:00', undone: false }] };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const undo = w.get('[data-test="recheck-undo"]');
    expect(undo.text()).toContain('The last check changed 7 photos (12 animals)');
    await undo.trigger('click');
    await flushPromises();
    expect(alerts.some((a) => a.header === 'Undo the last check?' && /Your own fixes stay/.test(a.message ?? ''))).toBe(true);
    expect(recheckCalls.find((c) => c.path === '/api/v1/recheck/undo')?.body).toEqual({ job: 'recheck:1' });
    expect(w.find('[data-test="recheck"]').exists()).toBe(false);
  });

  test('nothing running, nothing to undo, an older server or a share key: no card, nothing asked', async () => {
    recheckState = { ...running(), job: null, notice: null };
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    expect(w.find('[data-test="recheck"]').exists()).toBe(false);
    w.unmount();
    recheckState = null;
    w = await show();
    expect(w.find('[data-test="recheck"]').exists()).toBe(false);
    w.unmount();
    recheckState = running();
    recheckCalls.length = 0;
    await pair(manualPairing(URL_, 'chs_share'));
    w = await show();
    expect(w.find('[data-test="recheck"]').exists()).toBe(false);
    expect(recheckCalls).toEqual([]);
  });
});

describe('one clear state when the server can\'t be used (M3, L4)', () => {
  const sayings = ['Connected', "Can't reach your server right now", 'Tap to try again', "didn't accept this key"];

  test('a device the owner removed: "Not connected", this device was removed, and the way to pair again right under it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    removedKeys.add('test-token');
    const w = await show();
    const top = w.get('[data-test="connected-section"]');
    expect(top.text()).toContain('Not connected');
    const r = w.get('[data-test="server-removed"]');
    expect(r.text()).toContain('This device was removed from your server');
    expect(r.text()).toContain('Pair again below');
    // not a row that looks like it opens something or can be tried again
    expect(r.element.tagName).toBe('DIV');
    // none of the three statements that disagreed
    for (const s of sayings) expect(top.text().replace('Not connected', '')).not.toContain(s);
    expect(w.find('[data-test="server-unreachable"]').exists()).toBe(false);
    // the action: the connect choices, under "Pair again", before anything else
    const again = w.get('[data-test="pair-again"]');
    expect(again.text()).toContain('How do you want to pair again?');
    expect(again.find('[data-test="connect-scan"]').exists()).toBe(true);
    expect(again.find('[data-test="connect-type"]').exists()).toBe(true);
    // nothing that needs the key is offered, and the choices aren't shown twice
    expect(w.find('[data-test="server-tools"]').exists()).toBe(false);
    expect(w.find('[data-test="server-status"]').exists()).toBe(false);
    expect(w.find('[data-test="connection-row"]').exists()).toBe(false);
    expect(w.text()).not.toContain('Test the connection');
    expect(w.text()).not.toContain('Full access to this server');
    expect(w.findAll('[data-test="connect-choices"]')).toHaveLength(1);
    // still a way out, and the address is still shown
    expect(w.get('[data-test="disconnect"]').text()).toContain('Disconnect from this server');
    expect(top.text()).toContain(URL_);
    // picking a way opens its step (no dead end)
    await again.get('[data-test="connect-type"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="step-type"]').exists()).toBe(true);
  });

  test('a share key the owner removed: says the key no longer works and to ask for a new one', async () => {
    await pair(manualPairing(URL_, 'buddy-token'));
    removedKeys.add('buddy-token');
    const w = await show();
    expect(w.get('[data-test="connected-section"]').text()).toContain('Not connected');
    const r = w.get('[data-test="server-removed"]');
    expect(r.text()).toContain('This key no longer works');
    expect(r.text()).toContain('Ask them for a new key');
    expect(w.get('[data-test="pair-again"]').text()).toContain('How do you want to connect again?');
    expect(w.text()).not.toContain('Read-only share');
  });

  test('a share key with the server off: said at the top with a tap to try again, not a bare "Connected" (L4)', async () => {
    await pair(manualPairing(URL_, 'buddy-token'));
    down.add('https:');
    const w = await show();
    const r = w.get('[data-test="server-unreachable"]');
    expect(r.text()).toContain("Can't reach your server right now");
    expect(r.text()).toContain('Check your signal');
    expect(w.find('[data-test="server-removed"]').exists()).toBe(false);
    // round 2, N8: the heading over it doesn't say "Connected" while the server can't be reached
    const heading = () => w.get('[data-test="connected-section"] h2').text();
    expect(heading()).toBe('Your server');
    down.clear();
    await r.trigger('click');
    await flushPromises();
    expect(w.find('[data-test="server-unreachable"]').exists()).toBe(false);
    expect(heading()).toBe('Connected');
    expect(w.text()).toContain('Read-only share');
    expect(w.text()).toContain('Best times to hunt · all cameras');     // what this phone can see, in the words the key was made with
  });

  test('a share key on a server that answers: just Connected', async () => {
    await pair(manualPairing(URL_, 'buddy-token'));
    const w = await show();
    expect(w.get('[data-test="connected-section"]').text()).toContain('Connected');
    expect(w.find('[data-test="server-unreachable"]').exists()).toBe(false);
    expect(w.find('[data-test="server-removed"]').exists()).toBe(false);
  });

  test.each([500, 502, 503])('the server answers with an error of its own (HTTP %i): not "can\'t reach", and a tap tries again', async (code) => {
    await pair(manualPairing(URL_, 'test-token'));
    statusFails = code;
    const w = await show();
    const r = w.get('[data-test="server-unreachable"]');
    expect(r.text()).toContain('Your server answered with a problem');
    expect(r.text()).not.toContain("Can't reach");
    expect(r.text()).toContain('Tap to try again');
    expect(w.get('[data-test="connected-section"]').text()).toContain('Connected');
    expect(w.find('[data-test="server-tools"]').exists()).toBe(true); // the tools still show
    statusFails = 0;
    await r.trigger('click');
    await flushPromises();
    expect(w.find('[data-test="server-unreachable"]').exists()).toBe(false);
    expect(w.text()).toContain('Photo queue');
  });

  test('the try-again row carries a try-again mark, not the › of a row that opens a screen', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    down.add('https:');
    const w = await show();
    const r = w.get('[data-test="server-unreachable"]');
    expect(r.element.tagName).toBe('BUTTON');
    expect(r.html()).not.toContain('chevron-right');
  });

  test('a removed device that pairs again is Connected again', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    removedKeys.add('test-token');
    const w = await show();
    expect(w.find('[data-test="server-removed"]').exists()).toBe(true);
    removedKeys.clear();
    w.unmount();
    const w2 = await show();
    expect(w2.find('[data-test="server-removed"]').exists()).toBe(false);
    expect(w2.get('[data-test="connected-section"]').text()).not.toContain('Not connected');
  });
});

describe('no location on some properties only (M1): the Status row names them', () => {
  const props = (...p: [string, unknown][]) => p.map(([name, location_set], i) => ({ property_id: i + 1, name, location_set, cameras: [] }));

  test('a location on one of three: the two without are named, and it does not say the whole week has no forecast', async () => {
    statusExtra = { location_set: false };
    forecastAnswer = { status: 'ok', animals: {}, hours: [], location_missing: true, properties: props(['West Fork', false], ['Home place', true], ['North ridge', false]) };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const r = w.get('[data-test="no-location"]');
    expect(r.text()).toContain('No location set for West Fork and North ridge');
    expect(r.text()).toContain('No sunrise, sunset, weather or week forecast there');
    expect(r.text()).not.toContain('No location set: no sunrise');
    expect(r.element.tagName).toBe('BUTTON');
  });

  test.each([
    ['no property has one', { status: 'ok', animals: {}, hours: [], location_missing: true, properties: props(['Home place', false]) }],
    ['the forecast cannot be read (an older server, or none yet)', null],
    ['the forecast is junk', { animals: 'x', properties: 'y', location_missing: 'maybe' }],
    ['the properties have no names', { status: 'ok', animals: {}, properties: props(['', false], [5 as any, true]) }],
  ])('%s: the plain row, as before', async (_what, fc) => {
    statusExtra = { location_set: false };
    forecastAnswer = fc;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.get('[data-test="no-location"]').text()).toContain('No location set: no sunrise, sunset, weather or week forecast');
  });

  test('a location set: no row, whatever the forecast says', async () => {
    forecastAnswer = { status: 'ok', animals: {}, location_missing: true, properties: props(['West Fork', false], ['Home place', true]) };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.find('[data-test="no-location"]').exists()).toBe(false);
  });
});

describe('Status: "Forecast checked through" beside "Photos up to"', () => {
  const day = (ts: string) => {
    const d = new Date(+ts.slice(0, 4), +ts.slice(5, 7) - 1, +ts.slice(8, 10));
    return d.toLocaleDateString([], { year: d.getFullYear() === new Date().getFullYear() ? undefined : 'numeric', month: 'short', day: 'numeric' });
  };
  /** A day two weeks back, as the server writes it (never today or yesterday, whatever day the tests run). */
  const BACK = (() => {
    const d = new Date(Date.now() - 14 * 86400e3);
    const z = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T17:00:00`;
  })();
  const rows = (w: Awaited<ReturnType<typeof show>>) => w.get('[data-test="server-status"]').findAll('.row').map((r) => r.text());

  test('a server that sends fit_through: the day, right after Photos up to', async () => {
    forecastAnswer = { status: 'ok', animals: {}, hours: [], fit_through: BACK, fit_hours_left_out: 212, cameras_left_out: 1 };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const r = w.get('[data-test="fit-through"]');
    expect(r.text()).toBe(`Forecast checked through${day(BACK)}`);
    expect(r.text()).not.toMatch(/\d:\d\d|AM|PM/); // a day, never a time of day
    const all = rows(w);
    const at = all.findIndex((t) => t.startsWith('Photos up to'));
    expect(all[at + 1]).toContain('Forecast checked through');
    expect(all[at + 2]).toContain('Forecast built');
  });

  test.each([
    ['a server that does not send it (v0.1.42)', { status: 'ok', animals: {}, hours: [] }],
    ['null: nothing waits', { status: 'ok', animals: {}, hours: [], fit_through: null }],
    ['an empty string', { status: 'ok', animals: {}, fit_through: '' }],
    ['words', { status: 'ok', animals: {}, fit_through: 'last week' }],
    ['a number', { status: 'ok', animals: {}, fit_through: 20261212 }],
    ['a list', { status: 'ok', animals: {}, fit_through: [BACK] }],
    ['Feb 30', { status: 'ok', animals: {}, fit_through: '2026-02-30T06:00:00' }],
    ['a date years ahead', { status: 'ok', animals: {}, fit_through: '2099-01-01T00:00:00' }],
    ['no forecast to read (404)', null],
  ])('%s: no row, and the Status is as before', async (_what, fc) => {
    forecastAnswer = fc;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.find('[data-test="fit-through"]').exists()).toBe(false);
    const all = rows(w);
    const at = all.findIndex((t) => t.startsWith('Photos up to'));
    expect(all[at + 1]).toContain('Forecast built');
    expect(w.get('[data-test="server-status"]').text()).not.toMatch(/\bNaN\b|Invalid Date|\bundefined\b|—Forecast checked/);
  });

  test('a share key has no Status, so no row', async () => {
    forecastAnswer = { status: 'ok', animals: {}, fit_through: BACK };
    await pair(manualPairing(URL_, 'buddy-token'));
    const w = await show();
    expect(w.find('[data-test="fit-through"]').exists()).toBe(false);
  });
});
