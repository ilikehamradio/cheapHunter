// The trail-cam forecast screen: admins get server tools, share keys get the forecast only.
// Ionic's page plumbing is stubbed; the fake server and keys are made up.
import { Preferences } from '@capacitor/preferences';
import { openExternal } from '../../src/lib/platform/share';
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
const pushed = vi.hoisted(() => [] as string[]);
/** Android Back handlers the screen registered, still registered (the last one runs first). */
const backs = vi.hoisted(() => [] as { p: number; f: () => void }[]);
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', { class: name }, slots.default?.()) });
  return {
    onIonViewWillEnter: (f: () => void) => {
      enterHooks.push(f);
      onMounted(f);
    },
    useIonRouter: () => ({ push: vi.fn((p: string) => pushed.push(p)), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
    IonRefresher: pass('ion-refresher'),
    IonRefresherContent: pass('ion-refresher-content'),
    onIonViewDidLeave: (f: () => void) => leaveHooks.push(f),
    useBackButton: (p: number, f: () => void) => {
      const b = { p, f };
      backs.push(b);
      return { unregister: () => backs.splice(backs.indexOf(b), 1) };
    },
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
/** Server settings: how the page was opened (true: the in-app screen, closed again; false: a new tab), or the error it throws. */
const serverPage = vi.hoisted(() => ({ closed: true as boolean, fails: null as Error | null, opened: [] as { url: string; section: string }[] }));
vi.mock('../../src/lib/platform/serverPage', () => ({
  openServerPage: vi.fn(async (url: string, _code: string, _title: string, section = '') => {
    if (serverPage.fails) throw serverPage.fails;
    serverPage.opened.push({ url, section });
    return serverPage.closed;
  }),
  clearServerPage: vi.fn(async () => {}),
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.overlay?.(), slots.default?.()]) }),
}));

import { getDb } from '../../src/lib/db';
import { cachedForecast, DOWNGRADE_MESSAGE, FORECAST_SETUP_GUIDE_URL, forecastPick, forecastServer, localIso, manualPairing, pair, resetLaunchStateForTests, SETUP_REQUIRED_MESSAGE } from '../../src/lib/forecastServer';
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
/** What POST /refills got ("I was at a camera"). */
let posts: any[] = [];
/** How many times the forecast was asked for, and what POST /admin/web-signin answers. */
/** POST /refills is turned down with this (an older server, a date in the future). */
let refillRefuses: { status: number; detail: unknown } | null = null;
let forecastAsked = 0;
let signinStatus = 200;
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
  posts = [];
  forecastAsked = 0;
  refillRefuses = null;
  signinStatus = 200;
  Object.assign(serverPage, { closed: true, fails: null, opened: [] });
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
    if (path === '/api/v1/whoami') return res(200, tok === 'test-token' ? { role: 'admin' } : { role: 'share', scopes: shareScopes, cameras: null });
    if (path === '/api/v1/forecast') {
      forecastAsked++;
      return new URL(url).host === 'down.example.com' ? res(502, {}) : res(200, forecast);
    }
    if (path === '/api/v1/admin/web-signin') return init.method === 'DELETE' ? res(200, {}) : res(tok === 'test-token' ? signinStatus : 403, { code: 'abc123', expires_in: 60 });
    if (path === '/api/v1/properties') return res(properties.status, properties.body);
    if (path === '/api/v1/status') return tok === 'test-token' ? res(200, { data_as_of: recentTs, forecast_built_at: recentTs, queue: { pending: 2 }, cameras: statusCameras ?? [{ camera: 'cam-a', name: 'Feeder', photos: 3, last_photo: recentTs }], ...statusExtra }) : res(403, {});
    if (path === '/api/v1/refills' && init.method === 'POST') {
      posts.push(JSON.parse(init.body));
      if (refillRefuses) return res(refillRefuses.status, { detail: refillRefuses.detail });
      return tok === 'test-token' ? res(201, { refill_id: posts.length, ...JSON.parse(init.body) }) : res(403, {});
    }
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

let shareScopes = ['forecast'];
afterEach(() => void (shareScopes = ['forecast']));
async function show() {
  const w = mount(ForecastPage);
  mounted.push(w);
  await flushPromises();
  await flushPromises();
  return w;
}

/** Open the menu (☰) at the top right. */
const openMenu = (w: any) => w.get('[data-test="menu-button"]').trigger('click');
/** Open the menu and choose this row. */
const choose = async (w: any, row: string) => {
  await openMenu(w);
  await w.get(`[data-test="${row}"]`).trigger('click');
};

