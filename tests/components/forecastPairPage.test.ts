// The forecast pairing screen: first-run setup links (scanned, pasted, typed), a server whose setup isn't finished,
// and the wording when only the key changes. Ionic's dialogs are stubbed; the fake server and keys are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const alerts = vi.hoisted(() => [] as { header?: string; message?: string; buttons?: unknown[] }[]);
/** What the next confirm dialogs answer. */
const answer = vi.hoisted(() => ({ role: 'confirm' as string }));
const opened = vi.hoisted(() => [] as string[]);
const scanned = vi.hoisted(() => ({ text: null as string | null }));
/** The Android back handler the page registers (for "Other ways to connect"). */
const backHandlers = vi.hoisted(() => [] as ((next: () => void) => void)[]);
/** Where the page's router was sent. */
const went = vi.hoisted(() => [] as string[]);
/** The route's query (the Forecast tab's choices open this screen at their step). */
const query = vi.hoisted(() => ({ value: {} as Record<string, string> }));
vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: vi.fn(),
  useIonRouter: () => ({ push: vi.fn(), navigate: (...a: unknown[]) => went.push(a.join(' ')), back: () => went.push('back'), canGoBack: () => false }),
  alertController: {
    create: vi.fn(async (o: { header?: string; message?: string; buttons?: unknown[] }) => {
      alerts.push(o);
      const confirm = (o.buttons ?? []).length > 1;
      return { present: async () => {}, onDidDismiss: async () => ({ role: confirm ? answer.role : 'cancel' }) };
    }),
  },
  useBackButton: vi.fn((_p: number, f: (next: () => void) => void) => backHandlers.push(f)),
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/lib/platform/share', () => ({ openExternal: vi.fn(async (u: string) => opened.push(u)) }));
vi.mock('../../src/lib/qrDecode', () => ({ scanQrWithCamera: vi.fn(async () => scanned.text) }));
vi.mock('vue-router', async (orig) => {
  const { routeLocationKey } = await orig<typeof import('vue-router')>();
  return { routeLocationKey };
});

import { forecastServer, manualPairing, pair, SETUP_MESSAGE, SETUP_REQUIRED_MESSAGE } from '../../src/lib/forecastServer';
import { resetSharedPhotosForTests, sharedPhotos } from '../../src/lib/sharedPhotos';
import ForecastPairPage from '../../src/views/ForecastPairPage.vue';

const URL_ = 'https://forecast.example.com';
const LINK = `${URL_}/setup?code=ABC-DEF-GHJ`;
let unclaimed = false;

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = true;
  forecastServer.pairing = null;
  alerts.length = 0;
  opened.length = 0;
  went.length = 0;
  answer.role = 'confirm';
  scanned.text = null;
  backHandlers.length = 0;
  query.value = {};
  unclaimed = false;
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const path = new URL(url).pathname;
    const tok = (init.headers?.Authorization ?? '').replace('Bearer ', '');
    const res = (status: number, body: any) => ({ ok: status < 400, status, json: async () => body });
    if (path === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    if (unclaimed) return res(503, { detail: "This server isn't set up yet.", setup_required: true, setup_url: '/setup' });
    if (path === '/api/v1/whoami') return res(200, tok === 'test-token' ? { role: 'admin' } : { role: 'share', scopes: ['forecast'], cameras: null, ...who });
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));

/** What whoami says about a share key, on top of a plain one. */
let who: object = {};
afterEach(() => void (who = {}));
async function show() {
  const { routeLocationKey } = await import('vue-router');
  const w = mount(ForecastPairPage, { global: { provide: { [routeLocationKey as symbol]: { query: query.value } } } });
  mounted.push(w);
  await flushPromises();
  return w;
}
const button = (w: Awaited<ReturnType<typeof show>>, title: string, nth = 0) => w.findAll('button').filter((b) => b.text() === title)[nth];
const fetched = () => (globalThis.fetch as any).mock.calls.length;

/** Pick a way under "How do you want to connect?" (if the question is showing). */
async function choose(w: Awaited<ReturnType<typeof show>>, way: 'scan' | 'paste' | 'type') {
  const b = w.find(`[data-test="connect-${way}"]`);
  if (b.exists()) await b.trigger('click');
}

