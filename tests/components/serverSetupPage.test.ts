// First-run setup in the server shell against a fake server: fetch is faked, the code, key and addresses are made up.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

const nav = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), query: {} as Record<string, unknown>, startHost: vi.fn(async () => ({ kind: 'ready' })) }));
vi.mock('@ionic/vue', () => ({
  IonPage: defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) }),
  IonContent: defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.()) }),
  useIonRouter: () => nav,
}));
vi.mock('vue-router', () => ({ useRoute: () => ({ query: nav.query }) }));
vi.mock('../../src/server/host', () => ({ origin: () => 'http://shell.test', startHost: nav.startHost }));
vi.mock('../../src/server/router', () => ({ setupGate: { needed: true } }));
vi.mock('../../src/lib/platform/share', () => ({ copyText: vi.fn(async () => {}) }));

import { addressWords } from '../../src/server/access';
import { setupGate } from '../../src/server/router';
import { afterSetup, cleanCode, firstZone, isAwayHost, isHomeHost, keyFileText, normalizeFound, normalizeSetupInfo, normalizeSetupStatus, phoneAddresses, rutWords, SETUP_ROUTES, WAYS } from '../../src/server/setup';
import SetupPage from '../../src/server/views/SetupPage.vue';

const KEY = 'made-up-admin-key-0123456789';
type Call = { method: string; path: string; query: string; body: any };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | undefined;
let status: Record<string, unknown>;
const INFO = { tz: 'UTC', tz_env: null, tz_saved: false, zones: ['America/Chicago', 'America/Denver', 'UTC'], lat: null, lon: null, public_url: '', home_addresses: [], source: 'local:/photos', finished: false };