test('not paired (A10): one question, three big choices in the server\'s own words; each opens its step', async () => {
  pushed.length = 0;
  const w = await show();
  const c = w.get('[data-test="connect-choices"]');
  expect(c.text()).toContain('How do you want to connect?');
  const titles = c.findAll('button').map((b) => b.find('.title').text());
  // the forecast server tells people: "tap Forecast, then Scan the code / Someone sent me a key / Type the address"
  expect(titles).toEqual(['Scan the code', 'Someone sent me a key', 'Type the address']);
  for (const way of ['scan', 'paste', 'type']) await w.get(`[data-test="connect-${way}"]`).trigger('click');
  expect(pushed).toEqual(['/forecast/pair?way=scan', '/forecast/pair?way=paste', '/forecast/pair?way=type']);
  expect(w.text()).not.toMatch(/\bpair(ed|ing)?\b/i); // no jargon before the first button
  expect(w.find('[data-test="filters"]').exists()).toBe(false);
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

test('admin (A12): best sits; everything else is in the menu at the top right', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.text()).toContain('Best sits');
  expect(w.text()).toContain('4 times better than usual');
  expect(w.find('[data-test="activity-section"]').exists()).toBe(false);
  expect(w.text()).not.toContain('Log a visit');
  // the server's raw average, rounded for people
  expect(w.text()).not.toContain('1.884');
  expect(w.text()).toMatch(/check your state's regulations/);
  // the admin rows live on the Server screen now, not in the forecast's scroll
  for (const gone of ['Server settings in a browser', 'Server settings', 'Upload photos', 'Photos & storage', 'Check for new versions', 'Share with someone', '2 waiting', 'Photos up to'])
    expect(w.text()).not.toContain(gone);
  expect(w.find('[data-test="update-check-row"]').exists()).toBe(false);
  // the title bar holds one button: the menu, closed
  const btn = w.get('[data-test="menu-button"]');
  expect(btn.element.parentElement!.querySelectorAll('button')).toHaveLength(1);
  expect(btn.attributes('aria-label')).toBe('Menu');
  expect(btn.attributes('aria-expanded')).toBe('false');
  for (const row of ['season-row', 'gallery', 'log-visit', 'upload-shortcut', 'server-button']) expect(w.find(`[data-test="${row}"]`).exists()).toBe(false);
  expect(w.find('[data-test="server-dot"]').exists()).toBe(false);
});

test('best sits in plain words (F4): "N times better than usual" and the hour’s weather, never "×" or air pressure', async () => {
  const original = forecast.hours;
  forecast.hours = [{ ts: `${TOMORROW}T16:00:00`, temp_f: 27.4, cloud_pct: 10, precip_in: 0, wind_mph: 6, pressure_inhg: 29.8, shooting_light: true }] as any;
  try {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    // 42% in 2 hours against a usual 5% hour (9.75% in 2 hours): 4.3 times as likely
    expect(w.get('[data-test="win-odds"]').text()).toBe('4 times better than usual');
    expect(w.get('[data-test="win-wx"]').text()).toBe('27°F · clear · light wind');
    expect(w.text()).not.toMatch(/×|inHg|29\.8|pressure/);
  } finally {
    forecast.hours = original;
  }
});

test('best sits: the chance as the headline number, how it compares with usual right under it', async () => {
  const original = forecast.animals.deer_all;
  forecast.animals.deer_all = { ...original, windows: [
    { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: 0.997 },
    { start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.42 },
  ] } as any;
  try {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const cards = w.findAll('button[data-test="win"]');
    expect(cards).toHaveLength(2);
    // an older server without pct: worked out from p, and a near-certain sit still reads as a rough guess (never 100%)
    expect(cards.map((c) => c.get('[data-test="win-p"]').text())).toEqual(['99%', '42%']);
    // the % is its own column on the card's right (the card's last part, outside the text column); screen readers hear
    // "42% chance of a visit"; the words that compare it with usual are in the text column
    const block = cards[1].get('[data-test="win-chance"]');
    expect(block.element.children[0].textContent).toBe('42%');
    expect(block.get('.sr-only').text()).toBe('chance of a visit');
    // B: a › at the far right after the %; "See … ›" is for screen readers only
    expect(cards[1].element.lastElementChild!.className).toBe('win-go');
    expect(cards[1].element.lastElementChild!.previousElementSibling).toBe(block.element);
    expect(block.find('[data-test="win-odds"]').exists()).toBe(false);
    expect(cards[1].get('.win-body [data-test="win-odds"]').text()).toBe('4 times better than usual');
    // the day and its two hours on one line, short ("Sat, Dec 26 · 4–6 PM")
    expect(cards[1].get('.win-when').text()).toMatch(/^\w{3}, \w{3} \d{1,2} · 4–6\s?PM$/);
    for (const c of cards) expect(c.text().match(/\d+%/g)).toHaveLength(1);
    // the day and time first, then the words, the weather and the See button; the % last (the right column)
    const html = cards[1].html();
    expect(html.indexOf('win-day')).toBeLessThan(html.indexOf('win-odds'));
    expect(html.indexOf('win-odds')).toBeLessThan(html.indexOf('win-see'));
    expect(html.indexOf('win-see')).toBeLessThan(html.indexOf('win-chance'));
    // the note says what the % is and what "usual" is, with a usual 2 hours' own chance (5% an hour: 10% in 2)
    // one "usual" number only (the accuracy note's): none in this sentence
    expect(w.text()).toContain('The % is the chance of at least one visit in the 2 hours: a rough guide, not a promise.');
    expect(w.text()).not.toMatch(/shooting light \(\d+%\)/);
    // an older server without the usual hour: "chance of a visit" under the %
    forecast.animals.deer_all = { ...forecast.animals.deer_all, usual: undefined } as any;
    w.unmount();
    const w2 = await show();
    expect(w2.findAll('[data-test="win-p"]').map((x) => x.text())).toEqual(['99%', '42%']);
    expect(w2.findAll('[data-test="win-odds"]').map((x) => x.text())).toEqual(['chance of a visit', 'chance of a visit']);
    w2.unmount();
  } finally {
    forecast.animals.deer_all = original;
  }
});

test("best sits follow the server's headline: the past record big with what it counts, each record in full in the note", async () => {
  const original = forecast.animals.deer_all;
  forecast.animals.deer_all = { ...original, show_pct: false, pct_reason: 'not_reliable', windows: [
    { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: null, pct: null, ratio: 1.9, headline: 'record', record_hits: 4, record_sits: 12,
      pct_low: 20, pct_high: 55, record_basis: 'Seen on 4 of the 12 past days your cameras ran 6–8 AM this season' },
    { start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: null, pct: null, ratio: 1.5, headline: 'reason', record_hits: null, record_sits: null,
      record_reason: 'Only 2 past days with your cameras running 4–6 PM this season: a record takes 3.' },
  ] } as any;
  try {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const cards = w.findAll('button[data-test="win"]');
    expect(cards[0].get('[data-test="win-record"]').text()).toBe('4 of 12');
    // F2: a supplied record is shown, never "Not reliable yet" (the animal's pct_reason says not_reliable)
    expect(cards[0].text()).not.toContain('Not reliable yet');
    expect(cards[0].get('[data-test="win-caption"]').text()).toMatch(/^days (deer|an animal|an? \w[\w ]*) came$/);
    expect(cards[0].get('[data-test="win-range"]').text()).toBe('about 20–55%');
    expect(cards[1].get('[data-test="win-nodata"]').text()).toBe('Not reliable yet');
    const notes = w.get('[data-test="record-notes"]').findAll('.rec-note').map((x) => x.text());
    expect(notes).toEqual(['1. Seen on 4 of the 12 past days your cameras ran 6–8 AM this season',
      '2. Only 2 past days with your cameras running 4–6 PM this season: a record takes 3.']);
  } finally {
    forecast.animals.deer_all = original;
  }
});

test("best sits use the server's own window numbers and its 'how often it was right' note", async () => {
  const original = forecast.animals.deer_all;
  const note = 'Checked against your last 9 weeks of photos: the sits it rated best had a deer visit 35% of the time, against 21% for a usual sit.';
  forecast.animals.deer_all = { ...original, usual_sit: 0.2, show_pct: true, accuracy_note: note, recent_per_day: 6, windows: [
    { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: 0.41, pct: 41, ratio: 1.9 },
  ] } as any;
  try {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    // the window's own pct and ratio (1.9: "2 times better"), not worked out again here from p and the usual hour
    expect(w.get('[data-test="win-p"]').text()).toBe('41%');
    expect(w.get('[data-test="win-odds"]').text()).toBe('2 times better than usual');
    expect(w.text()).not.toContain('(20%)');   // the server's usual_sit isn't a second "usual" number beside the note's 21%
    expect(w.get('[data-test="accuracy-note"]').text()).toBe(note);
    expect(w.text()).toContain(`not a promise. ${note}`);
    expect(w.text()).not.toMatch(/\.Checked/);                  // a space before it, whatever comes before
    w.unmount();
    // not enough checked data: no note
    forecast.animals.deer_all = { ...forecast.animals.deer_all, show_pct: false, accuracy_note: null,
      pct_note: 'Checking the forecast against your photos… (about 1 min).', windows: [
        { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: null, pct: null, ratio: 1.9 }] } as any;
    const w2 = await show();
    expect(w2.find('[data-test="accuracy-note"]').exists()).toBe(false);
    expect(w2.get('[data-test="pct-note"]').text()).toBe('Checking the forecast against your photos… (about 1 min).');
    expect(w2.get('[data-test="win-odds"]').text()).toBe('2 times better than usual');   // the sit still shows
    // the server's first check still running ("Checking…" note): "Checking…" where the % goes, never a number, and
    // the note doesn't explain a %
    expect(w2.get('[data-test="win-nodata"]').text()).toBe('Checking…');
    expect(w2.find('[data-test="win-p"]').exists()).toBe(false);
    expect(w2.get('button[data-test="win"]').text()).not.toMatch(/\d%/);
    expect(w2.find('[data-test="sits-explained"]').exists()).toBe(false);
    expect(w2.text()).not.toContain('The % is');
    w2.unmount();
    // a stale % sent while the server says it isn't reliable (show_pct false) still never shows
    forecast.animals.deer_all = { ...forecast.animals.deer_all, windows: [
      { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: 0.41, pct: 41, ratio: 1.9 }] } as any;
    const w3 = await show();
    expect(w3.find('[data-test="win-p"]').exists()).toBe(false);
    expect(w3.get('[data-test="win-nodata"]').text()).toBe('Checking…');
    w3.unmount();
    // checked, and too little data for a %: "Needs more weeks of photos"
    forecast.animals.deer_all = { ...forecast.animals.deer_all, pct_note: 'Not enough data yet for a percentage: the forecast shows one once it has been checked against a few weeks of your own photos.', windows: [
      { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: null, pct: null, ratio: 1.9 }] } as any;
    const w4 = await show();
    expect(w4.get('[data-test="win-nodata"]').text()).toBe('More weeks needed');
    w4.unmount();
    // checked and found off (pct_reason): says so, never "not enough data"
    forecast.animals.deer_all = { ...forecast.animals.deer_all, pct_reason: 'not_reliable', pct_note: 'Not reliable enough yet on your photos: when the forecast was checked against them, its percentages for this animal were further off than it allows.' } as any;
    const w4b = await show();
    expect(w4b.get('[data-test="win-nodata"]').text()).toBe('Not reliable yet');
    expect(w4b.text()).not.toContain('Not enough data');
    w4b.unmount();
    // activity swings: the server's range sits small under the past record (hybrid card), never "Not reliable yet" with it
    forecast.animals.deer_all = { ...forecast.animals.deer_all, show_range: true, windows: [
      { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: null, pct: null, pct_low: 15, pct_high: 43, ratio: 1.9, headline: 'record', record_hits: 4, record_sits: 12 }] } as any;
    const w4c = await show();
    expect(w4c.get('[data-test="win-range"]').text()).toBe('about 15–43%');
    expect(w4c.get('[data-test="win-record"]').text()).toBe('4 of 12');
    expect(w4c.text()).not.toContain('Not reliable yet');
    expect(w4c.find('[data-test="win-nodata"]').exists()).toBe(false);
    w4c.unmount();
    forecast.animals.deer_all = { ...forecast.animals.deer_all, show_range: false, windows: [
      { start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: null, pct: null, ratio: 1.9 }] } as any;
    // ... unless the server says its first check is still running (self_check.pending)
    (forecast as any).self_check = { pending: true, checked_at: null, eta_minutes: 1 };
    const w5 = await show();
    expect(w5.get('[data-test="win-nodata"]').text()).toBe('Checking…');
    w5.unmount();
  } finally {
    delete (forecast as any).self_check;
    forecast.animals.deer_all = original;
  }
});

test('best sits: the % is big in its own right column, vertically centered; no-% reasons small; long names wrap', () => {
  const css = readFileSync('src/components/BestSitCard.vue', 'utf8');
  expect(css).toMatch(/\.win-body \{\s*flex: 1;\s*min-width: 0;\s*overflow-wrap: anywhere;/);
  expect(css).toMatch(/\.win-pct \{\s*font-size: 30px;\s*font-weight: 800;/);
  expect(css).toMatch(/@media \(max-width: 360px\) \{[^}]*\}\s*\.win-pct \{\s*font-size: 28px;/);
  expect(css).toMatch(/\.win-chance \{\s*flex: none;\s*align-self: center;\s*max-width: 92px;\s*text-align: right;/);
  // the no-% reason ("More weeks needed") is small, two short lines at most, never a headline
  expect(css).toMatch(/\.win-nodata \{\s*max-width: 6\.2em;[^}]*font-size: 12px;/);
});

test('what needs fixing on the server is said in words on the page (admin only), and a tap on it goes to the fix; no dot', async () => {
  const cases = [
    { extra: { waiting_for_camera: { total: 12, storages: [{ storage: 2, photos: 12 }] } }, id: 'waiting', words: '12 photos need a camera' },
    { extra: { location_set: false }, id: 'location', words: 'Your cameras need a location' },
    { extra: { version: '0.1.29', update_check: true, update_available: true, latest_version: '0.1.30' }, id: 'update', words: 'Update your server to 0.1.30' },
  ];
  for (const { extra, id, words } of cases) {
    statusExtra = extra;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.findAll('.need')).toHaveLength(1);
    expect(w.get(`[data-test="need-${id}"]`).text()).toContain(words);
    expect(w.get(`[data-test="need-${id}"]`).text()).toContain('Tap ');
    expect(w.find('[data-test="server-dot"]').exists()).toBe(false);
    expect(w.get('[data-test="menu-button"]').attributes('aria-label')).toBe('Menu');
    // only the update can be hidden: the others stay until they're fixed
    expect(w.find(`[data-test="need-${id}-hide"]`).exists()).toBe(id === 'update');
    if (id === 'update') {
      vi.mocked(openExternal).mockClear();
      await w.get('[data-test="need-update-go"]').trigger('click');
      expect(openExternal).toHaveBeenCalledWith(`${URL_}/howto#update-the-server`);
      await w.get('[data-test="need-update-hide"]').trigger('click');
      await flushPromises();
      expect(w.find('.need').exists()).toBe(false);
      expect((await Preferences.get({ key: 'forecastUpdateDismissed' })).value).toBe('0.1.30');
    }
    w.unmount();
    mounted.splice(mounted.indexOf(w), 1);
  }
  // a hidden version stays hidden
  const w = await show();
  expect(w.find('.need').exists()).toBe(false);
  // never for a share key
  statusExtra = { location_set: false };
  await pair(manualPairing(URL_, 'chs_test-share-token'));
  const g = await show();
  expect(g.find('.need').exists()).toBe(false);
});

test('share key: forecast only, no edit controls or admin links', async () => {
  await pair(manualPairing(URL_, 'chs_test-share-token'));
  const w = await show();
  expect(w.text()).toContain('Best sits');
  expect(w.text()).toContain('4 times better than usual');
  expect(w.text()).not.toContain('I was at a camera');
  expect(w.text()).not.toContain('Server settings in a browser');
  expect(w.text()).toContain('Read-only share key');
  const paths = (globalThis.fetch as any).mock.calls.map((c: any[]) => new URL(c[0]).pathname);
  expect(paths).not.toContain('/api/v1/status');
});

test('a key the server now calls share loses admin tools even if saved as admin', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  forecastServer.pairing = { ...forecastServer.pairing!, token: 'chs_downgraded' };
  const w = await show();
  expect(forecastServer.pairing?.role).toBe('share');
  expect(w.text()).not.toContain('I was at a camera');
});

test('the Cameras picker (F6) shows only when there are two cameras to choose from; "All properties" when they span several', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  let w = await show();
  expect(w.find('[data-test=pick-cameras]').exists()).toBe(false);
  expect(w.text()).not.toContain('All properties');
  properties = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }] }, { property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Creek' }] }] };
  w = await show();
  const cams = w.get('[data-test=cams]');
  // clear and bold "Cameras:", one drop-down for places and cameras (no separate property or camera picker)
  expect(cams.get('.cam-word').text()).toBe('Cameras:');
  expect(w.findAll('select').map((x) => x.attributes('data-test'))).not.toContain('pick-property');
  const opts = cams.findAll('option').map((o) => o.text());
  expect(opts).toEqual(['All properties', 'All cameras at North tract', 'Feeder', 'All cameras at South tract', 'Creek']);
  expect(cams.findAll('optgroup').map((g) => g.attributes('label'))).toEqual(['North tract', 'South tract']);
});

