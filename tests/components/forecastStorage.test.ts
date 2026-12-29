// The Photos & storage screen and the forecast screen's import banner, against a fake server with a fake event
// stream. Ionic's page plumbing is stubbed. The server, keys, cards and numbers are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[] }));
const hooks = vi.hoisted(() => ({ leave: [] as (() => void)[], enter: [] as (() => void)[] }));
const dialogs = vi.hoisted(() => ({ answer: 'confirm', headers: [] as string[], toasts: [] as string[] }));
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', { class: name }, slots.default?.()) });
  return {
    onIonViewWillEnter: (f: () => void) => {
      hooks.enter.push(f);
      onMounted(f);
    },
    onIonViewDidLeave: (f: () => void) => hooks.leave.push(f),
    useIonRouter: () => ({ push: (p: string) => nav.pushed.push(p), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
    IonRefresher: pass('ion-refresher'),
    IonRefresherContent: pass('ion-refresher-content'),
    alertController: {
      create: vi.fn(async (o: any) => {
        dialogs.headers.push(o.header);
        const confirm = (o.buttons ?? []).length > 1;
        return { present: async () => {}, onDidDismiss: async () => ({ role: confirm ? dialogs.answer : 'cancel' }) };
      }),
    },
    useBackButton: vi.fn(),
    toastController: { create: vi.fn(async (o: any) => (dialogs.toasts.push(o.message), { present: async () => {} })) },
    actionSheetController: { create: vi.fn() },
  };
});
vi.mock('vue-router', () => ({ useRoute: () => ({ query: {} }), routeLocationKey: Symbol('route') }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
const copied = vi.hoisted(() => [] as string[]);
vi.mock('../../src/lib/platform/share', async (orig) => ({ ...(await orig<any>()), copyText: async (t: string) => void copied.push(t) }));

import { endHostSessionForTests, forecastServer, manualPairing, pair, resetLaunchStateForTests, useHostSession } from '../../src/lib/forecastServer';
import ForecastPage from '../../src/views/ForecastPage.vue';
import ForecastPairPage from '../../src/views/ForecastPairPage.vue';
import ForecastStoragePage from '../../src/views/ForecastStoragePage.vue';

const URL_ = 'https://forecast.example.com';
const enc = new TextEncoder();
const STORAGE = {
  hardware: { model: 'Raspberry Pi 5 Model B', is_pi: true },
  drive: { present: true, label: 'TRAILCAMS', fs: 'exfat', total_bytes: 1_000_000_000_000, free_bytes: 30_000_000_000, low_space: true },
  sftp: { enabled: true, port: 2222, user: 'photos', fingerprint: 'SHA256:made-up-fingerprint-for-tests', password: 'never-shown' },
  auto_import: { enabled: true, supported: false, reason: 'This server runs in a container without USB access.' },
};
const imp = (o: any = {}) => ({
  id: 'imp-1', source: 'sd', card_label: 'CAM1', camera: 'Water hole', state: 'copying', files_total: 300, files_done: 120, files_skipped: 6,
  bytes_total: 4_000_000_000, bytes_done: 1_000_000_000, rate_bps: 25_000_000, eta_s: 125, started_at: '2026-11-20T10:00:00Z', finished_at: null,
  error: null, safe_to_remove: false, ...o,
});

let calls: string[] = [];
let streams: { ctrl: ReadableStreamDefaultController<Uint8Array>; signal: AbortSignal }[] = [];
let picks: any[] = [];
let server: { old: boolean; active: any; recent: any[] };

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  calls = [];
  picks = [];
  streams = [];
  copied.length = 0;
  nav.pushed.length = 0;
  hooks.leave.length = hooks.enter.length = 0;
  dialogs.answer = 'confirm';
  dialogs.headers.length = dialogs.toasts.length = 0;
  server = { old: false, active: imp(), recent: [imp({ id: 'imp-0', state: 'done', safe_to_remove: true, finished_at: '2026-11-19T09:00:00Z' })] };
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    calls.push(`${init.method ?? 'GET'} ${u.pathname}`);
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    const auth = init.headers?.Authorization;
    const role = auth === 'Bearer test-token' || init.headers?.['X-CheapHunter-Shell'] ? 'admin' : auth === 'Bearer chs_share' ? 'share' : null;
    if (!role) return res(401, {});
    if (u.pathname === '/api/v1/whoami') return res(200, { role, scopes: ['forecast'], properties: null, cameras: null });
    if (u.pathname === '/api/v1/properties') return res(200, []);
    if (u.pathname === '/api/v1/forecast') return res(200, { status: 'ok', hours: [], animals: {} });
    if (u.pathname === '/api/v1/status') return role === 'admin' ? res(200, { cameras: [] }) : res(403, {});
    if (u.pathname.startsWith('/api/v1/admin/')) {
      if (role !== 'admin') return res(403, {});
      if (server.old) return res(404, { detail: 'Not Found' });
    }
    if (u.pathname === '/api/v1/admin/storage') return res(200, STORAGE);
    if (u.pathname === '/api/v1/admin/imports') return res(200, { active: server.active, recent: server.recent });
    if (u.pathname === '/api/v1/admin/imports/imp-1/cancel') return res(202, null);
    if (u.pathname === '/api/v1/admin/imports/imp-1/camera') return (picks.push(JSON.parse(init.body)), res(200, {}));
    if (u.pathname === '/api/v1/admin/uploads') return res(200, { cameras: [{ camera: 'water', name: 'Water hole' }] });
    if (u.pathname === '/api/v1/admin/imports/events') {
      let ctrl!: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({ start: (c) => void (ctrl = c) });
      init.signal?.addEventListener('abort', () => {
        try {
          ctrl.error(new DOMException('aborted', 'AbortError'));
        } catch {
          /* closed */
        }
      });
      streams.push({ ctrl, signal: init.signal });
      return { ok: true, status: 200, body };
    }
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));
async function show(c: any) {
  const w = mount(c);
  mounted.push(w);
  for (let i = 0; i < 6; i++) await flushPromises();
  return w;
}
const send = async (o: any) => {
  streams[streams.length - 1].ctrl.enqueue(enc.encode(`event: import\ndata: ${JSON.stringify(imp(o))}\n\n`));
  for (let i = 0; i < 4; i++) await flushPromises();
};
const admin = () => calls.filter((c) => c.includes('/admin/'));

