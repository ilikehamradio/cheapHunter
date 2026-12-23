// The Season log screen and its photo viewer, with a fake server: the admin, a share key with the photos scope, one
// without it, and one with the forecast only. Ionic's page plumbing is stubbed; the keys and data are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[], back: [] as (() => void)[], enter: [] as (() => unknown)[] }));
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }));
vi.mock('@ionic/vue', () => {
  const pass = (name: string) => defineComponent({ name, setup: (_, { slots }) => () => h('div', { class: name }, slots.default?.()) });
  return {
    onIonViewWillEnter: (f: () => void) => (nav.enter.push(f), onMounted(f)),
    onIonViewDidLeave: () => {},
    useIonRouter: () => ({ push: (p: string) => nav.pushed.push(p), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
    useBackButton: (_p: number, f: () => void) => {
      nav.back.push(f);
      return { unregister: () => nav.back.splice(nav.back.indexOf(f), 1) };
    },
    IonRefresher: pass('ion-refresher'),
    IonRefresherContent: pass('ion-refresher-content'),
    alertController: { create: vi.fn(async () => ({ present: async () => {}, onDidDismiss: async () => ({ role: 'cancel' }) })) },
    toastController: { create: vi.fn() },
    actionSheetController: { create: vi.fn() },
  };
});
const web = vi.hoisted(() => ({ needsApp: false }));
vi.mock('../../src/lib/serverPhotos', async (orig) => ({ ...((await orig()) as any), photosNeedApp: () => web.needsApp }));
vi.mock('vue-router', () => ({ useRoute: () => route }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { kvKeys } from '../../src/lib/db';
import { forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import { DAY_PAGE as PAGE, PHOTOS_NOTICE } from '../../src/lib/serverPhotos';
import ForecastPage from '../../src/views/ForecastPage.vue';
import ForecastSeasonPage from '../../src/views/ForecastSeasonPage.vue';

const URL_ = 'https://forecast.example.com';
const KEYS: Record<string, any> = {
  'test-token': { role: 'admin' },
  'chs_photos': { role: 'share', scopes: ['activity', 'forecast', 'photos'], properties: null, cameras: null },
  'chs_text': { role: 'share', scopes: ['activity', 'forecast'], properties: null, cameras: null },
  'chs_forecast': { role: 'share', scopes: ['forecast'], properties: null, cameras: null },
};
/** A made-up season: Nov 14 has a buck, a doe and a turkey; Nov 15 a big day of doe visits (paging). */
const big = Array.from({ length: PAGE + 6 }, (_, i) => [`2026-11-15T${String(6 + Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}:00`, `2026-11-15T${String(6 + Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}:00`, 1, 'cam-a', 100 + i, 0.9, 'model', 40]);
const LOG: Record<string, any[]> = {
  buck: [['2026-11-14T06:40:00', '2026-11-14T06:52:00', 1, 'cam-a', 11, 0.91, 'model', 40]],
  doe: [['2026-11-14T17:10:00', '2026-11-14T17:10:00', 3, 'cam-a', 12, 0.5, 'checked', 41], ...big],
  turkey: [['2026-11-14T09:00:00', '2026-11-14T09:30:00', 4, 'cam-b', 13, 0.35, 'model', 45]],
};
/** What the server sends each key: photo ids only with photos, and never one with a person (13 here, for guests). */
function seasonFor(who: any) {
  const ids = who.role === 'admin' ? (id: number) => id : who.scopes.includes('photos') ? (id: number) => (id === 13 ? null : id) : () => null;
  const log = Object.fromEntries(Object.entries(LOG).map(([g, vs]) => [g, vs.map((v) => [v[0], v[1], v[2], v[3], ids(v[4]), v[5], v[6], v[7]])]));
  return {
    tz: 'UTC',
    cameras: [{ camera: 'cam-a', name: 'Water hole' }, { camera: 'cam-b', name: 'Ridge' }],
    groups: ['deer_all', 'doe', 'buck', 'turkey'],
    names: { deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey' },
    log: { deer_all: [...log.buck, ...log.doe], ...log },
  };
}
let calls: { url: string; init: any }[] = [];
let offline = false;
const made: string[] = [];
const revoked: string[] = [];

beforeEach(async () => {
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  calls = [];
  offline = false;
  web.needsApp = false;
  // every card is "near the screen" at once (happy-dom has no layout)
  (globalThis as any).IntersectionObserver = class {
    constructor(private cb: (es: any[]) => void) {}
    observe(el: Element) {
      queueMicrotask(() => this.cb([{ isIntersecting: true, target: el }]));
    }
    disconnect() {}
    unobserve() {}
  };
  made.length = revoked.length = 0;
  nav.pushed.length = 0;
  nav.back.length = 0;
  route.query = {};
  let n = 0;
  (URL as any).createObjectURL = vi.fn(() => {
    const u = `blob:test/${++n}`;
    made.push(u);
    return u;
  });
  (URL as any).revokeObjectURL = vi.fn((u: string) => revoked.push(u));
  (globalThis as any).fetch = vi.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    calls.push({ url, init });
    const res = (status: number, body: any, headers: Record<string, string> = {}) => ({
      ok: status < 400,
      status,
      headers: new Headers({ 'content-type': body === 'img' ? 'image/jpeg' : 'application/json', ...headers }),
      json: async () => body,
      blob: async () => new Blob([new Uint8Array([0xff, 0xd8])], { type: 'image/jpeg' }),
    });
    if (u.pathname === '/api/v1/health') return res(200, { ok: true, api_version: 1 });
    const who = KEYS[(init.headers?.Authorization ?? '').replace('Bearer ', '')];
    if (offline && u.pathname !== '/api/v1/whoami') throw new TypeError('Failed to fetch');
    if (!who) return res(401, { detail: 'invalid or revoked token' });
    if (u.pathname === '/api/v1/whoami') return offline ? Promise.reject(new TypeError('Failed to fetch')) : res(200, who);
    if (u.pathname === '/api/v1/properties') return res(200, []);
    if (u.pathname === '/api/v1/forecast') return res(200, { status: 'ok', hours: [], animals: {} });
    if (u.pathname === '/web/api/season') return res(200, seasonFor(who));
    if (u.pathname.startsWith('/web/api/photos/')) {
      if (who.role !== 'admin' && !who.scopes.includes('photos')) return res(403, { detail: "this share key doesn't include 'photos'" });
      return res(200, 'img', who.role === 'admin' ? { 'cache-control': 'private, max-age=86400' } : { 'cache-control': 'no-store' });
    }
    return res(404, {});
  });
});

const mounted: { unmount: () => void }[] = [];
afterEach(() => mounted.splice(0).forEach((w) => w.unmount()));
async function show(c: any) {
  const w = mount(c, { attachTo: document.body });
  mounted.push(w);
  for (let i = 0; i < 6; i++) await flushPromises();
  return w;
}
const chips = (w: any) => w.findAll('[data-test="pills"] button.chip');
const chip = (w: any, label: string) => w.findAll('button.chip').find((b: any) => b.text() === label);
const photoCalls = () => calls.filter((c) => c.url.includes('/web/api/photos/'));

describe('admin', () => {
  test('the latest day, "All" first and picked, one pill per animal, the heading, and photos', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    // latest day first: Nov 15 (30 doe visits)
    expect(w.find('[data-test="caption"]').text()).toBe(`Photos from Sun, Nov 15 · ${PAGE + 6} visits, all animals`);
    await chip(w, 'Sat, Nov 14 · 3').trigger('click');
    await flushPromises();
    const labels = chips(w).map((b: any) => b.text());
    expect(labels).toEqual(['All 3', 'Doe 1', 'Buck 1', 'Turkey 1']);
    expect(chips(w)[0].classes()).toContain('active');
    expect(w.find('[data-test="pills"]').text()).toContain('Animals spotted:');
    expect(w.find('[data-test="caption"]').text()).toBe('Photos from Sat, Nov 14 · 3 visits, all animals');
    const shots = w.findAll('[data-test="shot"]');
    expect(shots).toHaveLength(3);
    // oldest first, each named with All; the badge says model guess unless checked
    expect(shots[0].text()).toContain('Buck · 6:40 am–6:52 am');
    expect(shots[0].text()).toContain('model guess 91%');
    expect(shots[1].text()).toContain('model guess 35%');
    expect(shots[2].text()).toContain('checked');
    expect(shots[1].text()).toContain('Ridge');
    await flushPromises();
    expect(w.findAll('[data-test="shot"] img')).toHaveLength(3);
    expect(w.find('[data-test="photos-notice"]').exists()).toBe(false);
  });

  test('one animal: its pill lit, the heading names it, cards not named', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await chip(w, 'Sat, Nov 14 · 3').trigger('click');
    await flushPromises();
    await chip(w, 'Turkey 1').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="caption"]').text()).toBe('Photos from Sat, Nov 14 · Turkey · 1 visit');
    expect(chip(w, 'All 3').classes()).not.toContain('active');
    expect(w.findAll('[data-test="shot"]')).toHaveLength(1);
    expect(w.find('[data-test="shot"]').text()).not.toContain('Turkey ·');
  });

  test('big days page: thumbnails only for the cards shown, more on "Show more"', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.findAll('[data-test="shot"]')).toHaveLength(PAGE);
    await flushPromises();
    expect(photoCalls().length).toBe(PAGE);
    expect(w.find('[data-test="more"]').text()).toContain('Show 6 more (6 left)');
    await w.find('[data-test="more"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.findAll('[data-test="shot"]')).toHaveLength(PAGE + 6);
    expect(photoCalls().length).toBe(PAGE + 6);
    expect(w.find('[data-test="more"]').exists()).toBe(false);
  });

  test('switching days revokes the old thumbnails; leaving revokes the rest', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const first = [...made];
    expect(first.length).toBe(PAGE);
    await chip(w, 'Sat, Nov 14 · 3').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    for (const u of first) expect(revoked).toContain(u);
    w.unmount();
    mounted.length = 0;
    for (const u of made) expect(revoked).toContain(u);
  });

  test('tap a photo: the viewer shows the full photo, swipes between that day\'s photos, closes with Back', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await chip(w, 'Sat, Nov 14 · 3').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.findAll('[data-test="shot"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    const v = document.querySelector('[data-test="viewer"]')!;
    expect(v).toBeTruthy();
    expect(v.textContent).toContain('1 / 3');
    expect(calls.some((c) => c.url.endsWith('/web/api/photos/11'))).toBe(true);
    expect(document.querySelector('[data-test="viewer-img"]')).toBeTruthy();
    // no save or share button in the viewer
    expect(v.textContent).not.toMatch(/Save|Share|Download/);
    (document.querySelector('[data-test="viewer-next"]') as HTMLElement).click();
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')!.textContent).toContain('2 / 3');
    // a swipe left goes on to the next
    const stage = document.querySelector('[data-test="viewer"] .stage') as HTMLElement;
    const pe = (type: string, x: number) => stage.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { pointerId: 1, clientX: x, clientY: 100 }));
    pe('pointerdown', 300);
    pe('pointermove', 150);
    pe('pointerup', 150);
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')!.textContent).toContain('3 / 3');
    expect(nav.back.length).toBe(1);
    nav.back[0]();
    for (let i = 0; i < 2; i++) await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')).toBeNull();
    // every full photo the viewer fetched is revoked
    const full = made.filter((_, i) => i >= PAGE + 3);
    for (const u of full) expect(revoked).toContain(u);
  });

  test('every photo request carries the key in the header, never in the address', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    await show(ForecastSeasonPage);
    expect(photoCalls().length).toBeGreaterThan(0);
    for (const c of calls) expect(c.url).not.toContain('test-token');
    for (const c of photoCalls()) expect(c.init.headers.Authorization).toBe('Bearer test-token');
  });
});