beforeEach(() => {
  calls = [];
  answer = () => undefined;
  status = { claimed: false, home_network: false, why: 'This browser isn’t on the home network.', locked_seconds: 0 };
  nav.query = {};
  setupGate.needed = true;
  for (const f of [nav.push, nav.navigate, nav.startHost]) f.mockClear();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url, 'http://shell.test');
      let body: any = init.body;
      if (typeof body === 'string') body = JSON.parse(body);
      const c = { method: init.method ?? 'GET', path: u.pathname, query: u.search, body };
      calls.push(c);
      const a = answer(c);
      let out: unknown = a?.body;
      if (!a) {
        if (c.path.endsWith('/setup/status')) out = status;
        else if (c.path.endsWith('/setup/info')) out = INFO;
        else if (c.path.endsWith('/properties/1')) out = { rut: { label: 'typical for your area, an estimate', peak: '11-15', peak_text: 'Nov 15' } };
        else if (c.path.endsWith('/sources/test')) out = { ok: true, photos: 0, cameras: {} };
        else if (c.path.endsWith('/admin/species')) out = { species: [{ key: 'bear', name: 'Black bear', on: true }, { key: 'elk', name: 'Elk', on: true }] };
        else if (c.path.endsWith('/admin/models')) out = { files: [{ name: 'detector.onnx', what: 'Finds animals', size: 390e6, state: 'missing' }], job: { state: 'idle' } };
        else if (c.path.endsWith('/web/api/pairing')) out = { token: KEY };
        else out = { ok: true };
      }
      return new Response(JSON.stringify(out ?? {}), { status: a?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());
const of = (method: string, tail: string) => calls.filter((c) => c.method === method && c.path.endsWith(tail));
const JUNK = [undefined, null, 'x', 4, [], {}, { zones: 'no', lat: 'x', lon: [], home_addresses: [7, '<b>'], cameras: [1], rut: 3 }];
const page = async () => {
  const w = mount(SetupPage);
  await flushPromises();
  return w;
};
const t = (w: Awaited<ReturnType<typeof page>>, name: string) => w.get(`[data-test="${name}"]`);
const press = async (w: Awaited<ReturnType<typeof page>>, name: string) => {
  const el = t(w, name);
  await (el.element.closest('form') && (el.element as HTMLButtonElement).type !== 'button' ? w.get('form').trigger('submit') : el.trigger('click'));
  await flushPromises();
};

describe('the pure parts', () => {
  test.each(JUNK)('junk answers %j: safe defaults, no crash', (raw) => {
    expect(normalizeSetupStatus(raw)).toMatchObject({ claimed: true, signedIn: false, finished: false, home: false, lockedMinutes: 0 });
    const i = normalizeSetupInfo(raw);
    expect([i.spot, i.tz, i.zones, i.address, i.homeAddresses, i.local, i.finished]).toEqual([null, '', [], '', [], false, false]);
    expect(normalizeFound(raw)).toMatchObject({ ok: false, photos: 0 });
    expect(rutWords(raw)).toBeNull();
  });
  test('a setup code: typed, pasted with a whole link, or junk', () => {
    expect([cleanCode(' abc def-ghj '), cleanCode('https://x.example/setup?code=abc-def-ghj'), cleanCode('ab'), cleanCode(7), cleanCode('<script>'), cleanCode('a'.repeat(40))]).toEqual(['ABC-DEF-GHJ', 'ABC-DEF-GHJ', '', '', 'SCR-IPT', '']);
  });
  test('status: locked minutes are rounded up and capped; info: 0,0 and out-of-range spots are no spot', () => {
    expect(normalizeSetupStatus({ claimed: false, home_network: true, locked_seconds: 61 })).toMatchObject({ claimed: false, home: true, lockedMinutes: 2 });
    expect(normalizeSetupStatus({ claimed: false, locked_seconds: 1e9 }).lockedMinutes).toBe(1440);
    expect([normalizeSetupInfo({ lat: 0, lon: 0 }).spot, normalizeSetupInfo({ lat: 95, lon: 3 }).spot, normalizeSetupInfo({ lat: 33.3, lon: -108.45 }).spot]).toEqual([null, null, { lat: 33.3, lon: -108.45 }]);
    expect(normalizeSetupInfo({ public_url: 'javascript:alert(1)' }).address).toBe('');
  });
  test('the first zone: the saved or fixed one wins, then this device’s when the server knows it', () => {
    const i = normalizeSetupInfo(INFO);
    expect(firstZone(i, 'America/Denver')).toEqual({ zone: 'America/Denver', guessed: true });
    expect(firstZone(i, 'Mars/Olympus')).toEqual({ zone: 'UTC', guessed: false });
    expect(firstZone({ ...i, tzSaved: true }, 'America/Denver').zone).toBe('UTC');
    expect(normalizeSetupInfo({ ...INFO, tz_env: 'America/Chicago' })).toMatchObject({ tz: 'America/Chicago', tzFixed: true });
  });
  test('home and away addresses', () => {
    expect([isHomeHost('192.168.0.5'), isHomeHost('cabin.local'), isHomeHost('localhost'), isAwayHost('forecast.example.com'), isAwayHost('127.0.0.1'), isAwayHost('')]).toEqual([true, true, false, true, false, false]);
    const i = normalizeSetupInfo({ ...INFO, home_addresses: ['192.168.0.50'] });
    expect(phoneAddresses(i, { origin: 'http://localhost:8911', protocol: 'http:', hostname: 'localhost', port: '8911' })).toEqual({ home: 'http://192.168.0.50:8911', away: '', first: 'home' });
    expect(phoneAddresses(i, { origin: 'https://forecast.example.com', protocol: 'https:', hostname: 'forecast.example.com', port: '' })).toMatchObject({ away: 'https://forecast.example.com', first: 'away' });
    expect(phoneAddresses({ address: 'https://f.example.com', homeAddresses: [] }, { origin: 'http://192.168.0.9', protocol: 'http:', hostname: '192.168.0.9', port: '' })).toEqual({ home: 'http://192.168.0.9', away: 'https://f.example.com', first: 'away' });
  });
  test('the server’s address notes are said in plain words, never with its setting’s name', () => {
    for (const s of ["PUBLIC_URL is this server's own name (localhost): it only works on the computer running the server, so CheapHunter on your phone can't reach it. Use the address other devices on your network reach it on, like http://192.168.0.50:8911.", 'PUBLIC_URL is plain http:// on your home network: the token travels unencrypted', "PUBLIC_URL is plain http:// to an address that isn't a private or local IP: across the internet", 'PUBLIC_URL is not set: x', 'PUBLIC_URL must be a web address', 'PUBLIC_URL is odd; see docs/reverse-proxy.md'])
      expect(addressWords(s).text).not.toMatch(/PUBLIC_URL|docs\//);
    expect(addressWords("PUBLIC_URL is this server's own name (localhost): x reach it on, like http://192.168.0.50:8911.")).toMatchObject({ bad: true, text: expect.stringContaining('Try http://192.168.0.50:8911.') });
    expect([addressWords(null), addressWords(7), addressWords('')].map((a) => a.text)).toEqual(['', '', '']);
  });
  test('where setup ends, the key file and the routes', () => {
    expect([afterSetup('upload'), afterSetup('source'), afterSetup(''), afterSetup('<x>')]).toEqual(['/forecast/upload', '/settings/photos/add', '/forecast', '/forecast']);
    expect(WAYS.map((w) => w.key)).toEqual(['upload', 'sd', 'sftp', 'source']);
    expect(keyFileText(KEY, 'https://f.example.com')).toContain(`Admin access key: ${KEY}\nServer: https://f.example.com`);
    expect(new Set(SETUP_ROUTES).size).toBe(SETUP_ROUTES.length);
  });
});

describe('first-run setup', () => {
  test('no owner yet: asks only for the code; a wrong one is refused in the server’s words; the link’s code is filled in', async () => {
    nav.query = { code: 'abc-def-ghj' };
    answer = (c) => (c.path.endsWith('/claim') ? { status: 403, body: { detail: "That code isn't right." } } : undefined);
    const w = await page();
    expect((t(w, 'setup-code').element as HTMLInputElement).value).toBe('ABC-DEF-GHJ');
    expect(w.find('[data-test="setup-count"]').exists()).toBe(false);
    await press(w, 'setup-claim');
    expect(of('POST', '/claim')[0].body).toEqual({ code: 'ABC-DEF-GHJ' });
    expect(t(w, 'setup-problem').text()).toBe("That code isn't right.");
    expect(nav.startHost).not.toHaveBeenCalled();
    await t(w, 'setup-code').setValue('');
    await press(w, 'setup-claim');
    expect(of('POST', '/claim')).toHaveLength(1);
  });
  test('locked out: says for how long and the button is off', async () => {
    status.locked_seconds = 130;
    const w = await page();
    expect(t(w, 'setup-problem').text()).toBe('Too many wrong codes. Try again in 3 minutes.');
    expect(t(w, 'setup-claim').attributes('disabled')).toBeDefined();
  });
  test('on the home network: no code is asked', async () => {
    status.home_network = true;
    const w = await page();
    expect(w.find('[data-test="setup-code"]').exists()).toBe(false);
    await press(w, 'setup-claim-home');
    expect(of('POST', '/claim')[0].body).toEqual({});
    expect(nav.startHost).toHaveBeenCalled();
    expect(setupGate.needed).toBe(false);
    expect(t(w, 'setup-count').text()).toBe('Step 1 of 7');
  });
  test('already set up and not signed in: only a way to sign in; nothing owner-only is asked', async () => {
    status = { claimed: true, signed_in: false };
    const w = await page();
    await press(w, 'setup-signin');
    expect(nav.navigate).toHaveBeenCalledWith('/signin', 'root', 'replace');
    expect(of('GET', '/setup/info')).toHaveLength(0);
  });
  test('the whole way: location is required, every later screen has Back, the key is hidden until asked and never stored', async () => {
    status.home_network = true;
    const w = await page();
    await press(w, 'setup-claim-home');
    // 1: no location, no going on
    await press(w, 'setup-next');
    expect(t(w, 'setup-problem').text()).toContain('Add your location to go on');
    await t(w, 'setup-spot').setValue('95, 200');
    await press(w, 'setup-next');
    expect(of('PUT', '/admin/settings')).toHaveLength(0);
    await t(w, 'setup-spot').setValue('33.3049, -108.4512');
    await press(w, 'setup-next');
    expect(of('PUT', '/admin/settings')[0].body).toEqual({ lat: 33.3, lon: -108.45 });
    expect(of('PATCH', '/properties/1')[0].body).toEqual({ lat: 33.3, lon: -108.45 });
    // 2: the zone comes from a list
    expect(t(w, 'setup-zone').element.tagName).toBe('SELECT');
    await press(w, 'setup-back');
    expect((t(w, 'setup-spot').element as HTMLInputElement).value).toBe('33.3049, -108.4512');
    await press(w, 'setup-next');
    await t(w, 'setup-zone').setValue('America/Chicago');
    await press(w, 'setup-next');
    expect(of('PUT', '/admin/settings').at(-1)!.body).toEqual({ tz: 'America/Chicago' });
    // 3: an address that isn't one is not sent; later is allowed
    await t(w, 'setup-phone-away').trigger('click');
    await t(w, 'setup-phone-address').setValue('not an address');
    await press(w, 'setup-next');
    expect(t(w, 'setup-problem').text()).toContain('no spaces');
    await t(w, 'setup-phone-address').setValue('forecast.example.com');
    await press(w, 'setup-next');
    expect(of('PUT', '/admin/settings').at(-1)!.body).toEqual({ public_url: 'https://forecast.example.com' });
    // 4: no photos yet: the ways in
    expect(t(w, 'setup-count').text()).toBe('Step 4 of 7');
    expect(w.find('[data-test="setup-back"]').exists()).toBe(true);
    await press(w, 'setup-way-source');
    // 5
    await t(w, 'setup-animal-bear').setValue(false);
    expect(w.find('[data-test="setup-back"]').exists()).toBe(true);
    await press(w, 'setup-next');
    expect(of('PUT', '/admin/settings').at(-1)!.body).toEqual({ species_off: ['bear'] });
    // 6
    expect(t(w, 'setup-models').text()).toContain('390 MB');
    expect(w.find('[data-test="setup-back"]').exists()).toBe(true);
    await press(w, 'setup-next');
    expect(of('POST', '/models/download')).toHaveLength(0);
    // 7
    expect(t(w, 'setup-key').text()).not.toContain(KEY);
    expect(w.html()).not.toContain(KEY);
    expect(t(w, 'setup-rut').text()).toContain('Nov 15');
    expect(w.text()).toContain('check your state’s regulations');
    expect(t(w, 'setup-finish').attributes('disabled')).toBeDefined();
    await t(w, 'setup-key-show').trigger('click');
    expect(t(w, 'setup-key').text()).toBe(KEY);
    await t(w, 'setup-key-saved').setValue(true);
    await press(w, 'setup-finish');
    expect(of('POST', '/setup/finish')).toHaveLength(1);
    expect(nav.navigate).toHaveBeenCalledWith('/settings/photos/add', 'root', 'replace');
    expect(JSON.stringify([localStorage, sessionStorage])).not.toContain(KEY);
  });
  test('photos already there: the cameras and counts are shown; a zone fixed on the server is not asked', async () => {
    status = { claimed: true, signed_in: true, finished: false };
    answer = (c) => (c.path.endsWith('/setup/info') ? { body: { ...INFO, lat: 33.3, lon: -108.45, tz_env: 'America/Denver' } } : c.path.endsWith('/sources/test') ? { body: { ok: true, photos: 1203, cameras: { creek: 1200, ridge: 3 } } } : undefined);
    const w = await page();
    expect((t(w, 'setup-spot').element as HTMLInputElement).value).toBe('33.3, -108.45');
    await press(w, 'setup-next');
    expect(t(w, 'setup-zone-fixed').text()).toContain('America/Denver');
    await press(w, 'setup-next');
    expect(of('PUT', '/admin/settings').every((c) => !('tz' in c.body))).toBe(true);
    await t(w, 'setup-phone-later').trigger('click');
    await flushPromises();
    expect(t(w, 'setup-found').text()).toContain('1,203 photos');
    expect(w.text()).toContain('creek');
  });
  test('a server that refuses a save keeps the screen and says why; the key a device can’t see doesn’t block the end', async () => {
    status = { claimed: true, signed_in: true, finished: true };
    answer = (c) => (c.path.endsWith('/setup/info') ? { body: { ...INFO, finished: true } } : c.path.endsWith('/web/api/pairing') ? { body: { device: true } } : c.path.endsWith('/setup/finish') ? { status: 500, body: {} } : undefined);
    const w = await page();
    expect(t(w, 'setup-count').text()).toBe('Step 7 of 7');
    expect(t(w, 'setup-key-note').text()).toContain('isn’t shown here');
    expect(t(w, 'setup-finish').attributes('disabled')).toBeUndefined();
    await press(w, 'setup-finish');
    expect(nav.navigate).toHaveBeenCalledWith('/forecast', 'root', 'replace');
  });
  test.each(JUNK)('junk from every route (%j): setup still opens and never crashes', async (raw) => {
    answer = () => ({ body: raw });
    const w = await page();
    expect(w.find('[data-test="setup"]').exists()).toBe(true);
  });
});