async function paste(w: Awaited<ReturnType<typeof show>>, text: string) {
  await choose(w, 'paste');
  await w.find('textarea').setValue(text);
  await button(w, 'Connect').trigger('click');
  await flushPromises();
}

async function typeIn(w: Awaited<ReturnType<typeof show>>, url: string, token: string) {
  await choose(w, 'type');
  const [u, t] = w.findAll('input');
  await u.setValue(url);
  await t.setValue(token);
  await button(w, 'Connect').trigger('click');
  await flushPromises();
}

test('a scanned setup link: explained, then opened in the browser; nothing is fetched', async () => {
  scanned.text = LINK;
  const w = await show();
  await choose(w, 'scan');
  await button(w, 'Scan with the camera').trigger('click');
  await flushPromises();
  expect(alerts[0].header).toBe("This server isn't set up yet");
  expect(alerts[0].message).toContain(SETUP_MESSAGE);
  expect(opened).toEqual([LINK]);
  expect(fetched()).toBe(0);
});

test('a pasted setup link without the dashes opens the canonical link; canceling opens nothing', async () => {
  const w = await show();
  await paste(w, `${URL_}/setup?code=abcdefghj`);
  expect(opened).toEqual([LINK]);
  answer.role = 'cancel';
  await paste(w, LINK);
  expect(opened).toEqual([LINK]);
  expect(fetched()).toBe(0);
});

test('an http setup link is refused, with the reason', async () => {
  const w = await show();
  await paste(w, 'http://192.168.50.20/setup?code=ABC-DEF-GHJ');
  expect(alerts.at(-1)?.header).toBe('Setup link not opened');
  expect(alerts.at(-1)?.message).toMatch(/plain http/);
  expect(opened).toEqual([]);
  expect(fetched()).toBe(0);
});

test('a malformed setup code says so', async () => {
  const w = await show();
  await paste(w, `${URL_}/setup?code=ABC-DEF`);
  expect(alerts.at(-1)?.header).toBe("Couldn't read that");
  expect(alerts.at(-1)?.message).toMatch(/setup code in that link doesn't look right/);
  expect(opened).toEqual([]);
});

test('a setup link typed in the address box opens without the key', async () => {
  const w = await show();
  await typeIn(w, LINK, 'test-token');
  expect(opened).toEqual([LINK]);
  expect(opened[0]).not.toContain('test-token');
  expect(fetched()).toBe(0);
});

test('"http//host" gives a format error, not "couldn\'t reach"', async () => {
  const w = await show();
  await typeIn(w, 'http//forecast.example.com', 'test-token');
  expect(alerts.at(-1)?.header).toBe("Couldn't read that");
  expect(alerts.at(-1)?.message).toMatch(/mistyped.*https:\/\//);
  expect(fetched()).toBe(0);
});

test('pairing with a server whose setup is not finished explains it', async () => {
  unclaimed = true;
  const w = await show();
  await typeIn(w, URL_, 'test-token');
  expect(alerts.at(-1)?.header).toBe("This server isn't set up yet");
  expect(alerts.at(-1)?.message).toBe(SETUP_REQUIRED_MESSAGE);
  expect(forecastServer.pairing).toBeNull();
});

test('a new key for the same server is asked as a new key, not a new server', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  answer.role = 'cancel';
  await typeIn(w, 'forecast.example.com', 'chs_new-share-token');
  expect(alerts.at(-1)?.header).toBe('Use the new key?');
  expect(alerts.at(-1)?.message).toBe(`Use this new key for ${URL_}? Cheap Hunter stops using the old one on this device.`);
  await typeIn(w, 'https://other.example.com', 'chs_new-share-token');
  expect(alerts.at(-1)?.header).toBe('Replace the paired server?');
});

test('links to the forecast server setup guide, opened in the system browser; nothing is fetched', async () => {
  const w = await show();
  expect(w.text()).toContain('To set up your own forecast server, see the CheapHunter Forecast setup guide on GitHub.');
  const before = fetched();
  await w.get('[data-test="forecast-setup-guide-link"]').trigger('click');
  await flushPromises();
  expect(opened).toEqual(['https://github.com/ilikehamradio/CheapHunterForecast/blob/master/docs/setup-guide.md']);
  expect(fetched()).toBe(before);
});

test('the setup guide link stays when already paired', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.find('[data-test="forecast-setup-guide-link"]').exists()).toBe(true);
});