describe('share key with the photos scope', () => {
  test("photos it may open, the server's notice, no caching, no save button, and a person photo's visit as text", async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="photos-notice"]').text()).toBe(PHOTOS_NOTICE);
    await chip(w, 'Sat, Nov 14 · 3').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-test="caption"]').text()).toBe('Photos from Sat, Nov 14 · 3 visits, all animals');
    expect(w.findAll('[data-test="shot"]')).toHaveLength(2);
    expect(w.findAll('[data-test="shot-text"]')).toHaveLength(1); // the turkey's photo had a person: no id from the server
    for (const c of photoCalls()) {
      expect(c.init.cache).toBe('no-store');
      expect(c.url).not.toContain('chs_photos');
    }
    expect(w.text()).not.toMatch(/Save to phone|Download/);
    expect(await kvKeys('')).not.toContainEqual(expect.stringMatching(/photo|season/));
  });

  test('the viewer only goes through photos the server gave an id', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const w = await show(ForecastSeasonPage);
    await chip(w, 'Sat, Nov 14 · 3').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.findAll('[data-test="shot"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')!.textContent).toContain('1 / 2');
    expect(calls.some((c) => c.url.includes('/photos/13'))).toBe(false);
  });
});

describe('share key without photos', () => {
  test('the visits as text, the note, and not one photo request', async () => {
    await pair(manualPairing(URL_, 'chs_text'));
    const w = await show(ForecastSeasonPage);
    await chip(w, 'Sat, Nov 14 · 3').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(chips(w)[0].text()).toBe('All 3');
    expect(w.find('[data-test="caption"]').text()).toBe('Visits on Sat, Nov 14 · 3 visits, all animals');
    expect(w.find('[data-test="caption-note"]').text()).toBe('Photos aren’t shared with this key.');
    expect(w.findAll('[data-test="shot"]')).toHaveLength(0);
    expect(w.findAll('[data-test="shot-text"]')).toHaveLength(3);
    expect(photoCalls()).toHaveLength(0);
    expect(w.find('[data-test="photos-notice"]').exists()).toBe(false);
  });

  test('the forecast screen offers the Season log as text only', async () => {
    await pair(manualPairing(URL_, 'chs_text'));
    const w = await show(ForecastPage);
    expect(w.find('[data-test="season-row"]').text()).toContain('text only (no photos)');
  });

  test('a forecast-only key gets no Season log at all', async () => {
    await pair(manualPairing(URL_, 'chs_forecast'));
    const f = await show(ForecastPage);
    expect(f.find('[data-test="season-row"]').exists()).toBe(false);
    const w = await show(ForecastSeasonPage);
    expect(w.text()).toContain('forecast only');
    expect(calls.some((c) => c.url.includes('/web/api/'))).toBe(false);
  });
});