describe('Photos & storage screen', () => {
  test('no server paired: says so, with Connect a server (A11), not a dead end', async () => {
    const w = await show(ForecastStoragePage);
    expect(w.get('[data-test="not-paired"]').text()).toContain('No forecast server paired.');
    await w.get('[data-test="connect-server"]').trigger('click');
    expect(nav.pushed).toContain('/forecast/pair');
  });
  test('on the server’s own pages: names its Settings, with one tap there; no phone and no web control panel', async () => {
    useHostSession({ url: URL_, token: '', role: 'admin', pairedAt: 1 } as any);
    const w = await show(ForecastStoragePage);
    expect(w.text()).not.toMatch(/web control panel|this phone|your phone/);
    expect(w.text()).toContain('nothing here is kept on this device');
    await w.get('[data-test="storage-settings"]').trigger('click');
    expect(nav.pushed).toContain('/settings/photos');
    endHostSessionForTests();
  });
  test('admin: drive, low space, SFTP details with Copy buttons, SD import reason; never a password', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastStoragePage);
    const t = w.text();
    expect(t).toContain('TRAILCAMS');
    expect(t).toContain('30.0 GB free');
    expect(w.find('[data-test="low-space"]').exists()).toBe(true);
    expect(t).toContain('2222');
    expect(t).toContain('photos');
    expect(w.find('[data-test="fingerprint"]').text()).toBe('SHA256:made-up-fingerprint-for-tests');
    expect(t).not.toContain('never-shown');
    expect(t).toContain('Not available');
    expect(t).toContain('This server runs in a container without USB access.');
    expect(t).toContain('Raspberry Pi 5 Model B');
    for (const label of ['address', 'port', 'user', 'fingerprint']) await w.find(`button[aria-label="Copy the ${label}"]`).trigger('click');
    await flushPromises();
    expect(copied).toEqual(['forecast.example.com', '2222', 'photos', 'SHA256:made-up-fingerprint-for-tests']);
    expect(w.findAll('img').length).toBe(0);
    await w.find('[data-test="upload-row"]').trigger('click');
    expect(nav.pushed).toContain('/forecast/upload');
  });

  test('a card seen for the first time: asks which camera, sends it, and the question goes', async () => {
    server.active = imp({ state: 'detected', camera: null, files_total: null, files_done: 0, files_skipped: 0, bytes_total: null, bytes_done: 0 });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastStoragePage);
    expect(w.get('[data-test="active"]').text()).toContain('Found card CAM1. Which camera is it from?');
    const go = async () => (await w.get('[data-test="card-camera"]').trigger('submit'), await flushPromises());
    await go();
    expect(w.get('[data-test="card-camera-error"]').text()).toContain('Pick the camera');
    const pick = w.get('[data-test="card-camera-pick"]');
    await pick.setValue(pick.findAll('option').at(-1)!.attributes('value') ?? (pick.findAll('option').at(-1)!.element as HTMLOptionElement).value);
    await w.get('[data-test="card-camera-new"]').setValue('2026-11-03');
    await go();
    expect(w.get('[data-test="card-camera-error"]').text()).toContain('look like a date');
    expect(picks).toEqual([]);
    await w.get('[data-test="card-camera-new"]').setValue(' North  feeder ');
    await go();
    expect(picks).toEqual([{ camera: 'North feeder', remember: true }]);
    expect(w.find('[data-test="card-camera"]').exists()).toBe(false);
  });
  test('a card the server knows is copied without a question', async () => {
    server.active = imp({ state: 'detected' });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastStoragePage);
    expect(w.find('[data-test="card-camera"]').exists()).toBe(false);
    expect(w.get('[data-test="active"]').text()).toContain('Getting ready…');
  });

  test('live: the active copy updates from the stream, then finishes into the recent list', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastStoragePage);
    expect(w.find('[data-test="live"]').exists()).toBe(true);
    const box = () => w.find('[data-test="active"]');
    expect(box().text()).toContain('Copying photos from card CAM1…');
    expect(box().text()).toContain('Files: 120 of 300 · 6 already on the drive');
    expect(box().text()).toContain('25%');
    expect(w.find('[data-test="speed"]').text()).toBe('25.0 MB/s · about 2 min left');
    await send({ files_done: 200, bytes_done: 3_000_000_000 });
    expect(box().text()).toContain('75%');
    await send({ state: 'verifying' });
    expect(box().text()).toContain('Checking copies…');
    await send({ state: 'done', safe_to_remove: true, finished_at: '2026-11-20T10:30:00Z' });
    expect(box().exists()).toBe(false);
    expect(w.find('[data-test="idle"]').exists()).toBe(true);
    expect(w.text()).toContain('Done — safe to remove the card');
    expect(w.text()).toContain('120 of 300 files · 6 already on the drive');
    expect(w.text()).not.toContain('already on the drive files');
    await send({ id: 'imp-2', state: 'failed', error: 'The card could not be read' });
    expect(w.text()).toContain('Failed: The card could not be read');
  });

  test('Stop copying asks first, and only then tells the server', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastStoragePage);
    const stop = () => w.findAll('button').find((b) => b.text() === 'Stop copying')!;
    dialogs.answer = 'cancel';
    await stop().trigger('click');
    await flushPromises();
    expect(dialogs.headers).toContain('Stop copying?');
    expect(calls).not.toContain('POST /api/v1/admin/imports/imp-1/cancel');
    dialogs.answer = 'destructive';
    await stop().trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(calls).toContain('POST /api/v1/admin/imports/imp-1/cancel');
    expect(dialogs.toasts).toContain('Stopping…');
  });

  test('an older server (404): asks to update it, and nothing else shows', async () => {
    server.old = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastStoragePage);
    expect(w.find('[data-test="unsupported"]').text()).toBe("Your server doesn't support this yet — update it.");
    expect(w.text()).not.toContain('Copying now');
    expect(calls).not.toContain('GET /api/v1/admin/imports/events');
  });

  test("offline: Can't reach your server", async () => {
    await pair(manualPairing(URL_, 'test-token'));
    (globalThis as any).fetch = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    const w = await show(ForecastStoragePage);
    expect(w.find('[data-test="offline"]').text()).toMatch(/^Can't reach your server/);
    // a card copy may be running: never "Nothing copying right now" when the server can't be asked (A30)
    expect(w.find('[data-test="idle"]').exists()).toBe(false);
    expect(w.find('[data-test="idle-unknown"]').text()).toBe("Can't check copies until the server is back.");
  });

  test('leaving the screen or hiding the app closes the stream; coming back opens it again', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    await show(ForecastStoragePage);
    expect(streams.length).toBe(1);
    hooks.leave.forEach((f) => f());
    expect(streams[0].signal.aborted).toBe(true);
    hooks.enter.forEach((f) => f());
    for (let i = 0; i < 6; i++) await flushPromises();
    expect(streams.length).toBe(2);
    const vis = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(streams[1].signal.aborted).toBe(true);
    const n = calls.length;
    await new Promise((r) => setTimeout(r, 50));
    expect(calls.length).toBe(n);
    vis.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    for (let i = 0; i < 6; i++) await flushPromises();
    expect(streams.length).toBe(3);
    vis.mockRestore();
  });
});