test('a guest pastes the whole message from the Share sheet and pairs read-only', async () => {
  const { shareMessage } = await import('../../src/lib/forecastServer');
  const msg = shareMessage({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token: 'chs_made-up-guest-key', role: 'share' });
  const w = await show();
  expect(w.text()).toContain('Someone sent me a key');
  await paste(w, msg);
  expect(forecastServer.pairing).toMatchObject({ url: URL_, token: 'chs_made-up-guest-key', role: 'share' });
});

// The exact messages the forecast server now sends (webapp/app.js shareMessage and plain.js pairingText), made-up keys.
const SERVER_SHARE_MESSAGE =
  "Here's a read-only key for my CheapHunter Forecast server. In the CheapHunter app, tap Forecast (if it's connected to a server already, " +
  'tap Server at the top right or in the ☰ menu there), then Someone sent me a key, and paste this whole message. Or open https://forecast.example.com in a web ' +
  'browser and sign in with the key (the part starting with chs_). Keep it to yourself: anyone who has it can read what I shared.\n\n' +
  '{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","token":"chs_made-up-buddy-key","role":"share"}';
const SERVER_PAIRING_TEXT =
  "To connect my phone to my CheapHunter Forecast server: open CheapHunter, tap Forecast (if it's connected to a server already, tap " +
  'Server at the top right or in the ☰ menu there), then Someone sent me a key, and paste this whole message. It holds the admin access key: never send it to ' +
  'anyone else.\n\n{"v":1,"kind":"cheaphunter-forecast","url":"https://forecast.example.com","token":"test-token","role":"admin","fp":"made-up-fingerprint"}';

test("A10: the forecast server's buddy message, pasted whole, connects read-only", async () => {
  const w = await show();
  await paste(w, SERVER_SHARE_MESSAGE);
  expect(forecastServer.pairing).toMatchObject({ url: URL_, token: 'chs_made-up-buddy-key', role: 'share' });
});

test("A10: the forecast server's own \"message to send to your phone\", pasted whole, connects as admin", async () => {
  const w = await show();
  await paste(w, SERVER_PAIRING_TEXT);
  expect(forecastServer.pairing).toMatchObject({ url: URL_, token: 'test-token', role: 'admin' });
});

test('A10: the app\'s own Share message is word for word the server\'s', async () => {
  const { shareMessage } = await import('../../src/lib/forecastServer');
  expect(shareMessage({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token: 'chs_made-up-buddy-key', role: 'share' })).toBe(SERVER_SHARE_MESSAGE);
});

test('A10: not connected, one question and three big choices; each opens one short step with a way back', async () => {
  const w = await show();
  expect(w.text()).toContain('How do you want to connect?');
  const titles = w.findAll('[data-test="connect-choices"] .way .title').map((t) => t.text());
  expect(titles).toEqual(['Scan the code', 'Someone sent me a key', 'Type the address']);
  // nothing else to fill in until a way is picked
  expect(w.find('textarea').exists()).toBe(false);
  expect(w.find('input').exists()).toBe(false);
  for (const [way, step] of [['scan', 'step-scan'], ['paste', 'step-paste'], ['type', 'step-type']] as const) {
    await choose(w, way);
    expect(w.find(`[data-test="${step}"]`).exists()).toBe(true);
    expect(w.find('[data-test="connect-choices"]').exists()).toBe(false);
    await w.get('[data-test="other-ways"]').trigger('click');
    expect(w.find('[data-test="connect-choices"]').exists()).toBe(true);
  }
});

test('A10: Android back on a step returns to the question; on the question it leaves the screen', async () => {
  const w = await show();
  await choose(w, 'paste');
  const next = vi.fn();
  backHandlers.at(-1)!(next);
  await flushPromises();
  expect(w.find('[data-test="connect-choices"]').exists()).toBe(true);
  expect(next).not.toHaveBeenCalled();
  backHandlers.at(-1)!(next);
  expect(next).toHaveBeenCalled();
});

test("A10: opened from the Forecast tab's choice (?way=type), the screen starts at that step", async () => {
  query.value = { way: 'type' };
  const w = await show();
  expect(w.find('[data-test="step-type"]').exists()).toBe(true);
  query.value = { way: 'nonsense' };
  const w2 = await show();
  expect(w2.find('[data-test="connect-choices"]').exists()).toBe(true);
});