describe('offline', () => {
  test('says photos need a connection and points to the saved forecast; nothing else breaks', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    offline = true;
    const w = await show(ForecastSeasonPage);
    const e = w.find('[data-test="season-error"]');
    expect(e.text()).toContain('need a connection to your server');
    expect(e.text()).toContain('saved forecast');
    const btn = w.findAll('button').find((b: any) => b.text() === 'Saved forecast')!;
    await btn.trigger('click');
    expect(nav.pushed).toContain('/forecast');
    // back online: Try again loads it
    offline = false;
    await w.findAll('button').find((b: any) => b.text() === 'Try again')!.trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-test="season-error"]').exists()).toBe(false);
    expect(w.find('[data-test="caption"]').exists()).toBe(true);
  });

  test('a thumbnail that fails for lack of signal says No connection', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => {
      if (url.includes('/web/api/photos/')) throw new TypeError('Failed to fetch');
      return real(url, init);
    });
    const w = await show(ForecastSeasonPage);
    await flushPromises();
    expect(w.find('[data-test="shot"]').text()).toContain('No connection');
  });
});

describe('web build (another site than the server)', () => {
  test('no photo boxes or photo requests: photos are Android-app only, and the note says where to see them', async () => {
    web.needsApp = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.findAll('[data-test="shot"]')).toHaveLength(0);
    expect(w.find('[data-test="caption"]').text()).toMatch(/^Visits on /);
    expect(w.find('[data-test="caption-note"]').text()).toBe('Photos show in the Android app, not in the web app. On an iPhone, open your server’s web page in Safari to see them.');
    expect(photoCalls()).toHaveLength(0);
  });
  test("a key without photos keeps its own note in the web build", async () => {
    web.needsApp = true;
    await pair(manualPairing(URL_, 'chs_text'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="caption-note"]').text()).toBe('Photos aren’t shared with this key.');
  });
});

describe('coming back to the screen', () => {
  test("another key paired meanwhile, now offline: the old key's visits aren't shown", async () => {
    await pair(manualPairing(URL_, 'chs_text'));
    const w = await show(ForecastSeasonPage);
    expect(w.findAll('[data-test="shot-text"]').length).toBeGreaterThan(0);
    await pair(manualPairing(URL_, 'test-token'));
    offline = true;
    await nav.enter[nav.enter.length - 1]();
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.findAll('[data-test="shot-text"]')).toHaveLength(0);
    expect(w.find('[data-test="caption"]').exists()).toBe(false);
    expect(w.find('[data-test="season-error"]').text()).toContain('need a connection');
  });
});