describe('share keys never see or call any of it', () => {
  test('the screen itself says admin only and asks nothing', async () => {
    await pair(manualPairing(URL_, 'chs_share'));
    const w = await show(ForecastStoragePage);
    expect(w.text()).toContain("Only the server's admin access key can see its storage.");
    expect(admin()).toEqual([]);
  });

  test('no entry, no banner and no calls from the forecast and server screens', async () => {
    await pair(manualPairing(URL_, 'chs_share'));
    const a = await show(ForecastPage);
    const b = await show(ForecastPairPage);
    expect(a.text()).not.toContain('Photos & storage');
    expect(b.text()).not.toContain('Photos & storage');
    // nor the server's own Settings page, on either screen
    expect(a.find('[data-test="server-settings"]').exists()).toBe(false);
    expect(b.find('[data-test="server-settings"]').exists()).toBe(false);
    expect(a.text() + b.text()).not.toContain('Server settings');
    expect(a.find('[data-test="import-banner"]').exists()).toBe(false);
    expect(admin()).toEqual([]);
  });
});

describe('forecast screen (admin)', () => {
  test('a banner while a copy runs, tapping through to the screen; gone when it finishes', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastPage);
    const banner = () => w.find('[data-test="import-banner"]');
    expect(banner().text()).toBe('Importing photos: 25%');
    // the tools themselves are on the Server screen now (A12), not in the forecast's scroll
    expect(w.text()).not.toContain('Photos & storage');
    expect(w.find('[data-test="server-settings"]').exists()).toBe(false);
    expect(calls).not.toContain('GET /api/v1/admin/storage');
    await send({ bytes_done: 2_000_000_000 });
    expect(banner().text()).toBe('Importing photos: 50%');
    await banner().trigger('click');
    expect(nav.pushed).toContain('/forecast/storage');
    await send({ state: 'done', safe_to_remove: true });
    expect(banner().exists()).toBe(false);
    expect(w.text()).toContain("check your state's regulations");
  });

  test('no banner when nothing is copying', async () => {
    server.active = null;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastPage);
    expect(w.find('[data-test="import-banner"]').exists()).toBe(false);
  });
});