test('A10: connected already, the same three choices are under "Connect to another server"', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.text()).toContain('Connect to another server');
  expect(w.findAll('[data-test="connect-choices"] .way .title').map((t) => t.text())).toEqual(['Scan the code', 'Someone sent me a key', 'Type the address']);
});

test('"Share with someone" is offered only to the admin pairing', async () => {
  forecastServer.pairing = { url: URL_, token: 'test-token', role: 'admin', pairedAt: 1 };
  let w = await show();
  expect(w.findAll('button').some((b) => b.text().includes('Share with someone'))).toBe(true);
  forecastServer.pairing = { url: URL_, token: 'chs_x', role: 'share', pairedAt: 1 };
  w = await show();
  expect(w.findAll('button').some((b) => b.text().includes('Share with someone'))).toBe(false);
});

test('the manual key box says "Access key", like the forecast server (never "token")', async () => {
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const page = readFileSync(resolve(__dirname, '../../src/views/ForecastPairPage.vue'), 'utf8');
  expect(page).toContain('placeholder="Access key or pairing code" aria-label="Access key or pairing code"');
  expect(page).not.toMatch(/placeholder="[^"]*token/i);
  const { readManualInput } = await import('../../src/lib/forecastServer');
  expect(() => readManualInput('https://forecast.example.com', '')).toThrow('Enter the access key.');
});

test('the privacy note is three short lines, with the rest folded under "More about privacy"', async () => {
  const { readFileSync } = await import('node:fs');
  const page = readFileSync('src/views/ForecastPairPage.vue', 'utf8');
  const note = page.slice(page.indexOf('data-test="pair-privacy"'));
  expect((note.slice(0, note.indexOf('</ul>')).match(/<li>/g) ?? []).length).toBe(3);
  expect(note).toMatch(/<details>\s*<summary>More about privacy<\/summary>/);
  expect(note).toContain('always tries https:// first');
  // the feature is "I was at a camera" now, on every screen
  expect(note).toContain('(I was at a camera)');
  const { globSync } = await import('node:fs');
  for (const f of globSync('src/**/*.vue')) expect(readFileSync(f, 'utf8'), f).not.toMatch(/\blog(ged)? a visit\b/i);
});


test('a Privileged key: its kind and what it can look at; where the cameras are only when the owner gave that', async () => {
  who = { tier: 'privileged', label: 'Clear Creek key', scopes: ['forecast', 'gallery', 'places'], properties: [2] };
  forecastServer.pairing = { url: URL_, token: 'chs_x', role: 'share', pairedAt: 1 };
  let w = await show();
  expect(w.text()).toContain('Privileged, read-only');
  expect(w.text()).toContain('Clear Creek key · Forecast, Gallery, Camera places · limited to 1 property');
  expect(w.find('[data-test="camera-places"]').exists()).toBe(true);
  expect(w.find('[data-test="server-tools"]').exists()).toBe(false);
  who = { ...who, scopes: ['forecast', 'gallery'] };
  w = await show();
  expect(w.find('[data-test="camera-places"]').exists()).toBe(false);
});

test('connecting goes on to Upload photos only when shared photos wait there and the key can upload', async () => {
  const photo = { path: 'content://x/1', name: 'CAM_1.JPG', size: 10, mtime: 0 };
  const link = (token: string, role: string) => JSON.stringify({ v: 1, kind: 'cheaphunter-forecast', url: URL_, token, role });
  const connect = async (token: string, role: string, under: string | null) => {
    window.history.replaceState({ back: under }, '');
    went.length = 0;
    const w = await show();
    await paste(w, link(token, role));
    w.unmount();
    mounted.length = 0;
    return went;
  };
  try {
    expect(await connect('test-token', 'admin', '/forecast/upload')).toEqual(['/forecast back replace']); // nothing shared
    sharedPhotos.waiting.files = [photo];
    // the Upload screen is right under this one: back to it, not a second copy of it
    expect(await connect('test-token', 'admin', '/forecast/upload')).toEqual(['back']);
    expect(await connect('test-token', 'admin', '/forecast')).toEqual(['/forecast/upload back replace']);
    expect(await connect('chs_share-token', 'share', '/forecast/upload')).toEqual(['/forecast back replace']);
  } finally {
    resetSharedPhotosForTests();
    window.history.replaceState(null, '');
  }
});