test('7-day grid: a day\'s row is one big target that opens its hours as big blocks; a block shows its words; ✕, Back, Prev/Next', async () => {
  properties = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [] }, { property_id: 2, name: 'South tract', cameras: [] }] };
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.get('[data-test="grid-which"]').text()).toContain('Tap a day to see its hours.');
  // no second picker in the grid's card (F6): the Cameras picker at the top rules it
  expect(w.find('[data-test="grid-property"]').exists()).toBe(false);
  // the squares aren't targets of their own any more: only the day rows are buttons
  expect(w.findAll('button.cell')).toHaveLength(0);
  const rows = w.findAll('button[data-test="grid-day"]');
  expect(rows.length).toBeGreaterThan(0);
  const day = new Date(`${TOMORROW}T16:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  expect(rows[0].attributes('aria-label')).toBe(`${day}: see its hours`);
  expect(rows[0].text()).toContain('›');
  expect(backs).toHaveLength(0);
  await rows[0].trigger('click');
  // the day opens in the grid's place, with its title, a close, and the day before/after (none here: one day)
  const panel = () => w.get('[data-test="day-panel"]');
  expect(panel().get('[data-test="day-title"]').text()).toBe(day);
  expect(w.get('[data-test="week-grid"]').attributes('style')).toContain('display: none');
  expect(w.get('[data-test="day-prev"]').attributes('disabled')).toBeDefined();
  expect(w.get('[data-test="day-next"]').attributes('disabled')).toBeDefined();
  expect(backs.map((b) => b.p)).toEqual([150]);
  const block = w.get('button[data-test="hour-block"]');
  expect(block.text()).toBe('4 PMbest20%');
  // plain words, the same as the web app's bubble (F4): 20% against a usual 5% hour
  expect(block.attributes('aria-label')).toBe(`${day}, 4–5 PM. Best time: 4 times better than usual, about 20%. North tract.`);
  await block.trigger('click');
  expect(w.get('[data-test="hour-says"]').text()).toContain(`${day}, 4–5 PM. Best time: 4 times better than usual, about 20%. North tract.`);
  expect(block.classes()).toContain('picked');
  expect(block.attributes('aria-pressed')).toBe('true');
  expect(w.find('[title]').exists()).toBe(false); // no hover-only tooltip left
  // the same block again closes its words, and so does their ✕
  await block.trigger('click');
  expect(w.find('[data-test="hour-says"]').exists()).toBe(false);
  await block.trigger('click');
  await w.get('[data-test="hour-says-close"]').trigger('click');
  expect(w.find('[data-test="hour-says"]').exists()).toBe(false);
  // ✕ Close: back to the 7 days, Back handed back
  await w.get('[data-test="day-close"]').trigger('click');
  await flushPromises();
  expect(w.find('[data-test="day-panel"]').exists()).toBe(false);
  expect(w.get('[data-test="week-grid"]').attributes('style') ?? '').not.toContain('display: none');
  expect(backs).toHaveLength(0);
  // Android Back closes an opened day first
  await rows[0].trigger('click');
  expect(backs).toHaveLength(1);
  backs.at(-1)!.f();
  await flushPromises();
  expect(w.find('[data-test="day-panel"]').exists()).toBe(false);
  expect(backs).toHaveLength(0);
});

test('7-day grid: Prev/Next go day to day; shooting-light hours first, the night ones one tap away', async () => {
  const AFTER = (() => { const d = new Date(`${TOMORROW}T12:00:00`); d.setDate(d.getDate() + 1); return localIso(d).slice(0, 10); })();
  const hrs = (date: string) => Array.from({ length: 24 }, (_, h) => ({ ts: `${date}T${String(h).padStart(2, '0')}:00:00`, p: 0.05, heat: h === 7 ? 'hot' : 'usual' }));
  const wx = (date: string) => Array.from({ length: 24 }, (_, h) => ({ ts: `${date}T${String(h).padStart(2, '0')}:00:00`, temp_f: 30, shooting_light: h >= 6 && h <= 18 }));
  const body = { ...forecast, hours: [...wx(TOMORROW), ...wx(AFTER)], animals: { deer_all: { ...forecast.animals.deer_all, hours: [...hrs(TOMORROW), ...hrs(AFTER)] } } };
  await pair(manualPairing(URL_, 'test-token'));
  await withForecast(body, async () => {
    const w = await show();
    const rows = w.findAll('button[data-test="grid-day"]');
    expect(rows).toHaveLength(2);
    await rows[0].trigger('click');
    const blocks = () => w.findAll('button[data-test="hour-block"]');
    // 13 shooting-light hours first (6 AM to 6 PM); the 11 others folded under them
    expect(blocks().map((b) => b.get('.hb-h').text())).toEqual(['6 AM', '7 AM', '8 AM', '9 AM', '10 AM', '11 AM', '12 PM', '1 PM', '2 PM', '3 PM', '4 PM', '5 PM', '6 PM']);
    expect(blocks()[1].text()).toBe('7 AMbest5%');
    await w.get('[data-test="day-night"]').trigger('click');
    expect(blocks()).toHaveLength(24);
    expect(blocks()[13].get('.hb-h').text()).toBe('12 AM');
    // three to a row
    expect(w.findAll('.dayp-row').every((r) => r.findAll('button').length <= 3)).toBe(true);
    // Next: the day after; Prev back; no Prev on the first day, no Next on the last
    const title = () => w.get('[data-test="day-title"]').text();
    const t0 = title();
    expect(w.get('[data-test="day-prev"]').attributes('disabled')).toBeDefined();
    await w.get('[data-test="day-next"]').trigger('click');
    expect(title()).not.toBe(t0);
    expect(w.get('[data-test="day-next"]').attributes('disabled')).toBeDefined();
    expect(w.get('[data-test="day-prev"]').attributes('disabled')).toBeUndefined();
    await w.get('[data-test="day-prev"]').trigger('click');
    expect(title()).toBe(t0);
  });
});

test('an hour the server has no chance for yet (p: null) says "not enough data", never "NaN%" or "0%"', async () => {
  const { default: WeekDayHours } = await import('../../src/components/WeekDayHours.vue');
  const day = { date: TOMORROW, label: 'Fri 1', best: 0.2, hours: [{ hour: 7, ts: `${TOMORROW}T07:00:00`, p: null as unknown as number, heat: 'warm' as const }, { hour: 8, ts: `${TOMORROW}T08:00:00`, p: 0.2, heat: 'hot' as const }] };
  const w = mount(WeekDayHours, { props: { day, title: 'Fri', prevLabel: null, nextLabel: 'Sat 2', picked: null, go: [], says: () => 'words', colors: () => ({ bg: '#000', fg: '#fff' }), live: () => true } });
  expect(w.findAll('[data-test="hour-block"]').map((b) => b.text())).toEqual(['7 AMbusynot enough data', '8 AMbest20%']);
  await w.get('[data-test="day-next"]').trigger('click');
  await w.findAll('[data-test="hour-block"]')[1].trigger('click');
  expect(w.emitted('next')).toHaveLength(1);
  expect(w.emitted('pick')).toEqual([[8]]);
});

test('hour blocks: the server\'s color band (q) picks the word; no percentage yet (show_pct false): "3 times usual" instead of a %', async () => {
  const { default: WeekDayHours } = await import('../../src/components/WeekDayHours.vue');
  const hrs = [
    { hour: 6, ts: `${TOMORROW}T06:00:00`, p: null, ratio: 3.2, q: 5, heat: 'hot' as const },
    { hour: 7, ts: `${TOMORROW}T07:00:00`, p: 0.12, ratio: 1, q: 3, heat: 'usual' as const },
    { hour: 8, ts: `${TOMORROW}T08:00:00`, p: 0.02, ratio: 0.5, q: 2, heat: 'cold' as const },
  ];
  const props = { day: { date: TOMORROW, label: 'Fri 1', best: 0.2, hours: hrs as any }, title: 'Fri', prevLabel: null, nextLabel: null, picked: null, go: [], says: () => 'words', colors: () => ({ bg: '#000', fg: '#fff' }), live: () => true, usual: 0.05 };
  let w = mount(WeekDayHours, { props: { ...props, showPct: false } });
  expect(w.findAll('[data-test="hour-block"]').map((b) => b.text())).toEqual(['6 AMbest3 times usual', '7 AMusualabout usual', '8 AMquietbelow usual']);
  w = mount(WeekDayHours, { props });
  expect(w.findAll('[data-test="hour-block"]').map((b) => b.text())).toEqual(['6 AMbest3 times usual', '7 AMusual12%', '8 AMquiet2%']);
});

test('7-day grid: the day rows and hour blocks are finger-sized (48 px rows, blocks at least 48 by 72 px)', () => {
  const page = readFileSync('src/views/ForecastPage.vue', 'utf8');
  expect(page).toMatch(/\.day-btn \{\s*min-height: 48px;\s*width: 100%;/);
  const blocks = readFileSync('src/components/WeekDayHours.vue', 'utf8');
  expect(blocks).toMatch(/\.hb \{\s*min-height: 72px;\s*min-width: 48px;/);
  expect(blocks).toMatch(/\.dayp-btn \{\s*min-height: 48px;/);
  expect(blocks).toMatch(/grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/);
});

/** A forecast for two properties (blocks of their own), with a best sit at each. */
function twoPropForecast() {
  const a = { name: 'Any deer', usual: 0.05, windows: [{ start: `${TOMORROW}T07:00:00`, end: `${TOMORROW}T09:00:00`, p: 0.5, property_id: 2, property: 'Clear Creek' }, { start: `${TOMORROW}T16:00:00`, end: `${TOMORROW}T18:00:00`, p: 0.42, property_id: 1, property: 'West Fork' }],
    hours: [{ ts: `${TOMORROW}T16:00:00`, p: 0.2, heat: 'hot' }] };
  const hrs = (h0: number) => [0, 1, 2].map((k) => ({ ts: `${TOMORROW}T${String(h0 + k).padStart(2, '0')}:00:00`, p: 0.2, heat: 'hot' }));
  return { ...forecast, animals: { deer_all: a }, properties: [
    { property_id: 1, name: 'West Fork', hours: [], animals: { deer_all: { ...a, windows: [a.windows[1]], hours: hrs(16) } } },
    { property_id: 2, name: 'Clear Creek', hours: [], animals: { deer_all: { ...a, windows: [a.windows[0]], hours: hrs(7) } } },
  ] };
}
const twoPropList = [
  { property_id: 1, name: 'West Fork', cameras: [{ camera: 'cam-a', name: 'North ridge' }] },
  { property_id: 2, name: 'Clear Creek', cameras: [{ camera: 'cam-c', name: 'Creek bottom' }] },
];
async function withForecast<T>(body: any, run: () => Promise<T>) {
  const real = (globalThis.fetch as any).getMockImplementation();
  (globalThis.fetch as any).mockImplementation(async (url: string, init: any) =>
    new URL(url).pathname === '/api/v1/forecast' ? { ok: true, status: 200, json: async () => body } : real(url, init));
  return run();
}

test('no photos yet: the owner reads what to do next, a share key only that there are none', async () => {
  await withForecast({ ...forecast, status: 'no_data', animals: {}, hours: [] }, async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.text()).toContain("The server hasn't processed any photos yet. Tap the menu (☰) at the top right, then Upload photos to send some, or Server to connect the place they are in.");
    await pair(manualPairing(URL_, 'chs_test-share-token'));
    const g = await show();
    expect(g.text()).toContain("The server hasn't processed any photos yet.");
    expect(g.text()).not.toContain('Upload photos');
  });
});

test('best-sit cards are buttons (F7): "See tomorrow morning ›" / "tomorrow evening" for tomorrow\'s sits (U1); a tap switches the grid, outlines the 2 hours, opens the bubble, scrolls', async () => {
  properties = { status: 200, body: twoPropList };
  await pair(manualPairing(URL_, 'test-token'));
  const scrolled: any[] = [];
  const orig = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function (this: HTMLElement, o?: any) { scrolled.push({ el: this, o }); } as any;
  let reduce = false;
  const mm = window.matchMedia;
  (window as any).matchMedia = (q: string) => ({ matches: q.includes('reduce') && reduce, media: q });
  try {
    await withForecast(twoPropForecast(), async () => {
      const w = await show();
      const cards = w.findAll('button[data-test="win"]');
      expect(cards).toHaveLength(2);
      expect(cards.map((c) => c.get('[data-test="win-see"]').text())).toEqual(['See tomorrow morning \u203a', 'See tomorrow evening \u203a']);
      // on "All properties": the grid has a tab for each place, the best sit's first; no "change Cameras" heading
      const tabs = () => w.get('[data-test="grid-tabs"]').findAll('button');
      expect(tabs().map((b) => b.text())).toEqual(['West Fork', 'Clear Creek']);
      expect(tabs().map((b) => b.attributes('aria-pressed'))).toEqual(['false', 'true']);
      expect(w.find('[data-test="grid-heading"]').exists()).toBe(false);
      // a tab shows that place's grid only
      await tabs()[0].trigger('click');
      expect(tabs()[0].attributes('aria-pressed')).toBe('true');
      expect(w.find(`[data-ts="${TOMORROW}T16"]`).exists()).toBe(true);
      // the 7 AM card: back to Clear Creek, 7 and 8 AM outlined, the bubble on 7 AM, scrolled to it (smoothly)
      await cards[0].trigger('click');
      await flushPromises();
      expect(tabs()[1].attributes('aria-pressed')).toBe('true');
      // its day opens, the 2 hours outlined, the first one's words shown
      expect(w.find('[data-test="day-panel"]').exists()).toBe(true);
      const go = w.findAll('button[data-test="hour-block"].go').map((c) => c.attributes('data-ts'));
      expect(go).toEqual([`${TOMORROW}T07`, `${TOMORROW}T08`]);
      expect(w.get(`button[data-ts="${TOMORROW}T07"]`).classes()).toContain('picked');
      expect(w.get('[data-test="hour-says"]').text()).toContain('7–8 AM');
      expect(w.get('[data-test="hour-says"]').text()).toContain('Clear Creek');
      expect(scrolled.at(-1).el.getAttribute('data-ts')).toBe(`${TOMORROW}T07`);
      expect(scrolled.at(-1).o).toMatchObject({ block: 'center', behavior: 'smooth' });
      // ✕ clears the words and the outline; ✕ Close goes back to the 7 days (an obvious way back)
      await w.get('[data-test="hour-says-close"]').trigger('click');
      expect(w.findAll('[data-test="hour-block"].go')).toHaveLength(0);
      await w.get('[data-test="day-close"]').trigger('click');
      await flushPromises();
      expect(w.find('[data-test="day-panel"]').exists()).toBe(false);
      // reduced motion: no smooth scroll
      reduce = true;
      await w.findAll('button[data-test="win"]')[1].trigger('click');
      await flushPromises();
      expect(tabs()[0].attributes('aria-pressed')).toBe('true');
      expect(w.findAll('button[data-test="hour-block"].go').map((c) => c.attributes('data-ts'))).toEqual([`${TOMORROW}T16`, `${TOMORROW}T17`]);
      expect(scrolled.at(-1).o).toMatchObject({ behavior: 'auto' });
    });
  } finally {
    HTMLElement.prototype.scrollIntoView = orig;
    (window as any).matchMedia = mm;
  }
});

test('one place or camera picked (F6): the grid shows a plain heading and how to see another place, no tabs', async () => {
  properties = { status: 200, body: twoPropList };
  await pair(manualPairing(URL_, 'test-token'));
  const one = (() => { const f = twoPropForecast(); return { ...f, properties: undefined, animals: f.properties[0].animals }; })();
  await withForecast(one, async () => {
    const w = await show();
    await w.get('[data-test=pick-cameras]').setValue('p:1');
    await flushPromises();
    expect(w.find('[data-test="grid-tabs"]').exists()).toBe(false);
    expect(w.get('[data-test="grid-heading"]').text()).toBe('West Fork · to see another place, change Cameras at the top');
    await w.get('[data-test=pick-cameras]').setValue('c:cam-a');
    await flushPromises();
    expect(w.get('[data-test="grid-heading"]').text()).toBe('West Fork · North ridge · to see another place, change Cameras at the top');
    // a tap on a card still outlines its hours (no tab to switch)
    await w.get('button[data-test="win"]').trigger('click');
    await flushPromises();
    expect(w.findAll('button[data-test="hour-block"].go').map((c) => c.attributes('data-ts'))).toEqual([`${TOMORROW}T16`, `${TOMORROW}T17`]);
  });
});

test('gridHourLabel: day, hour span, the odds in plain words, %, weather, the property (the web app’s wording)', async () => {
  const { gridHourLabel } = await import('../../src/lib/forecastServer');
  const day = new Date(`${TOMORROW}T00:00:00`).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
  const wx = { ts: `${TOMORROW}T18:00:00`, temp_f: 33.6, cloud_pct: 80, precip_in: 0, wind_mph: 14, pressure_inhg: 30.1 };
  expect(gridHourLabel(TOMORROW, { hour: 18, p: 0.32, heat: 'hot' }, { property: 'West Fork', usual: 0.05, wx })).toBe(
    `${day}, 6–7 PM. Best time: 6 times better than usual, about 32%. 34°F, cloudy, breezy. West Fork.`,
  );
  expect(gridHourLabel(TOMORROW, { hour: 0, p: 0.01, heat: 'cold' }, { usual: 0.05 })).toBe(`${day}, 12–1 AM. Slow: much worse than usual, about 1%.`);
  expect(gridHourLabel(TOMORROW, { hour: 11, p: 0.08, heat: 'warm' }, { usual: 0.05 })).toBe(`${day}, 11 AM–12 PM. Good time: better than usual, about 8%.`);
  expect(gridHourLabel(TOMORROW, { hour: 9, p: 0.05, heat: 'usual' }, { usual: 0.05 })).toBe(`${day}, 9–10 AM. About usual, about 5%.`);
  // outside shooting light: the odds, no "Best time" lead, and says so
  expect(gridHourLabel(TOMORROW, { hour: 21, p: 0.2, heat: 'hot' }, { usual: 0.05, wx: { ts: '', shooting_light: false } })).toBe(
    `${day}, 9–10 PM. 4 times better than usual, about 20%. Outside shooting light.`,
  );
  expect(gridHourLabel(TOMORROW, { hour: 12, p: 0.1, heat: 'warm', past: true }, { usual: 0.05 })).toBe(`${day}, 12–1 PM. Already past.`);
  // an older saved copy without the usual hour: the color word
  expect(gridHourLabel(TOMORROW, { hour: 12, p: 0.1, heat: 'warm' })).toBe(`${day}, 12–1 PM. Busy, about 10%.`);
  // today says so; never 100% or 0%
  const today = new Date(`${TOMORROW}T12:00:00`);
  expect(gridHourLabel(TOMORROW, { hour: 7, p: 0.999 }, { usual: 0.05, now: today })).toBe('Today, 7–8 AM. Best time: 20 times better than usual, about 99%.');
  expect(gridHourLabel(TOMORROW, { hour: 7, p: 0.001 }, { now: today })).toBe('Today, 7–8 AM. About 1%.');
});

test('regression: after pairing another server, the old server\'s forecast is not shown', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  enterHooks.length = 0;
  const w = await show();
  expect(w.text()).toContain('4 times better than usual');
  await pair(manualPairing('https://down.example.com', 'test-token')); // its forecast fails, nothing saved for it
  await enterHooks.at(-1)!();
  await flushPromises();
  expect(w.text()).not.toContain('4 times better than usual');
  expect(w.text()).toContain('server had a problem');
});

test('an agreed http server: no dialogs, even across visits and outages; the "Not encrypted" note is on the Server screen only (A12)', async () => {
  down.add('https:');
  await pair(manualPairing('http://192.168.50.20:8080', 'test-token'), { confirmInsecure: async () => true });
  enterHooks.length = 0;
  const w = await show();
  expect(w.text()).not.toContain('Not encrypted');
  expect(w.text()).toContain('4 times better than usual');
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
  expect(w.text()).toContain('4 times better than usual'); // the saved forecast still shows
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
  await w.get('[data-test=pick-cameras]').setValue('p:2');
  await flushPromises();
  expect(w.text()).toContain('All properties');
});

test('a guest with one property: the Cameras picker lists its cameras, "All cameras" first, no property choice', async () => {
  down.add('https:');
  await pair(manualPairing('http://192.168.50.20:8080', 'chs_test-share-token'), { confirmInsecure: async () => true });
  properties = { status: 200, body: [twoProps[0]] };
  const w = await show();
  expect(w.text()).not.toContain('Not encrypted');
  expect(w.find('optgroup').exists()).toBe(false);
  expect(w.get('[data-test=filters] [data-test=pick-cameras]').findAll('option').map((o) => o.text())).toEqual(['All cameras', 'Feeder', 'Trail']);
  expect(w.findAll('button.chip')).toHaveLength(0);
});
test("the Season log's Cameras picker is the same choice: changed there, the forecast follows it on return", async () => {
  await pair(manualPairing(URL_, 'test-token'));
  properties = { status: 200, body: twoProps };
  enterHooks.length = 0;
  leaveHooks.length = 0;
  const w = await show();
  expect((w.get('[data-test=pick-cameras]').element as HTMLSelectElement).value).toBe('all');
  await Promise.all(leaveHooks.map((f) => f()));
  forecastPick.propertyId = 1;
  forecastPick.cameraId = 'cam-b';
  (globalThis.fetch as any).mockClear();
  await enterHooks.at(-1)!();
  await flushPromises();
  expect((w.get('[data-test=pick-cameras]').element as HTMLSelectElement).value).toBe('c:cam-b');
  const asked = (globalThis.fetch as any).mock.calls.map((c: any[]) => c[0] as string).filter((u: string) => u.includes('/api/v1/forecast'));
  expect(asked.some((u: string) => u.includes('cameras=cam-b'))).toBe(true);
  // and a pick here is the Season log's too
  await w.get('[data-test=pick-cameras]').setValue('all');
  await flushPromises();
  expect(forecastPick.cameraId).toBeUndefined();
});
test('a paired server reset to first-run setup: the explanation, Pair again, no old forecast', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  enterHooks.length = 0;
  const w = await show();
  expect(w.text()).toContain('4 times better than usual');
  unclaimed = true;
  await enterHooks.at(-1)!();
  await flushPromises();
  expect(w.text()).toContain(SETUP_REQUIRED_MESSAGE);
  expect(w.text()).toContain('Pair again');
  expect(w.text()).not.toContain('4 times better than usual');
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
    expect(w.text()).toContain('4 times better than usual');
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
    expect(w.text()).toContain('4 times better than usual');
  });

  test('a key the server now refuses (403): Pair again, the saved copy deleted, nothing old offline', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    enterHooks.length = 0;
    const w = await show();
    expect(w.text()).toContain('4 times better than usual');
    refuse = 403;
    await enterHooks.at(-1)!();
    await flushPromises();
    expect(w.text()).toContain('Pair again');
    expect(w.text()).not.toContain('4 times better than usual');
    expect(await cachedForecast()).toBeNull();
    refuse = 0;
    down.add('https:');
    down.add('http:');
    const again = await show();
    expect(again.text()).not.toContain('4 times better than usual');
    expect(again.find('[data-test="saved-copy-banner"]').exists()).toBe(false);
  });
});

// A11: "I was at a camera": which camera, what you did, when (Just now picked), a note; in the page, with Cancel
test('I was at a camera: asks which camera, what and when, then sends the camera with its property', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  properties = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }] }, { property_id: 2, name: 'South tract', cameras: [{ camera: 'cam-c', name: 'Creek' }, { camera: 'cam-d', name: 'Old logging road past the second creek crossing' }] }] };
  forecastPick.propertyId = undefined;
  forecastPick.cameraId = undefined;
  const w = await show();
  expect(w.find('[data-test="visit-form"]').exists()).toBe(false);
  await choose(w, 'log-visit');
  const f = w.get('[data-test="visit-form"]');
  expect(f.text()).toContain('Which camera?');
  expect(f.text()).toContain('What did you do?');
  expect(f.text()).toContain('When?');
  expect(f.text()).toContain('deer often stay away');
  // several properties: a drop-down by property, nothing picked for you on "All properties"
  const sel = f.get('[data-test="visit-where-select"]');
  expect((sel.element as HTMLSelectElement).value).toBe('');
  expect(sel.findAll('optgroup').map((g) => g.attributes('label'))).toEqual(['North tract', 'South tract']);
  expect(sel.text()).toContain('Several cameras at South tract');
  // Just now is picked and the box is filled in
  expect(f.get('[data-test="visit-when"] [aria-pressed="true"]').text()).toBe('Just now');
  expect((f.get('[data-test="visit-time"]').element as HTMLInputElement).value).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/);
  // Save with no camera says why and sends nothing
  await f.get('[data-test="visit-save"]').trigger('click');
  expect(f.get('[data-test="visit-problem"]').text()).toBe('Pick the camera you were at.');
  expect(posts).toEqual([]);
  await sel.setValue('c:cam-c');
  await f.findAll('[data-test="visit-kind"] button').find((b) => b.text() === 'Pulled the card')!.trigger('click');
  await f.get('[data-test="visit-note"]').setValue('  new batteries ');
  await f.get('[data-test="visit-save"]').trigger('click');
  await flushPromises();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toMatchObject({ camera: 'cam-c', property_id: 2, kind: 'card', note: 'new batteries' });
  expect(Math.abs(new Date(posts[0].ts).getTime() - Date.now())).toBeLessThan(120e3);
  expect(w.find('[data-test="visit-form"]').exists()).toBe(false);   // closed after Save
});

test('I was at a camera: starts on the picked camera; Cancel closes it without sending', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  properties = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }, { camera: 'cam-b', name: 'Ridge' }] }] };
  const w = await show();
  await w.get('[data-test=pick-cameras]').setValue('c:cam-b');      // the page's Cameras: picker
  await flushPromises();
  await choose(w, 'log-visit');
  const f = w.get('[data-test="visit-form"]');
  // one property, few cameras: chips, the picked camera already on
  const chips = f.get('[data-test="visit-where-chips"]');
  expect(chips.findAll('button').map((b) => b.text())).toEqual(['Feeder', 'Ridge', 'Several cameras']);
  expect(chips.get('[aria-pressed="true"]').text()).toBe('Ridge');
  await f.get('[data-test="visit-cancel"]').trigger('click');
  expect(w.find('[data-test="visit-form"]').exists()).toBe(false);
  expect(posts).toEqual([]);
  forecastPick.propertyId = undefined;
  forecastPick.cameraId = undefined;
});

test('no location set: a banner names it; the owner gets "Set the location", a share key only the words', async () => {
  const saved = forecast.animals.deer_all;
  onTestFinished(() => { forecast.animals.deer_all = saved; delete (forecast as any).location_missing; });
  (forecast as any).location_missing = true;
  forecast.animals.deer_all = { ...forecast.animals.deer_all, show_pct: false, pct_reason: 'no_location', pct_note: 'Set your cameras’ location…',
    windows: [{ start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: null, pct: null, ratio: 1.9 }] } as any;
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const b = w.get('[data-test="no-location"]');
  expect(b.text()).toContain('Location & time');
  expect(b.find('[data-test="set-location"]').exists()).toBe(true);
  expect(w.get('[data-test="win-nodata"]').text()).toBe('Location needed');
  expect(w.text()).not.toContain('Not reliable yet');
  expect(w.find('[data-test="pct-note"]').exists()).toBe(false);          // said once, in the banner
  forecast.animals.deer_all = { ...forecast.animals.deer_all, windows: [] } as any;   // no weather: no sits at all
  const w0 = await show();
  expect(w0.get('[data-test="no-sits-location"]').text()).toContain('until the location is set');
  expect(w0.text()).not.toContain('No good windows in shooting light');
  w0.unmount();
  mounted.splice(mounted.indexOf(w0), 1);
  w.unmount();
  mounted.splice(mounted.indexOf(w), 1);
  await pair(manualPairing(URL_, 'chs_test-share-token'));
  const g = await show();
  expect(g.get('[data-test="no-location"]').text()).toContain('owner hasn’t set');
  expect(g.find('[data-test="set-location"]').exists()).toBe(false);
});

test('F10: pct_reason no_location alone (no location_missing field) still shows "Set the location", never "More weeks needed"', async () => {
  const saved = forecast.animals.deer_all;
  onTestFinished(() => { forecast.animals.deer_all = saved; delete (forecast as any).location_missing; });
  delete (forecast as any).location_missing;
  forecast.animals.deer_all = { ...forecast.animals.deer_all, show_pct: false, pct_reason: 'no_location', pct_note: 'Set your cameras’ location…',
    windows: [{ start: `${TOMORROW}T06:00:00`, end: `${TOMORROW}T08:00:00`, p: null, pct: null, ratio: 1.9 }] } as any;
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  expect(w.get('[data-test="set-location"]').text()).toContain('Set the location');
  expect(w.get('[data-test="win-nodata"]').text()).toBe('Location needed');
  expect(w.text()).not.toContain('More weeks needed');
  expect(w.text()).not.toContain('Not reliable yet');
});

describe('the no-location banner matches what is under it (M1, L5, L8)', () => {
  const sit = (h: number, extra: Record<string, unknown> = {}) => ({ start: `${TOMORROW}T${String(h).padStart(2, '0')}:00:00`, end: `${TOMORROW}T${String(h + 2).padStart(2, '0')}:00:00`, p: 0.5, pct: 53, ratio: 4, ...extra });
  /** Made-up: three properties, a location on one only; the sits (with percentages) are that one's. */
  function mixed(windows = [sit(6, { property_id: 2, property: 'Home place' }), sit(16, { property_id: 2, property: 'Home place' })]) {
    const saved = { deer: forecast.animals.deer_all, props: (forecast as any).properties };
    onTestFinished(() => {
      forecast.animals.deer_all = saved.deer;
      (forecast as any).properties = saved.props;
      delete (forecast as any).location_missing;
      if (saved.props === undefined) delete (forecast as any).properties;
    });
    (forecast as any).location_missing = true;
    (forecast as any).properties = [
      { property_id: 1, name: 'West Fork', location_set: false, cameras: [] },
      { property_id: 2, name: 'Home place', location_set: true, cameras: [] },
      { property_id: 3, name: 'North ridge', location_set: false, cameras: [] },
    ];
    forecast.animals.deer_all = { ...forecast.animals.deer_all, show_pct: true, windows } as any;
  }

  test('a location on one of three properties: the banner names the two without, and does not say "no forecast" above sits with percentages', async () => {
    mixed();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const words = w.get('[data-test="no-location-words"]').text();
    expect(words).toContain('No location set for West Fork and North ridge');
    expect(words).toContain('The forecast below is for Home place.');
    expect(words).not.toContain('Until then there’s no forecast for the coming week');
    expect(w.findAll('[data-test="win"]')).toHaveLength(2);
    expect(w.findAll('[data-test="win-p"]').map((p) => p.text())).toEqual(['53%', '53%']);
    expect(w.find('[data-test="set-location"]').exists()).toBe(true);
    expect(w.find('[data-test="sits-explained"]').exists()).toBe(true);
  });

  test('the same with a share key: the owner is named as the one to set it, no button', async () => {
    mixed();
    await pair(manualPairing(URL_, 'chs_test-share-token'));
    const w = await show();
    const words = w.get('[data-test="no-location-words"]').text();
    expect(words).toContain('The server’s owner hasn’t set the location for West Fork and North ridge yet');
    expect(words).toContain('The forecast below is for Home place.');
    expect(w.find('[data-test="set-location"]').exists()).toBe(false);
  });

  test('no location anywhere and no sits: "no forecast for the coming week" is true, and nothing explains numbers that are not there (L8)', async () => {
    mixed([]);
    (forecast as any).properties = [{ property_id: 1, name: 'Home place', location_set: false, cameras: [] }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.get('[data-test="no-location-words"]').text()).toContain('Until then there’s no forecast for the coming week.');
    expect(w.get('[data-test="no-sits-location"]').text()).toContain('No sits until the location is set');
    expect(w.find('[data-test="sits-explained"]').exists()).toBe(false);
    expect(w.text()).not.toContain('Compared with a usual 2 hours');
    expect(w.text()).not.toContain('the sits it rated best');
  });

  test('every property has its location: no banner at all', async () => {
    mixed();
    (forecast as any).location_missing = false;
    (forecast as any).properties = [{ property_id: 2, name: 'Home place', location_set: true, cameras: [] }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.find('[data-test="no-location"]').exists()).toBe(false);
  });

  test('Set the location in the app: opens Location & time, and the forecast is asked for again once the settings close', async () => {
    mixed();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const before = forecastAsked;
    serverPage.closed = true;
    await w.get('[data-test="set-location"]').trigger('click');
    await flushPromises();
    expect(serverPage.opened).toEqual([{ url: `${URL_}/app-signin`, section: 'location' }]);
    expect(forecastAsked).toBe(before + 1);
    expect(alerts).toEqual([]);
  });

  test('Set the location in the web app (a new tab): the forecast is not asked for until this page is looked at again (L5)', async () => {
    mixed();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const before = forecastAsked;
    serverPage.closed = false;
    await w.get('[data-test="set-location"]').trigger('click');
    await flushPromises();
    expect(serverPage.opened).toHaveLength(1);
    expect(forecastAsked).toBe(before); // nothing has been set yet
    // away in the settings tab, then back
    const see = (v: 'hidden' | 'visible') => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    onTestFinished(() => see('visible'));
    see('hidden');
    await flushPromises();
    expect(forecastAsked).toBe(before);
    see('visible');
    await flushPromises();
    expect(forecastAsked).toBe(before + 1);
    // once only
    see('hidden');
    see('visible');
    await flushPromises();
    expect(forecastAsked).toBe(before + 1);
  });

  test.each([
    ['a server too old to open its settings', () => { signinStatus = 404; }, "Couldn't open the server's settings", /too old to open its settings here/],
    ['a server error', () => { signinStatus = 500; }, "Couldn't open the server's settings", /The server had a problem/],
    ['the page failing to open', () => { serverPage.fails = new Error('Failed to fetch'); }, "Couldn't open the server's settings", /Couldn't reach the server/],
  ])('Set the location with %s: its own words, and the button works again (L5)', async (_what, arrange, header, message) => {
    mixed();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    arrange();
    const before = forecastAsked;
    await w.get('[data-test="set-location"]').trigger('click');
    await flushPromises();
    expect(alerts.map((a) => a.header)).toEqual([header]);
    expect(alerts[0].message).toMatch(message);
    expect(forecastAsked).toBe(before);
    expect(w.get('[data-test="set-location"]').attributes('disabled')).toBeUndefined();
  });
});

describe('"Checked through": the server\'s note under the best sits', () => {
  const NOTE = "Checked through Dec 12, when one camera's photos stop. Newer photos from 1 camera count after its next card pull.";
  const REGS = "Shooting hours shown are approximate: check your state's regulations.";
  function withFit(fields: Record<string, unknown>) {
    const savedNotes = forecast.notes;
    onTestFinished(() => {
      for (const k of ['fit_through', 'fit_hours_left_out', 'cameras_left_out', 'fit_note']) delete (forecast as any)[k];
      forecast.notes = savedNotes;
    });
    Object.assign(forecast, fields);
  }

  test('a server that sends it: one small line under the sits, outside the cards, and not repeated in Notes', async () => {
    withFit({ fit_through: '2026-12-12T17:00:00', fit_hours_left_out: 212, cameras_left_out: 1, fit_note: NOTE, notes: [REGS, NOTE] });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    const line = w.get('[data-test="fit-note"]');
    expect(line.text()).toBe(NOTE);
    expect(line.classes()).toEqual(expect.arrayContaining(['small', 'muted', 'fit-note']));
    // not inside a best-sit card, and after the cards
    expect(line.element.closest('[data-test="win"]')).toBeNull();
    const card = w.get('[data-test="win"]').element;
    expect(card.compareDocumentPosition(line.element) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(w.text().split(NOTE)).toHaveLength(2); // said once on the whole page
    expect(w.text()).toContain(REGS);             // the regulations note stays
  });

  test('a share key sees the same line (it is the server\'s to send or not)', async () => {
    withFit({ fit_note: NOTE });
    await pair(manualPairing(URL_, 'chs_test-share-token'));
    const w = await show();
    expect(w.get('[data-test="fit-note"]').text()).toBe(NOTE);
  });

  test('a server that does not send it (v0.1.42): no line, and the page is as before', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.find('[data-test="fit-note"]').exists()).toBe(false);
    expect(w.findAll('[data-test="win"]').length).toBeGreaterThan(0);
    expect(w.text()).toContain(REGS);
  });

  test.each([
    ['null', null], ['an empty string', ''], ['spaces', '   '], ['a number', 42], ['a list', ['x']], ['an object', { a: 1 }], ['true', true],
  ])('fit_note that is %s: no line and nothing odd on the page', async (_what, v) => {
    withFit({ fit_note: v, fit_through: 'whenever', fit_hours_left_out: 'many', cameras_left_out: -1 });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.find('[data-test="fit-note"]').exists()).toBe(false);
    expect(w.findAll('[data-test="win"]').length).toBeGreaterThan(0);
    expect(w.text()).not.toMatch(/\bNaN\b|Invalid Date|\bundefined\b|\[object Object\]/);
  });

  test('the line has a clear 8 to 12 px above it under another note: neither squeezed nor a 28px hole (two paddings)', () => {
    const css = readFileSync('src/views/ForecastPage.vue', 'utf8');
    const pad = +/\.pad \{\s*padding: (\d+)px;/.exec(readFileSync('src/theme/app.css', 'utf8'))![1];
    const m = /\.pad \+ \.fit-note \{[^}]*margin-top: (-?\d+)px;/.exec(css);
    expect(m).not.toBeNull();
    const gap = 2 * pad + +m![1]; // the note above's bottom padding + this line's top padding + the margin
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(12);
  });
});

describe('the menu at the top right (asked for from real use)', () => {
  const ROWS = ['season-row', 'gallery', 'log-visit', 'upload-shortcut', 'server-button'];
  const rows = (w: any) => w.get('[data-test="menu"]').findAll('button').map((b: any) => b.attributes('data-test'));
  const isOpen = (w: any) => {
    const open = w.find('[data-test="menu"]').exists();
    expect(w.get('[data-test="menu-button"]').attributes('aria-expanded')).toBe(String(open));
    return open;
  };
  /** Mounted in the document, so the focus is real. */
  const showReal = async () => {
    const w = mount(ForecastPage, { attachTo: document.body });
    mounted.push(w);
    await flushPromises();
    await flushPromises();
    return w;
  };

  test('who sees what: the admin access key, a share key with and without the season log, a refused key, not paired', async () => {
    let w = await show(); // not paired
    await openMenu(w);
    expect(rows(w)).toEqual(['server-button']);
    w.unmount();
    await pair(manualPairing(URL_, 'test-token'));
    w = await show();
    await openMenu(w);
    expect(rows(w)).toEqual(ROWS);
    for (const b of w.get('[data-test="menu"]').findAll('button')) expect(b.find('svg').exists()).toBe(true);
    w.unmount();
    refuse = 401;
    w = await show();
    await openMenu(w);
    expect(rows(w)).toEqual(['server-button']);
    w.unmount();
    refuse = 0;
    await pair(manualPairing(URL_, 'chs_test-share-token'));
    w = await show();
    await openMenu(w);
    expect(rows(w)).toEqual(['server-button']);
    // the same key once the owner lets it see the season log
    forecastServer.pairing = { ...forecastServer.pairing!, scopes: ['forecast', 'activity'] };
    await flushPromises();
    expect(rows(w)).toEqual(['season-row', 'server-button']);
  });

  test('https broken, http answering (blocked): no I was at a camera, which could send nothing', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await openMenu(w);
    forecastServer.blocked = DOWNGRADE_MESSAGE;
    await flushPromises();
    expect(rows(w)).toEqual(['season-row', 'gallery', 'upload-shortcut', 'server-button']);
  });

  test.each([['season-row', '/forecast/season'], ['gallery', '/forecast/gallery'], ['upload-shortcut', '/forecast/upload'], ['server-button', '/forecast/pair']])('%s opens its screen and closes the menu', async (row, path) => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    pushed.length = 0;
    await choose(w, row);
    expect(pushed).toEqual([path]); // a push: Back comes back to the forecast
    expect(isOpen(w)).toBe(false);
  });

  test('closes on a tap outside, the button again, Escape, Android Back and leaving the screen; not on a tap in its own edge', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showReal();
    const before = backs.length;
    const ways: Record<string, () => unknown> = {
      outside: () => w.get('[data-test="menu-backdrop"]').trigger('click'),
      button: () => openMenu(w),
      escape: () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      back: () => backs.at(-1)!.f(),
      leave: () => leaveHooks.at(-1)!(),
    };
    for (const [name, close] of Object.entries(ways)) {
      await openMenu(w);
      await flushPromises();
      expect(isOpen(w), name).toBe(true);
      expect(backs.length, name).toBe(before + 1);
      expect(document.activeElement?.getAttribute('data-test'), name).toBe('season-row');
      await w.get('[data-test="menu"]').trigger('click');
      expect(isOpen(w), name).toBe(true);
      await close();
      await flushPromises();
      expect(isOpen(w), name).toBe(false);
      expect(backs.length, name).toBe(before);
      expect(document.activeElement?.getAttribute('data-test'), name).toBe('menu-button');
    }
  });

  test('Android Back closes the menu before an opened day', async () => {
    const at = backs.length;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    await w.get('[data-test="grid-day"]').trigger('click');
    await openMenu(w);
    const mine = backs.slice(at);
    expect(mine).toHaveLength(2);
    expect(mine[1].p).toBeGreaterThan(mine[0].p);
  });

  test('Tab past the last row closes it: the focus never sits behind the backdrop', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showReal();
    await openMenu(w);
    await flushPromises();
    w.get<HTMLElement>('[data-test="server-button"]').element.focus();
    await flushPromises();
    expect(isOpen(w)).toBe(true);
    w.get<HTMLElement>('[data-test="pick-animal"], [data-test="grid-day"]').element.focus();
    await flushPromises();
    expect(isOpen(w)).toBe(false);
  });

  test('I was at a camera opens at the top of the page, over the pickers; choosing it again, or Log it, keeps what was typed', async () => {
    const keep = { ...forecast };
    onTestFinished(() => { for (const k of Object.keys(forecast)) if (!(k in keep)) delete (forecast as any)[k]; });
    Object.assign(forecast, { fit_through: '2026-12-12T17:00:00', fit_note: 'Checked through Dec 12.', fit_hint: 'Took that camera down? Log it.' });
    properties = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }, { camera: 'cam-b', name: 'Ridge' }] }] };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showReal();
    await choose(w, 'log-visit');
    await flushPromises();
    expect(isOpen(w)).toBe(false);
    const box = w.get('[data-test="visit-section"]');
    expect(box.get('h2').text()).toBe('I was at a camera');
    expect(box.element.nextElementSibling).toBe(w.get('[data-test="filters"]').element);
    expect(document.activeElement).toBe(box.element);
    await w.get('[data-test="visit-note"]').setValue('new batteries');
    await w.findAll('[data-test="visit-where-chips"] button').find((b) => b.text() === 'Ridge')!.trigger('click');
    const same = () => {
      expect((w.get('[data-test="visit-note"]').element as HTMLInputElement).value).toBe('new batteries');
      expect(w.get('[data-test="visit-where-chips"] [aria-pressed="true"]').text()).toBe('Ridge');
    };
    await choose(w, 'log-visit');
    same();
    await w.get('[data-test="fit-hint-log"]').trigger('click');
    await flushPromises();
    same();
    expect(w.get('[data-test="visit-kind"] [aria-pressed="true"]').text()).toBe('Took the camera down');
    await w.get('[data-test="visit-cancel"]').trigger('click');
    expect(w.find('[data-test="visit-section"]').exists()).toBe(false);
    expect(document.activeElement?.getAttribute('data-test')).toBe('menu-button');
  });

  test('I was at a camera works while the forecast cannot load', async () => {
    await pair(manualPairing('https://down.example.com', 'test-token'));
    const w = await show();
    expect(w.find('[data-test="win"]').exists()).toBe(false);
    await choose(w, 'log-visit');
    expect(w.find('[data-test="visit-form"]').exists()).toBe(true);
  });
});

describe('a wide title bar: the options as labeled buttons, no menu', () => {
  const IDS = ['season-row', 'gallery', 'log-visit', 'upload-shortcut', 'server-button'];
  /** Made-up sizes (px): the title bar, its title's words, and all the option buttons with their words. */
  const size = { bar: 1100, words: 83, options: 620, each: 0 };
  let resized: (() => void)[] = [];
  /** The real title bar around the slot, which the stubbed page frame leaves out. */
  const showBar = async () => {
    const host = document.createElement('ion-toolbar');
    host.innerHTML = '<ion-title><span class="page-title">Forecast</span></ion-title><div></div>';
    document.body.append(host);
    const w = mount(ForecastPage, { attachTo: host.lastElementChild as HTMLElement });
    mounted.push(w, { unmount: () => host.remove() });
    await flushPromises();
    await flushPromises();
    return w;
  };
  const resize = async (o: Partial<typeof size>) => {
    Object.assign(size, o);
    resized.forEach((f) => f());
    await flushPromises();
  };
  const shown = (w: any) => IDS.filter((id) => w.find(`button.bar-btn[data-test="${id}"]`).exists());
  beforeEach(() => {
    Object.assign(size, { bar: 1100, words: 83, options: 620, each: 0 });
    resized = [];
    vi.stubGlobal('ResizeObserver', class {
      constructor(f: () => void) { resized.push(f); }
      observe() {}
      disconnect() {}
    });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const width = this.matches('ion-toolbar') ? size.bar : this.matches('.page-title') ? size.words : this.matches('.measure') ? size.options : this.matches('.measure > *') ? size.each : 0;
      return { left: 0, right: this.matches('.bar') ? size.bar : width, width, top: 0, bottom: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('the five in order, each with its word and icon and its screen; no menu', async () => {
    statusExtra = { location_set: false };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showBar();
    await resize({});
    expect(shown(w)).toEqual(IDS);
    expect(w.findAll('button.bar-btn').map((b) => b.text())).toEqual(['Season log', 'Gallery', 'I was at a camera', 'Upload photos', 'Server']);
    for (const b of w.findAll('button.bar-btn')) expect(b.find('svg').exists()).toBe(true);
    expect(w.find('[data-test="menu-button"]').exists()).toBe(false);
    // the hidden copy that is measured can't be reached or read out
    const copy = w.get('[data-test="bar-measure"]');
    expect(copy.element.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(copy.findAll('button, a, input, [tabindex]')).toHaveLength(0);
    pushed.length = 0;
    for (const id of ['season-row', 'gallery', 'upload-shortcut', 'server-button']) await w.get(`[data-test="${id}"]`).trigger('click');
    expect(pushed).toEqual(['/forecast/season', '/forecast/gallery', '/forecast/upload', '/forecast/pair']);
  });

  test('the same rules for who sees what as in the menu', async () => {
    let w = await showBar(); // not paired
    await resize({});
    expect(shown(w)).toEqual(['server-button']);
    w.unmount();
    await pair(manualPairing(URL_, 'chs_test-share-token'));
    w = await showBar();
    await resize({});
    expect(shown(w)).toEqual(['server-button']);
    w.unmount();
    await pair(manualPairing(URL_, 'test-token'));
    w = await showBar();
    await resize({});
    forecastServer.blocked = DOWNGRADE_MESSAGE;
    await flushPromises();
    expect(shown(w)).toEqual(['season-row', 'gallery', 'upload-shortcut', 'server-button']);
    forecastServer.blocked = null;
    w.unmount();
    refuse = 401;
    w = await showBar();
    await resize({});
    expect(shown(w)).toEqual(['server-button']);
  });

  test('the menu again when they do not all fit: a narrower bar, larger text; never the buttons on a phone', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showBar();
    const menu = () => w.find('[data-test="menu-button"]').exists();
    await resize({});
    expect(menu()).toBe(false);
    await resize({ bar: 710 }); // 83 + 620 and no room to spare
    expect(menu()).toBe(true);
    expect(shown(w)).toEqual([]);
    await resize({ bar: 1100 });
    expect(menu()).toBe(false);
    await resize({ words: 166, options: 1200 });
    expect(menu()).toBe(true);
    await resize({ bar: 0 }); // another screen is showing: left as it is
    expect(menu()).toBe(true);
    await resize({ bar: 360, words: 83, options: 90 });
    expect(menu()).toBe(true);
  });

  test('a laptop: the everyday buttons stay labeled, Cameras and accuracy and Activity charts wait in the menu, nothing is in both', async () => {
    const f = forecast as any;
    Object.assign(f, { setup_changed: null, event_kinds: ['off'], freshness: [] });
    onTestFinished(() => void ['setup_changed', 'event_kinds', 'freshness'].forEach((k) => delete f[k]));
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showBar();
    await resize({ bar: 900, options: 7 * 120, each: 120 }); // all seven need 935, the five and the menu 743
    expect(shown(w)).toEqual(IDS);
    expect(w.find('button.bar-btn[data-test="check-row"]').exists()).toBe(false);
    await openMenu(w);
    expect(w.findAll('[data-test="menu"] [data-test]').map((x) => x.attributes('data-test'))).toEqual(['check-row', 'activity-row']);
    await resize({ bar: 1100 });
    expect(w.find('[data-test="menu-button"]').exists()).toBe(false);
    expect(w.get('button.bar-btn[data-test="check-row"]').text()).toBe('Cameras');
    expect(w.get('button.bar-btn[data-test="check-row"]').attributes('aria-label')).toBe('Cameras and accuracy');
    await resize({ bar: 710 });
    expect(shown(w)).toEqual([]);
  });

  test('the bar gets wide while the panel is open: it closes, and the focus moves to the buttons', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showBar();
    await resize({ bar: 400 });
    await openMenu(w);
    await flushPromises();
    expect(w.find('[data-test="menu"]').exists()).toBe(true);
    const before = backs.length;
    await resize({ bar: 1100 });
    expect(w.find('[data-test="menu"]').exists()).toBe(false);
    expect(backs.length).toBe(before - 1);
    expect(document.activeElement).toBe(w.get('button.bar-btn').element);
    await resize({ bar: 400 });
    expect(w.find('[data-test="menu"]').exists()).toBe(false); // not open again by itself
    expect(document.activeElement).toBe(w.get('[data-test="menu-button"]').element);
  });

  test('I was at a camera opens the same form at the top; again keeps what was typed; Cancel gives the focus back', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await showBar();
    await resize({});
    const btn = w.get('[data-test="log-visit"]');
    await btn.trigger('click');
    await flushPromises();
    expect(document.activeElement).toBe(w.get('[data-test="visit-section"]').element);
    await w.get('[data-test="visit-note"]').setValue('new batteries');
    await btn.trigger('click');
    expect((w.get('[data-test="visit-note"]').element as HTMLInputElement).value).toBe('new batteries');
    await w.get('[data-test="visit-cancel"]').trigger('click');
    expect(w.find('[data-test="visit-form"]').exists()).toBe(false);
    expect(document.activeElement).toBe(btn.element);
  });
});

describe('Took the camera down (mirror of the server\'s visit form; made-up data)', () => {
  const HINT = 'Took that camera down? Log it and the check catches up.';
  const NOTE = "Checked through Dec 12, when one camera's photos stop. Newer photos from 1 camera count after its next card pull.";
  const TWO = { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [{ camera: 'cam-a', name: 'Feeder' }, { camera: 'cam-b', name: 'Ridge' }] }] };
  const withFields = (over: Record<string, unknown>) => {
    const keys = Object.keys(over);
    Object.assign(forecast, over);
    onTestFinished(() => keys.forEach((k) => delete (forecast as any)[k]));
  };
  const kindsOf = (f: any) => f.findAll('[data-test="visit-kind"] button').map((b: any) => b.text());

  test('a server that does not take it (v0.1.42: no fit_hint field): the choice is not offered, the form is as before', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    properties = TWO;
    const w = await show();
    await choose(w, 'log-visit');
    expect(kindsOf(w.get('[data-test="visit-form"]'))).toEqual(['Pulled the card', 'Filled the feeder', 'Checked the camera', 'Something else']);
    expect(w.find('[data-test="fit-hint"]').exists()).toBe(false);
  });

  test.each([
    ['no property list (404)', { status: 404, body: {} }],
    ['a property with no cameras', { status: 200, body: [{ property_id: 1, name: 'North tract', cameras: [] }] }],
    ['junk instead of a list', { status: 200, body: { properties: 'nope' } }],
  ])('no camera to pick (%s): the choice would be a dead end, so it is left out, also from Log it', async (_n, answer) => {
    withFields({ fit_through: '2026-12-12T00:00:00', fit_note: NOTE, fit_hint: HINT });
    await pair(manualPairing(URL_, 'test-token'));
    properties = answer as typeof properties;
    const w = await show();
    if (w.find('[data-test="fit-hint-log"]').exists()) await w.get('[data-test="fit-hint-log"]').trigger('click');
    else await w.get('[data-test="log-visit"]').trigger('click');
    await flushPromises();
    const f = w.get('[data-test="visit-form"]');
    expect(kindsOf(f)).toEqual(['Pulled the card', 'Filled the feeder', 'Checked the camera', 'Something else']);
    expect(f.find('[data-test="visit-kind"] [aria-pressed="true"]').exists()).toBe(false);
  });

  test('a server that takes it (fit_hint sent, even null): offered in the server\'s order and words; a camera must be picked', async () => {
    withFields({ fit_hint: null });
    await pair(manualPairing(URL_, 'test-token'));
    properties = TWO;
    const w = await show();
    expect(w.find('[data-test="fit-hint"]').exists()).toBe(false); // null: nothing to say
    await choose(w, 'log-visit');
    const f = w.get('[data-test="visit-form"]');
    expect(kindsOf(f)).toEqual(['Pulled the card', 'Filled the feeder', 'Checked the camera', 'Took the camera down', 'Something else']);
    expect(f.find('[data-test="visit-kind"] [aria-pressed="true"]').exists()).toBe(false); // nothing picked for you
    await f.findAll('[data-test="visit-kind"] button').find((b) => b.text() === 'Took the camera down')!.trigger('click');
    // "Several cameras" is not one camera
    await f.findAll('[data-test="visit-where-chips"] button').find((b) => b.text() === 'Several cameras')!.trigger('click');
    await f.get('[data-test="visit-save"]').trigger('click');
    expect(f.get('[data-test="visit-problem"]').text()).toBe('Pick the camera you took down.');
    expect(posts).toEqual([]);
    await f.findAll('[data-test="visit-where-chips"] button').find((b) => b.text() === 'Ridge')!.trigger('click');
    await f.get('[data-test="visit-save"]').trigger('click');
    await flushPromises();
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ camera: 'cam-b', property_id: 1, kind: 'removed' });
    expect(w.find('[data-test="visit-form"]').exists()).toBe(false);
  });

  test('the server\'s hint is shown as sent under its checked-through line, and Log it opens the form with the choice picked', async () => {
    withFields({ fit_through: '2026-12-12T17:00:00', fit_note: NOTE, fit_hint: HINT });
    await pair(manualPairing(URL_, 'test-token'));
    properties = TWO;
    const w = await show();
    expect(w.get('[data-test="fit-note"]').text()).toBe(NOTE); // unchanged
    expect(w.get('[data-test="fit-hint-words"]').text()).toBe(HINT);
    // right under the note, in the same card (not above the sits)
    expect(w.get('[data-test="fit-note"]').element.nextElementSibling).toBe(w.get('[data-test="fit-hint"]').element);
    expect(w.find('[data-test="visit-form"]').exists()).toBe(false);
    await w.get('[data-test="fit-hint-log"]').trigger('click');
    await flushPromises();
    const f = w.get('[data-test="visit-form"]');
    expect(f.get('[data-test="visit-kind"] [aria-pressed="true"]').text()).toBe('Took the camera down');
    // Cancel is a way back; the menu then opens the form with nothing picked
    await f.get('[data-test="visit-cancel"]').trigger('click');
    await choose(w, 'log-visit');
    expect(w.get('[data-test="visit-form"]').find('[data-test="visit-kind"] [aria-pressed="true"]').exists()).toBe(false);
    // and Log it while the form is already open picks it there too
    await w.get('[data-test="fit-hint-log"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="visit-form"]').get('[data-test="visit-kind"] [aria-pressed="true"]').text()).toBe('Took the camera down');
  });

  test('a share key never sees the hint or Log it, whatever a server sends', async () => {
    withFields({ fit_through: '2026-12-12T17:00:00', fit_note: NOTE, fit_hint: HINT });
    await pair(manualPairing(URL_, 'chs_test-share-token'));
    const w = await show();
    expect(w.get('[data-test="fit-note"]').text()).toBe(NOTE);
    expect(w.find('[data-test="fit-hint"]').exists()).toBe(false);
    expect(w.text()).not.toContain('log it');
    await openMenu(w);
    expect(w.find('[data-test="log-visit"]').exists()).toBe(false);
  });

  test.each([[5], [''], ['   '], ['…'], [{}], [[]], [true], [0]])('a junk hint (%j) shows nothing, and the choice is still offered (the field is there)', async (junk) => {
    withFields({ fit_through: '2026-12-12T17:00:00', fit_note: NOTE, fit_hint: junk });
    await pair(manualPairing(URL_, 'test-token'));
    properties = TWO;
    const w = await show();
    expect(w.find('[data-test="fit-hint"]').exists()).toBe(false);
    expect(w.text()).not.toMatch(/undefined|\[object Object\]|\bnull\b|\btrue\b/);
    await choose(w, 'log-visit');
    expect(kindsOf(w.get('[data-test="visit-form"]'))).toContain('Took the camera down');
  });

  test('a hint with no checked-through line to sit under is not shown; a very long one is cut, never sideways', async () => {
    withFields({ fit_hint: HINT });
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show();
    expect(w.find('[data-test="fit-hint"]').exists()).toBe(false);
    w.unmount();
    withFields({ fit_through: '2026-12-12T17:00:00', fit_note: NOTE, fit_hint: 'Log it. '.repeat(200) });
    w = await show();
    const words = w.get('[data-test="fit-hint-words"]').text();
    expect(words.length).toBeLessThanOrEqual(300);
    expect(words).toMatch(/…$/);
  });

  test('the server turns the visit down: its own words are shown, the form stays open with what was entered', async () => {
    withFields({ fit_hint: null });
    await pair(manualPairing(URL_, 'test-token'));
    properties = TWO;
    const w = await show();
    await choose(w, 'log-visit');
    const f = w.get('[data-test="visit-form"]');
    await f.findAll('[data-test="visit-kind"] button').find((b) => b.text() === 'Took the camera down')!.trigger('click');
    await f.findAll('[data-test="visit-where-chips"] button').find((b) => b.text() === 'Ridge')!.trigger('click');
    refillRefuses = { status: 422, detail: 'That date is in the future, so the camera can’t have been taken down then. Check the year.' };
    await f.get('[data-test="visit-save"]').trigger('click');
    await flushPromises();
    expect(alerts.at(-1)?.header).toBe("Couldn't save the visit");
    expect(alerts.at(-1)?.message).toContain('That date is in the future, so the camera can’t have been taken down then. Check the year.');
    expect(w.find('[data-test="visit-form"]').exists()).toBe(true);
    expect(w.get('[data-test="visit-kind"] [aria-pressed="true"]').text()).toBe('Took the camera down');
    // junk in place of words: still a plain message, never "[object Object]"
    refillRefuses = { status: 422, detail: [{ loc: ['body', 'kind'], msg: 'String should match pattern' }] };
    await f.get('[data-test="visit-save"]').trigger('click');
    await flushPromises();
    expect(String(alerts.at(-1)?.message)).not.toMatch(/\[object Object\]|undefined/);
  });
});

test('last 4 weeks on the page: big recent count, season small, one plain note said once, numbered notes only for cards without a record, per-window reason', async () => {
  const saved = forecast.animals.deer_all;
  onTestFinished(() => { forecast.animals.deer_all = saved; });
  const at = (h: number) => ({ start: `${TOMORROW}T${String(h).padStart(2, '0')}:00:00`, end: `${TOMORROW}T${String(h + 2).padStart(2, '0')}:00:00` });
  forecast.animals.deer_all = { ...forecast.animals.deer_all, show_pct: false, pct_reason: 'not_reliable', windows: [
    { ...at(6), p: null, pct: null, ratio: 3, headline: 'record', record_hits: 14, record_sits: 28, record_period: 'recent', record_through: '2026-12-19', season_hits: 36, season_sits: 85, record_basis: 'Seen on 14 of the 28 days your cameras ran 6–8 AM in the 4 weeks through Dec 19.' },
    { ...at(16), p: null, pct: null, ratio: 2, headline: 'record', record_hits: 4, record_sits: 12, record_period: 'season', record_through: '2026-11-12', season_hits: 4, season_sits: 12, record_basis: 'Seen on 4 of the 12 past days your cameras ran 4–6 PM this season, through Nov 12.' },
    { ...at(10), p: null, pct: null, ratio: 1.5, headline: 'reason', record_hits: null, record_sits: null, record_period: null, record_reason: 'Only 2 past days with your cameras running 10 AM–12 PM this season: a record takes 3.', pct_reason: 'no_location' },
  ] } as any;
  await pair(manualPairing(URL_, 'test-token'));
  const w = await show();
  const cards = w.findAll('[data-test="win"]');
  expect(cards[0].get('[data-test="win-record"]').text()).toBe('14 of 28');
  expect(cards[0].get('[data-test="win-season"]').text()).toBe('36 of 85 this season');
  expect(cards[1].get('[data-test="win-caption"]').text()).toBe('days deer came this season');
  expect(cards[1].text()).not.toContain('4 weeks');
  expect(cards[2].get('[data-test="win-nodata"]').text()).toBe('Location needed');   // the sit's own pct_reason
  for (const c of cards) expect(c.text()).not.toContain('Not reliable yet');
  const note = w.get('[data-test="recent-note"]').text();
  expect(note).toContain('last 4 weeks, through Dec 19, not next week’s odds');
  expect(w.text().split('not next week’s odds')).toHaveLength(2);   // said once
  const nums = w.get('[data-test="record-notes"]').text();
  expect(nums).toContain('3. Only 2 past days');
  expect(nums).not.toContain('Seen on 14');
});

describe('what the cameras saw, as plain counts (a server that sends odds)', () => {
  const on = (k: number) => {
    const d = new Date();
    d.setDate(d.getDate() + k);
    return localIso(d).slice(0, 10);
  };
  const part = (a: string, b: string, hits: number, o = {}) => ({ start: `${on(1)}T${a}:00`, end: `${on(1)}T${b}:00`, hits, days: 18, pct: 39, low: 20, high: 55, basis: `Deer came on ${hits} of the 18 days.`, trend: 'steady', trend_basis: null, ...o });
  const facts = (o = {}) => ({
    odds: { morning: part('06:30', '08:30', 7), midday: part('08:30', '15:00', 4), evening: part('15:00', '17:00', 1) },
    odds_note: 'Mornings are clearly better right now.', odds_reason: null, odds_through: '2026-12-26',
    recent: [0, 1].map((k) => ({ date: on(-k), light_start: `${on(-k)}T06:25:00`, light_end: `${on(-k)}T17:05:00`, running: k ? [[0, 24]] : [], visits: k ? [{ ts: `${on(-k)}T07:00:00`, daylight: true }] : [] })),
    last_daylight: { ts: `${on(-1)}T07:00:00` },
    by_hour: [{ hour: 6, hits: 5, days: 20 }, { hour: 16, hits: 1, days: 20 }],
    days: [1, 2].map((k) => ({ date: on(k), light_start: `${on(k)}T06:25:00`, light_end: `${on(k)}T17:05:00`, temp_low: 31, temp_high: 40, sky: 'Cloudy', wind_mph: 5, wind_dir: 'NW', flag: null })),
    ...o,
  });
  const withFacts = async (fields: Record<string, unknown>, key: string, f: (w: Awaited<ReturnType<typeof show>>) => Promise<void> | void) => {
    const original = structuredClone(forecast.animals.deer_all);
    Object.assign(forecast.animals.deer_all, fields);
    try {
      await pair(manualPairing(URL_, key));
      await f(await show());
    } finally {
      forecast.animals.deer_all = original;
    }
  };

  test('a camera that is behind is named beside the counts, for the owner only; junk or an older server: no line', async () => {
    const NOTE = 'Creek’s newest photo is from Nov 9. Any photos it took since aren’t in yet, so these counts leave them out.';
    const line = '[data-test="behind-note"]';
    try {
      (forecast as any).behind_note = NOTE;
      await withFacts(facts(), 'test-token', (w) => expect(w.get(line).text()).toBe(NOTE));
      await withFacts(facts(), 'chs_test-share-token', (w) => expect(w.find(line).exists()).toBe(false));
      for (const junk of [null, 7, {}, ' ', undefined]) {
        (forecast as any).behind_note = junk;
        await withFacts(facts(), 'test-token', (w) => expect(w.find(line).exists()).toBe(false));
      }
    } finally {
      delete (forecast as any).behind_note;
    }
  });

  test('counts in place of the cards; the range only in an opened row; a chart line opens its day; a day opens its hours', async () => {
    await withFacts(facts(), 'test-token', async (w) => {
      expect(w.find('[data-test="win"]').exists()).toBe(false);
      expect(w.find('[data-test="week-grid"]').exists()).toBe(false);
      expect(w.findAll('[data-test="moving-num"]').map((x) => x.text())).toEqual(['39%7 of 18 mornings', '6%1 of 18 evenings']);
      expect(w.get('[data-test="moving-midday"]').text()).toBe('Midday: deer on 4 of 18 days');
      const card = () => w.get('[data-test="moving"]').text();
      expect(card()).not.toMatch(/20%|chance|odds|forecast/i);
      await w.get('[data-test="moving-row"]').trigger('click');
      expect(card()).toContain('It could be anywhere from 20% to 55% over the long run.');
      expect(w.get('[data-test="moving-row"]').attributes('aria-expanded')).toBe('true');
      expect(w.text()).toContain("check your state's regulations");
      expect(w.get('[data-test="times-summary"]').text()).toContain('No camera ran on 1 day.');
      expect(w.get('[data-test="last-daylight"]').text()).toContain('Last deer in daylight');
      pushed.length = 0;
      await w.findAll('[data-test="times-day"]')[1].trigger('click');
      expect(pushed).toEqual([`/forecast/season?day=${on(-1)}`]);
      // every day opens, to facts only: nothing predicted about the deer
      const rows = w.findAll('[data-test="week-row"]');
      expect(rows.map((x) => x.element.tagName)).toEqual(['BUTTON', 'BUTTON']);
      expect(rows[0].text()).toContain('31–40°F · cloudy · wind NW 5 mph');
      await rows[0].trigger('click');
      expect(w.find('[data-test="day-panel"]').exists()).toBe(false);
      expect(w.get('[data-test="day-facts"]').text()).not.toMatch(/%|chance|usual|best/i);
      expect(w.findAll('[data-test="day-hour"]').map((x) => x.text()).slice(0, 2)).toEqual(['6 AM5 of 20 days', '7 AMno camera']);
      await w.get('[data-test="day-next"]').trigger('click');
      expect(w.get('[data-test="day-next"]').attributes('disabled')).toBeDefined();
      expect(backs.length).toBe(1); // Android Back closes the day first
      await w.get('[data-test="day-close"]').trigger('click');
      await flushPromises();
      expect(w.find('[data-test="day-facts"]').exists()).toBe(false);
      expect(w.find('[data-test="week-ahead"]').exists()).toBe(true);
    });
  });

  test('By day or Best first: the switch only when the server ranks the days, numbers only in best first, remembered', async () => {
    const ranked = (...ranks: unknown[]) => facts({ days: (facts() as any).days.map((d: object, i: number) => ({ ...d, rank: ranks[i] })) });
    await withFacts(facts(), 'test-token', (w) => expect(w.find('[data-test="order-best"]').exists()).toBe(false));
    await withFacts(ranked(2, 1), 'test-token', async (w) => {
      const dates = () => w.findAll('[data-test="week-row"]').map((x) => x.attributes('data-date'));
      const byDay = dates();
      expect(w.get('[data-test="order-day"]').attributes('aria-pressed')).toBe('true');
      expect(w.find('[data-test="week-rank"]').exists() || w.find('[data-test="week-note"]').exists()).toBe(false);
      await w.get('[data-test="order-best"]').trigger('click');
      expect(dates()).toEqual([...byDay].reverse());
      expect(w.findAll('[data-test="week-rank"]').map((x) => x.text())).toEqual(['Number 1', 'Number 2']);
      expect(w.get('[data-test="week-note"]').text()).toBe('A rough guess from the temperature, the moon and time of year.');
      expect(w.get('[data-test="week-ahead"]').text()).not.toContain('%');
      await flushPromises();
      expect((await Preferences.get({ key: 'forecastDayOrder' })).value).toBe('best');
    });
    await withFacts(ranked(null, null), 'test-token', async (w) => {
      expect(w.get('[data-test="week-note"]').text()).toBe('No day stands out'); // still best first, as picked
      expect(w.find('[data-test="week-rank"]').exists()).toBe(false);
      await w.get('[data-test="order-day"]').trigger('click');
      expect(w.find('[data-test="week-note"]').exists()).toBe(false);
    });
  });

  test('when animals came is never saved on the phone: the saved forecast keeps the counts only', async () => {
    await withFacts(facts(), 'test-token', async (w) => {
      expect(w.find('[data-test="deer-times"]').exists()).toBe(true);
      const kept = JSON.stringify((await cachedForecast())!.forecast);
      expect(kept).toContain('"hits":7');
      expect(kept).not.toMatch(/recent"|last_daylight|visits"/);
    });
  });

  test('a share key without the season log: no chart and no last-daylight line, even if a server sent them', async () => {
    for (const o of [{ recent: [], last_daylight: null }, {}]) {
      await withFacts(facts(o), 'chs_test-share-token', (w) => {
        for (const t of ['deer-times', 'last-daylight']) expect(w.find(`[data-test="${t}"]`).exists()).toBe(false);
        expect(w.text()).not.toMatch(/no camera running|No camera ran/);
        expect(w.findAll('[data-test="moving-row"]')).toHaveLength(2);
        expect(w.findAll('[data-test="week-row"]')).toHaveLength(2);
      });
    }
  });

  test('no counts yet: the reason, and the days still show; no odds at all: the cards as before', async () => {
    await withFacts(facts({ odds: { morning: null, midday: null, evening: null }, odds_note: null, odds_reason: 'No count yet: 5 days so far.' }), 'test-token', (w) => {
      expect(w.get('[data-test="moving-reason"]').text()).toBe('No count yet: 5 days so far.');
      expect(w.findAll('[data-test="week-row"]')).toHaveLength(2);
    });
    await withFacts({}, 'test-token', (w) => {
      expect(w.find('[data-test="win"]').exists()).toBe(true);
      expect(w.find('[data-test="moving"]').exists()).toBe(false);
    });
  });
});

test('a key the owner left the forecast off: said plainly, the server is not asked, the Season log one tap away; it loads once turned on', async () => {
  shareScopes = ['activity', 'gallery'];
  await pair(manualPairing(URL_, 'chs_x'));
  const asked = forecastAsked;
  const w = await show();
  expect(w.find('[data-test="no-forecast"]').text()).toContain('No forecast with this key');
  expect(w.find('[data-test="no-forecast"]').text()).toContain('Season log');
  expect(w.find('[data-test="forecast-error"]').exists()).toBe(false);
  expect(w.text()).not.toContain('Pair again');
  expect(forecastAsked).toBe(asked);
  forecastServer.pairing = { ...forecastServer.pairing!, scopes: ['forecast', 'activity'] };
  await flushPromises();
  expect(w.find('[data-test="no-forecast"]').exists()).toBe(false);
  expect(forecastAsked).toBe(asked + 1);
});

test('newer servers: Cameras and accuracy in the menu, the day chance, a recent change said, and the camera events in the form', async () => {
  const f = forecast as any;
  const day = { pct: 56, low: 45, high: 66, hits: 10, days: 21, check: null };
  Object.assign(f, { setup_changed: { date: '2026-12-20', kind: 'moved', text: 'A camera was moved on Dec 20.' } });
  Object.assign(f.animals.deer_all, { odds: { morning: null, midday: null, evening: null }, day_chance: { daylight: day, all_day: null } });
  properties = { status: 200, body: [{ property_id: 1, name: 'Home', cameras: [{ camera: 'c1', name: 'Creek' }] }] };
  try {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show();
    expect(w.get('[data-test="setup-changed"]').text()).toBe('A camera was moved on Dec 20.');
    expect(w.get('[data-test="day-chance"]').text()).toContain('56%');
    await choose(w, 'log-visit');
    expect(w.get('[data-test="visit-kind"]').text()).toContain('Found it stopped');
    await choose(w, 'check-row');
    expect(pushed.at(-1)).toBe('/forecast/check');
  } finally {
    delete f.setup_changed;
    delete f.animals.deer_all.odds;
    delete f.animals.deer_all.day_chance;
  }
});
