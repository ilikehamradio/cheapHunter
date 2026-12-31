// The Season log screen and its photo viewer, with a fake server: the admin, a share key with the photos scope, one
// without it, and one with the forecast only. Ionic's page plumbing is stubbed; the keys and data are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[], back: [] as (() => void)[], enter: [] as (() => unknown)[] }));
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }));
/** The IntersectionObservers made; scroll(): each list's end comes into sight once. */
const io = vi.hoisted(() => ({ all: [] as any[] }));
const scrollToEnd = () => io.all.forEach((o) => o.els.size && o.cb([...o.els].map((target: Element) => ({ isIntersecting: true, target }))));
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
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.overlay?.(), slots.default?.()]) }),
}));

import { kvKeys } from '../../src/lib/db';
import { forecastPick, forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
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
    first: data.first,
    last: data.last,
    season_start: data.seasonStart,
    days: data.days,
    people: who.role === 'admin' ? data.people : [],
    properties: [{ property_id: 1, name: 'North lot' }],
    cameras: [{ camera: 'cam-a', name: 'Water hole', property_id: 1 }, { camera: 'cam-b', name: 'Ridge', property_id: 1 }, ...data.more],
    groups: ['deer_all', 'doe', 'buck', 'turkey'],
    names: { deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey' },
    log: { deer_all: data.deerAll ?? [...log.buck, ...log.doe], ...log },
  };
}
/** Camera hours per day: Nov 10–16 covered; before that, no photos for 3 days or more (striped). */
const DAYS: Record<string, number[]> = Object.fromEntries(
  Array.from({ length: 30 }, (_, i) => {
    const d = `2026-11-${String(i + 1).padStart(2, '0')}`;
    return [d, [i + 1 >= 10 && i + 1 <= 16 ? 24 : 0, 50, 30]];
  }),
);
const data = { first: '2026-11-10' as string | null, last: '2026-11-16' as string | null, seasonStart: null as string | null, days: DAYS as Record<string, number[]>, deerAll: null as any[] | null, people: [] as string[], more: [] as any[] };
let calls: { url: string; init: any }[] = [];
let offline = false;
const made: string[] = [];
const revoked: string[] = [];

beforeEach(async () => {
  // "today" is Mon, Nov 16, 2026 (the server's zone is UTC here): no visits today, so the latest day, Nov 15, opens
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-16T15:00:00Z'));
  data.first = '2026-11-10';
  data.last = '2026-11-16';
  data.days = DAYS;
  data.deerAll = null;
  data.people = [];
  data.more = [];
  await Preferences.clear();
  forecastServer.loaded = false;
  forecastServer.pairing = null;
  forecastServer.blocked = null;
  resetLaunchStateForTests();
  calls = [];
  offline = false;
  web.needsApp = false;
  // every card is "near the screen" at once (happy-dom has no layout); the end of a list (its "Show more") isn't, so
  // a list shows its first page until a test scrolls (io.scroll)
  io.all.length = 0;
  (globalThis as any).IntersectionObserver = class {
    constructor(public cb: (es: any[]) => void) {
      io.all.push(this as any);
    }
    els = new Set<Element>();
    observe(el: Element) {
      if ((el as HTMLElement).classList?.contains('more')) return void this.els.add(el);
      queueMicrotask(() => this.cb([{ isIntersecting: true, target: el }]));
    }
    disconnect() {}
    unobserve(el: Element) {
      this.els.delete(el);
    }
  };
  made.length = revoked.length = 0;
  nav.pushed.length = 0;
  nav.back.length = 0;
  route.query = { view: 'calendar' };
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
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount());
  vi.useRealTimers();
});
async function show(c: any) {
  const w = mount(c, { attachTo: document.body });
  mounted.push(w);
  for (let i = 0; i < 6; i++) await flushPromises();
  return w;
}
const chips = (w: any) => w.findAll('[data-test="pills"] button.chip');
const chip = (w: any, label: string) => w.findAll('button.chip').find((b: any) => b.text() === label);
/** Tap a day on the calendar. */
async function tapDay(w: any, d: string) {
  await w.find(`[data-test="calendar"] [data-d="${d}"]`).trigger('click');
  for (let i = 0; i < 4; i++) await flushPromises();
}
const photoCalls = () => calls.filter((c) => c.url.includes('/web/api/photos/'));

describe('admin', () => {
  test('the latest day, "All" first and picked, one pill per animal, the heading, and photos', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    // this month; today (Nov 16) has no visits, so the latest day with photos opens, and the panel says so
    expect(w.find('[data-test="season-title"]').text()).toBe('Photos by day');
    expect(w.find('[data-test="cal-head"]').text()).toBe('Tap a day to see its photos');
    expect((w.find('[data-test="pick-month"]').element as HTMLSelectElement).value).toBe(String(2026 * 12 + 10));
    expect((w.find('[data-test="pick-year"]').element as HTMLSelectElement).value).toBe('2026');
    expect(w.find('[data-test="this-month"]').text()).toBe('This month');
    expect(w.find('[data-test="day-title"]').text()).toBe('Photos from Sun, Nov 15');
    expect(w.find('[data-test="caption"]').text()).toBe(`${PAGE + 6} deer visits`);
    expect(w.find('[data-test="caption-note"]').text()).toBe('Picked to start: the latest day in November with photos. Tap any day on the calendar to see its photos.');
    expect(w.find('[data-d="2026-11-15"]').attributes('aria-selected')).toBe('true');
    await tapDay(w, '2026-11-14');
    await flushPromises();
    const labels = chips(w).map((b: any) => b.text());
    expect(labels).toEqual([`All ${PAGE + 9}`, `Deer (All) ${PAGE + 8}`, `Doe ${PAGE + 7}`, 'Buck 1', 'Turkey 1']); // the whole month's, not the day's
    expect(chips(w)[0].classes()).toContain('active');
    expect(w.find('[data-test="pills"]').text()).toContain('Animals spotted:');
    expect(w.find('[data-test="day-title"]').text()).toBe('Photos from Sat, Nov 14');
    expect(w.find('[data-test="caption"]').text()).toBe('2 deer visits · 1 other animal visit');
    expect(w.find('[data-test="caption-note"]').exists()).toBe(false); // tapped: no "picked to start" note
    expect(w.find('[data-d="2026-11-14"]').attributes('aria-selected')).toBe('true');
    expect(w.find('[data-d="2026-11-15"]').attributes('aria-selected')).toBe('false');
    const shots = w.findAll('[data-test="shot"]');
    expect(shots).toHaveLength(3);
    // oldest first, each named with All; the badge says how sure in words (the web page's), or Checked by you; the
    // percent is only in the screen-reader label and the hover title, never the badge's text
    expect(shots[0].text()).toContain('Buck · 6:40 AM–6:52 AM');
    const badges = w.findAll('[data-test="shot"] [data-test="badge"]');
    expect(badges.map((b) => b.text())).toEqual(['Very likely buck', 'Maybe turkey', 'Checked by you']);
    expect(badges[0].attributes('title')).toBe('The computer’s guess: 91% sure');
    expect(badges[2].attributes('title')).toBeUndefined();
    // the screen-reader label starts with the words on the card, in their order (voice control: "tap Very likely buck")
    expect(shots[0].attributes('aria-label')).toMatch(/^Very likely buck, Buck · 6:40 AM–6:52 AM, /);
    expect(shots[0].attributes('aria-label')).toContain('(The computer’s guess: 91% sure), open the photo');
    expect(shots[2].attributes('aria-label')).toMatch(/^Checked by you, Doe · /);
    expect(shots[2].attributes('aria-label')).not.toContain('guess');
    for (const s of shots) expect(s.text()).not.toMatch(/%|AI guess|Confirmed/);
    expect(shots[1].text()).toContain('Ridge');
    await flushPromises();
    expect(w.findAll('[data-test="shot"] img')).toHaveLength(3);
    expect(w.find('[data-test="photos-notice"]').exists()).toBe(false);
  });

  test('one animal: its pill lit, the heading names it, cards not named', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await flushPromises();
    await chip(w, 'Turkey 1').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="caption"]').text()).toBe('Turkey · 1 visit');
    expect(chip(w, `All ${PAGE + 9}`).classes()).not.toContain('active');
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

  test('switching days keeps the thumbnails (back to a day: no new fetch, no flicker); leaving revokes them all', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const first = [...made];
    expect(first.length).toBe(PAGE);
    await tapDay(w, '2026-11-14');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(revoked).toEqual([]);
    const n = photoCalls().length;
    await tapDay(w, '2026-11-15');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(photoCalls().length).toBe(n); // shown at once from memory
    expect(w.findAll('[data-test="shot"] img').length).toBe(PAGE);
    w.unmount();
    mounted.length = 0;
    for (const u of made) expect(revoked).toContain(u);
  });

  test('other cameras start the photos over', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const first = [...made];
    const s = w.find('[data-test="pick-cameras"]');
    (s.element as HTMLSelectElement).value = 'c:cam-b';
    await s.trigger('change');
    for (let i = 0; i < 4; i++) await flushPromises();
    for (const u of first) expect(revoked).toContain(u);
  });

  test('Pick cameras…: a mix asks the server for exactly those, names them, and one tap goes back to all', async () => {
    data.more = [{ camera: 'cam-c', name: 'Creek', property_id: 1 }];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const s = w.find('[data-test="pick-cameras"]');
    await s.setValue('mix');
    expect(w.find('[data-test="camera-mix"]').exists()).toBe(true);
    await w.find('[data-test="mix-cancel"]').trigger('click');
    expect((s.element as HTMLSelectElement).value).toBe('all');
    await s.setValue('mix');
    expect(w.findAll('[data-test="camera-mix"] input').every((i) => !(i.element as HTMLInputElement).checked)).toBe(true); // from everything: none checked yet
    await w.find('[data-test="mix-c-cam-a"]').setValue(true);
    await w.find('[data-test="mix-c-cam-c"]').setValue(true);
    calls = [];
    await w.find('[data-test="camera-mix"]').trigger('submit');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(calls.some((c) => /\/season\?cameras=cam-a%2Ccam-c$/.test(c.url))).toBe(true);
    expect(w.find('[data-test="cams-note"]').text()).toContain('Showing 2 cameras only.');
    expect(forecastPick.mix).toEqual({ cameras: ['cam-a', 'cam-c'] });
    await w.find('[data-test="all-cameras"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(forecastPick.mix).toBeUndefined();
  });

  test('days someone was at a camera are marked on the calendar and said on the day; without any, no key for it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    let w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="legend-people"]').exists()).toBe(false);
    data.people = ['2026-11-15T10:05:00'];
    w = await show(ForecastSeasonPage);
    expect(w.findAll('[data-test="cal-people"]')).toHaveLength(1);
    expect(w.find('[data-d="2026-11-15"]').attributes('aria-label')).toContain('someone was at a camera');
    expect(w.find('[data-test="legend-people"]').exists()).toBe(true);
    expect(w.find('[data-test="day-people"]').text()).toBe('Someone was at a camera: 10:05 AM');
    expect(w.find('[data-test="day-ran"]').text()).toContain('Camera likely on all day');
  });

  test('tap a photo: the viewer shows the full photo, swipes between that day\'s photos, closes with Back', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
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

describe('a buck and a doe that came together', () => {
  test('one card, "Buck + Doe", with the "All deer" photo: All = the calendar square = the heading; the pills count each kind', async () => {
    // Nov 14 06:40 the buck, and a doe at 06:45 at the same camera: one "All deer" visit (photo 21) on the server
    const doe = ['2026-11-14T06:45:00', '2026-11-14T06:50:00', 1, 'cam-a', 22, 0.8, 'model', 40];
    LOG.doe.push(doe);
    data.deerAll = [['2026-11-14T06:40:00', '2026-11-14T06:52:00', 2, 'cam-a', 21, 0.9, 'model', 40], LOG.doe[0], ...LOG.doe.slice(1, -1)];
    try {
      await pair(manualPairing(URL_, 'test-token'));
      const w = await show(ForecastSeasonPage);
      await tapDay(w, '2026-11-14');
      await flushPromises();
      expect(chips(w).map((b: any) => b.text())).toEqual([`All ${PAGE + 9}`, `Deer (All) ${PAGE + 8}`, `Doe ${PAGE + 8}`, 'Buck 1', 'Turkey 1']);
      expect(w.find('[data-test="caption"]').text()).toBe('2 deer visits · 1 other animal visit');
      expect(w.find('[data-d="2026-11-14"]').text()).toContain('3');
      const shots = w.findAll('[data-test="shot"]');
      expect(shots).toHaveLength(3);
      expect(shots[0].text()).toContain('Buck + Doe · 6:40 AM–6:52 AM · 2 deer at once');
      expect(shots[0].find('[data-test="badge"]').text()).toBe('Very likely deer');
      expect(photoCalls().some((c) => c.url.includes('/photos/21/'))).toBe(true);
      expect(photoCalls().some((c) => c.url.includes('/photos/11/') || c.url.includes('/photos/22/'))).toBe(false);
      await chips(w)[1].trigger('click');
      await flushPromises();
      expect(w.get('[data-test="caption"]').text()).toBe('Deer (All) · 2 visits');
      expect(w.findAll('[data-test="shot"]')).toHaveLength(2);
      expect(w.get('[data-test="shot"]').text()).toContain('Buck + Doe');
      expect(w.get('[data-d="2026-11-14"]').text()).toContain('2');
      // the Doe pill: each doe visit on its own, the one with the buck too
      await chips(w)[2].trigger('click');
      await flushPromises();
      expect(w.find('[data-test="caption"]').text()).toBe('Doe · 2 visits');
      expect(w.findAll('[data-test="shot"]')).toHaveLength(2);
      w.unmount();
    } finally {
      LOG.doe.pop();
    }
  });
});

describe('share key with the photos scope', () => {
  test("photos it may open, the server's notice, no caching, no save button, and a person photo's visit as text", async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="photos-notice"]').text()).toBe(PHOTOS_NOTICE);
    await tapDay(w, '2026-11-14');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-test="caption"]').text()).toBe('2 deer visits · 1 other animal visit');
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
    await tapDay(w, '2026-11-14');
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
    await tapDay(w, '2026-11-14');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(chips(w)[0].text()).toBe(`All ${PAGE + 9}`);
    expect(w.find('[data-test="day-title"]').text()).toBe('Visits on Sat, Nov 14');
    expect(w.find('[data-test="cal-head"]').text()).toBe('Tap a day to see its visits');
    expect(w.find('[data-d="2026-11-14"] .phm').exists()).toBe(false); // no camera marks without photos
    expect(w.find('[data-test="caption"]').text()).toBe('2 deer visits · 1 other animal visit');
    expect(w.find('[data-test="caption-note"]').text()).toBe('Photos aren’t shared with this key.');
    expect(w.findAll('[data-test="shot"]')).toHaveLength(0);
    expect(w.findAll('[data-test="shot-text"]')).toHaveLength(3);
    // text-only cards: the same words; the percent is read out (hidden text), not shown
    const tb = w.findAll('[data-test="shot-text"] [data-test="badge"]');
    expect(tb[0].text()).toBe('Very likely buck. The computer’s guess: 91% sure');
    expect(tb[0].find('.sr-only').text()).toBe('. The computer’s guess: 91% sure');
    expect(tb[2].text()).toBe('Checked by you');
    expect(photoCalls()).toHaveLength(0);
    expect(w.find('[data-test="photos-notice"]').exists()).toBe(false);
  });

  test('the forecast screen offers the Season log as text only', async () => {
    await pair(manualPairing(URL_, 'chs_text'));
    const w = await show(ForecastPage);
    await w.get('[data-test="menu-button"]').trigger('click');
    expect(w.find('[data-test="season-row"]').text()).toContain('text only (no photos)');
  });

  test('a forecast-only key gets no Season log at all', async () => {
    await pair(manualPairing(URL_, 'chs_forecast'));
    const f = await show(ForecastPage);
    await f.get('[data-test="menu-button"]').trigger('click');
    expect(f.find('[data-test="season-row"]').exists()).toBe(false);
    const w = await show(ForecastSeasonPage);
    expect(w.text()).toContain("doesn't include the season log");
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
    expect(w.find('[data-test="day-title"]').text()).toMatch(/^Visits on /);
    expect(w.find('[data-test="caption-note"]').text()).toContain('Photos show in the Android app, not in the web app. On an iPhone, open your server’s web page in Safari to see them.');
    expect(photoCalls()).toHaveLength(0);
  });
  test("a key without photos keeps its own note in the web build", async () => {
    web.needsApp = true;
    await pair(manualPairing(URL_, 'chs_text'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="caption-note"]').text()).toContain('Photos aren’t shared with this key.');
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

describe('one month at a time', () => {
  const sel = (w: any, t: string) => w.find(`[data-test="${t}"]`).element as HTMLSelectElement;
  const NOV = 2026 * 12 + 10;

  test('today with photos opens on today, says so, and marks it; days still to come are faded and do nothing', async () => {
    vi.setSystemTime(new Date('2026-11-15T20:00:00Z'));
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="day-title"]').text()).toBe('Photos from Sun, Nov 15 (today)');
    expect(w.find('[data-test="caption-note"]').text()).toBe('Today is picked to start. Tap any day on the calendar to see its photos.');
    expect(w.find('[data-d="2026-11-15"]').classes()).toContain('now');
    const fut = w.find('[data-d="2026-11-20"]');
    expect(fut.classes()).toContain('fut');
    expect(fut.attributes('aria-disabled')).toBe('true');
    await fut.trigger('click');
    await flushPromises();
    expect(w.find('[data-test="day-title"]').text()).toBe('Photos from Sun, Nov 15 (today)');
    // nothing after this month: › is off and later months can't be picked
    expect((w.find('[data-test="month-next"]').element as HTMLButtonElement).disabled).toBe(true);
    expect([...sel(w, 'pick-month').options].find((o) => o.value === String(NOV + 1))!.disabled).toBe(true);
  });

  test('the calendar: a count (no camera mark), striped gaps, a short key, and labels for screen readers', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const d14 = w.find('[data-d="2026-11-14"]');
    expect(d14.find('.cn').text()).toBe('3');
    expect(w.find('[data-test="calendar"] .phm').exists()).toBe(false); // F8: the count says there are photos
    const key = w.find('[data-test="legend"]').text();
    expect(key).toContain('Visits that day (red = busiest):');
    expect(key).toContain('Gray = no photos those days');
    for (const gone of ['has photos', 'today', 'day shown', 'blue = few']) expect(key).not.toContain(gone);
    expect(d14.attributes('aria-label')).toBe('Sat, Nov 14, 3 animal visits · 3 photos');
    // Nov 5: no camera hours and nothing seen: striped, and said so
    expect(w.find('[data-d="2026-11-05"]').classes()).toContain('gap');
    expect(w.find('[data-d="2026-11-05"]').attributes('aria-label')).toContain('no photos for 3 days or more around it');
    // Nov 12: covered, nothing seen: plain, not striped
    expect(w.find('[data-d="2026-11-12"]').classes()).toContain('q0');
    expect(w.find('[data-test="month-line"]').text()).toBe(`${PAGE + 6 + 3} animal visits on 2 of the 7 days a camera was on in November 2026`);
    // November 2026 starts on a Sunday: six blank squares first (Monday first)
    expect(w.findAll('[data-test="calendar"] [role="row"]')[1].findAll('.out')).toHaveLength(6);
  });

  test('an empty day says no photos were found, never that a camera was off; one Tab stop and arrow keys', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-16');
    expect(w.find('[data-test="day-title"]').text()).toBe('Photos from Mon, Nov 16 (today)');
    expect(w.find('[data-test="caption"]').text()).toBe('No animal photos found for Mon, Nov 16');
    expect(w.find('[data-test="caption-note"]').text()).toBe('The cameras may have been running but caught no animals, or that day’s photos haven’t been added yet.');
    expect(w.text()).not.toMatch(/camera (was|were) off|not running/i);
    expect(w.findAll('[data-test="calendar"] [tabindex="0"]').map((x: any) => x.attributes('data-d'))).toEqual(['2026-11-16']);
    await w.find('[data-d="2026-11-16"]').trigger('keydown', { key: 'ArrowUp' });
    await flushPromises();
    expect(document.activeElement?.getAttribute('data-d')).toBe('2026-11-09');
    await w.find('[data-d="2026-11-09"]').trigger('keydown', { key: 'Enter' });
    await w.find('[data-d="2026-11-09"]').trigger('click'); // a button: Enter clicks it in a browser
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-test="day-title"]').text()).toBe('Photos from Mon, Nov 9');
  });

  test('Dec → Jan: January opens on the new year, (none) months, nearest-month buttons, ‹ › and Back to this month', async () => {
    vi.setSystemTime(new Date('2027-01-05T15:00:00Z'));
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const JAN = 2027 * 12;
    expect(sel(w, 'pick-month').value).toBe(String(JAN));
    expect(sel(w, 'pick-year').value).toBe('2027');
    expect([...sel(w, 'pick-year').options].map((o) => o.text)).toEqual(['2026', '2027 (none)']);
    expect(w.find('[data-test="this-month"]').exists()).toBe(true);
    // a month with nothing: says so and offers the nearest month with photos (never a dead end)
    expect(w.find('[data-test="no-month"]').text()).toBe('No photos found in January 2027');
    expect(w.find('[data-test="day-panel"]').text()).not.toMatch(/camera (was|were) off/i);
    expect(w.find('[data-test="day-panel"]').text()).toContain('No photos came in this month, or they haven’t been added to the server yet.');
    expect(w.find('[data-test="day-panel"]').text()).not.toContain('None have come in');
    expect(w.find('[data-test="near-next"]').exists()).toBe(false);
    // ‹ goes back over the year boundary: December 2026, also empty
    await w.find('[data-test="month-prev"]').trigger('click');
    await flushPromises();
    expect(sel(w, 'pick-month').value).toBe(String(JAN - 1));
    expect(sel(w, 'pick-year').value).toBe('2026');
    expect([...sel(w, 'pick-month').options].map((o) => o.text).slice(9)).toEqual(['October', 'November', 'December (none)']);
    expect(w.find('[data-test="back-to-this-month"]').exists()).toBe(true);
    await w.find('[data-test="near-prev"]').trigger('click');
    await flushPromises();
    expect(sel(w, 'pick-month').value).toBe(String(NOV));
    expect(w.find('[data-test="day-title"]').text()).toBe('Photos from Sun, Nov 15');
    // nothing before the first photo's month
    expect((w.find('[data-test="month-prev"]').element as HTMLButtonElement).disabled).toBe(true);
    expect([...sel(w, 'pick-month').options].find((o) => o.value === String(NOV - 1))!.disabled).toBe(true);
    // a tapped day stays while its month is shown
    await tapDay(w, '2026-11-14');
    await w.find('[data-test="back-to-this-month"]').trigger('click');
    await flushPromises();
    expect(sel(w, 'pick-month').value).toBe(String(JAN));
    // the year picker keeps the month, inside the range
    const y = w.find('[data-test="pick-year"]');
    (y.element as HTMLSelectElement).value = '2026';
    await y.trigger('change');
    await flushPromises();
    expect(sel(w, 'pick-month').value).toBe(String(NOV)); // January 2026 is before the first photo: November
    // the month picker
    const m = w.find('[data-test="pick-month"]');
    (m.element as HTMLSelectElement).value = String(JAN - 1);
    await m.trigger('change');
    await flushPromises();
    expect(w.find('[data-test="no-month"]').text()).toBe('No photos found in December 2026');
  });

  test('no photos yet: says so, no calendar', async () => {
    data.first = data.last = null;
    data.days = {};
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="season-empty"]').text()).toContain('No photos yet.');
    expect(w.find('[data-test="calendar"]').exists()).toBe(false);
  });
});

describe('the Cameras picker', () => {
  const lastSeason = () => calls.filter((c) => c.url.includes('/web/api/season')).pop()!.url;

  test('"All cameras" by default; picking one reloads for it, says so, and offers the way back', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const s = w.find('[data-test="pick-cameras"]');
    expect((s.element as HTMLSelectElement).value).toBe('all');
    expect([...(s.element as HTMLSelectElement).options].map((o) => o.text)).toEqual(['All cameras', 'Water hole', 'Ridge']);
    expect(lastSeason()).not.toContain('cameras=');
    expect(w.find('[data-test="cams-note"]').exists()).toBe(false);
    (s.element as HTMLSelectElement).value = 'c:cam-b';
    await s.trigger('change');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(lastSeason()).toContain('cameras=cam-b');
    expect(w.find('[data-test="cams-note"]').text()).toContain('Showing Ridge only.');
    expect(forecastPick).toEqual({ propertyId: 1, cameraId: 'cam-b' }); // the Forecast screen's choice too
    await w.find('[data-test="all-cameras"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(lastSeason()).not.toContain('cameras=');
    expect((w.find('[data-test="pick-cameras"]').element as HTMLSelectElement).value).toBe('all');
    expect(forecastPick.cameraId).toBeUndefined();
  });

  test('"Cameras:" clear and bold, at the top: the one picker, above the month (F6, as on the web app)', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="cams"] .cam-word').text()).toBe('Cameras:');
    const html = w.html();
    expect(html.indexOf('data-test="cams"')).toBeLessThan(html.indexOf('data-test="month-nav"'));
    expect(w.findAll('select').filter((s) => /camera/i.test(s.attributes('aria-label') ?? ''))).toHaveLength(1);
  });

  test("opened for one camera (a linked spot, or the Forecast screen's choice): that camera is picked", async () => {
    route.query = { property: '1', camera: 'cam-a', view: 'calendar' };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(lastSeason()).toContain('cameras=cam-a');
    expect((w.find('[data-test="pick-cameras"]').element as HTMLSelectElement).value).toBe('c:cam-a');
  });

  test('the same choice as the Forecast screen: picked there, shown here', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    forecastPick.propertyId = 1;
    forecastPick.cameraId = 'cam-b';
    const w = await show(ForecastSeasonPage);
    expect(lastSeason()).toContain('cameras=cam-b');
    expect((w.find('[data-test="pick-cameras"]').element as HTMLSelectElement).value).toBe('c:cam-b');
  });

  test('a share key sees only the cameras the server sends it; one camera: no picker', async () => {
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => {
      const r = await real(url, init);
      if (!url.includes('/web/api/season')) return r;
      const body = await r.json();
      return { ...r, json: async () => ({ ...body, cameras: body.cameras.slice(0, 1) }) };
    });
    await pair(manualPairing(URL_, 'chs_photos'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="pick-cameras"]').exists()).toBe(false);
    expect(w.text()).not.toContain('Ridge ·');
  });

  test('a camera the key may no longer see: back to all cameras, not an error', async () => {
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => {
      if (url.includes('/web/api/season') && url.includes('cameras=gone')) return { ok: false, status: 403, headers: new Headers({ 'content-type': 'application/json' }), json: async () => ({ detail: 'no' }) };
      return real(url, init);
    });
    forecastPick.cameraId = 'gone';
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="season-error"]').exists()).toBe(false);
    expect((w.find('[data-test="pick-cameras"]').element as HTMLSelectElement).value).toBe('all');
  });
});

describe('the animal picked under "Animals spotted" rules everything below it', () => {
  const cell = (w: any, d: string) => w.find(`[data-d="2026-11-${d}"]`);
  const flush = async () => {
    for (let i = 0; i < 4; i++) await flushPromises();
  };
  const pickAnimal = async (w: any, name: string) => {
    await w.findAll('button.chip').find((b: any) => b.text().startsWith(`${name} `)).trigger('click');
    await flush();
  };

  test('it sits under the month and over the calendar; numbers, sentence, colors, key and the day follow it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    const at = (t: string) => w.html().indexOf(`data-test="${t}"`);
    expect(at('month-nav')).toBeLessThan(at('pills'));
    expect(at('pills')).toBeLessThan(at('month-line'));
    expect(at('month-line')).toBeLessThan(at('calendar'));
    expect(w.findAll('[data-test="pills"]')).toHaveLength(1); // not again in the day below
    await tapDay(w, '2026-11-14');
    await pickAnimal(w, 'Buck');
    expect(chip(w, 'Buck 1').attributes('aria-pressed')).toBe('true');
    expect(cell(w, '14').find('.cn').text()).toBe('1');
    expect(cell(w, '14').classes()).toContain('q5'); // its own busiest day, not the big doe day
    expect(cell(w, '14').attributes('aria-label')).toBe('Sat, Nov 14, 1 buck visit · 1 photo · shown below');
    expect(w.get('[data-test="month-line"]').text()).toBe('1 buck visit on 1 of the 7 days a camera was on in November 2026');
    expect(w.get('[data-test="legend"]').text()).toContain('no buck');
    expect(w.findAll('[data-test="legend"] i.q5, [data-test="legend"] i.q4')).toHaveLength(1);
    // a day a camera ran without a buck: a quiet 0, never the stripes; a day without photos: stripes and no number
    for (const d of ['12', '15']) {
      expect(cell(w, d).find('.cn.zero').text()).toBe('0');
      expect(cell(w, d).classes()).toContain('q0');
    }
    expect(cell(w, '15').attributes('aria-label')).toBe('Sun, Nov 15, 0 buck visits');
    expect(cell(w, '05').classes()).toContain('gap');
    expect(cell(w, '05').find('.cn').exists()).toBe(false);
    expect(cell(w, '20').find('.cn').exists()).toBe(false); // still to come
    expect(w.findAll('[data-test="shot"]')).toHaveLength(1);
  });

  test('the pick stays through days, months, ranges and back; a day or a month without it says so and offers All', async () => {
    vi.setSystemTime(new Date('2026-12-02T15:00:00Z'));
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await w.get('[data-test="month-prev"]').trigger('click');
    await flush();
    await pickAnimal(w, 'Turkey');
    expect(w.get('[data-test="day-title"]').text()).toBe('Photos from Sun, Nov 15'); // the day doesn't jump
    expect(w.get('[data-test="caption"]').text()).toBe('No turkey on this day');
    expect(w.get('[data-test="caption-note"]').text()).toBe('Other animals were spotted that day.');
    await tapDay(w, '2026-11-14');
    expect(w.get('[data-test="caption"]').text()).toBe('Turkey · 1 visit');
    await w.get('[data-test="back-to-this-month"]').trigger('click');
    await flush();
    expect(chips(w).map((b: any) => b.text())).toEqual(['All 0', 'Turkey 0']);
    expect(chip(w, 'Turkey 0').classes()).toContain('active');
    // back again: the month opens on its latest day with a turkey
    await w.get('[data-test="month-prev"]').trigger('click');
    await flush();
    expect(w.get('[data-test="day-title"]').text()).toBe('Photos from Sat, Nov 14');
    expect(w.get('[data-test="caption-note"]').text()).toContain('the latest day in November with turkey photos');
    await w.get('[data-test="range-7"]').trigger('click');
    await flush();
    expect(w.get('[data-test="recent-head"]').text()).toBe('No turkey in the last 7 days');
    expect(recentChips(w).map((b: any) => b.text())).toEqual(['All 0', 'Turkey 0']);
    await w.get('[data-test="range-season"]').trigger('click');
    await flush();
    expect(w.get('[data-test="recent-head"]').text()).toBe('Turkey · 1 visit');
    await w.get('[data-test="view-calendar"]').trigger('click');
    await tapDay(w, '2026-11-15');
    await w.get('[data-test="day-all-animals"]').trigger('click');
    await flush();
    expect(chips(w)[0].classes()).toContain('active');
    expect(w.get('[data-test="caption"]').text()).toBe(`${PAGE + 6} deer visits`);
  });

  test('cameras without the picked animal: the pick stays, by its name, with 0', async () => {
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => {
      const r = await real(url, init);
      if (!url.includes('cameras=cam-a')) return r;
      const b = await r.json();
      delete b.log.turkey;
      delete b.names.turkey;
      return { ...r, json: async () => ({ ...b, groups: ['deer_all', 'doe', 'buck'] }) };
    });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await pickAnimal(w, 'Turkey');
    const s = w.get('[data-test="pick-cameras"]');
    (s.element as HTMLSelectElement).value = 'c:cam-a';
    await s.trigger('change');
    await flush();
    expect(chip(w, 'Turkey 0').classes()).toContain('active');
    expect(w.get('[data-test="month-line"]').text()).toBe('No turkey visits on any of the 7 days a camera was on in November 2026');
  });

  test('many animals: two rows at most, the rest behind More, the picked one always there', async () => {
    const W = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(90);
    const C = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(288); // 2 chips of 90 and gaps: 3 a row
    const names = ['Hog', 'Bobcat', 'Coyote', 'Raccoon', 'Opossum', 'Skunk', 'Fox'];
    const real = (globalThis.fetch as any).getMockImplementation();
    (globalThis.fetch as any).mockImplementation(async (url: string, init: any) => {
      const r = await real(url, init);
      if (!url.includes('/web/api/season')) return r;
      const b = await r.json();
      for (const n of names) (b.log[n] = b.log.turkey), (b.names[n] = n), b.groups.push(n);
      return { ...r, json: async () => b };
    });
    try {
      await pair(manualPairing(URL_, 'test-token'));
      const w = await show(ForecastSeasonPage);
      await flush();
      expect(chips(w)).toHaveLength(6);
      expect(chips(w)[5].text()).toBe('More');
      expect(chips(w)[5].attributes('aria-label')).toBe('Show 7 more animals');
      await chips(w)[5].trigger('click');
      expect(chips(w)).toHaveLength(13);
      await pickAnimal(w, 'Fox');
      await w.get('[data-test="pills-more"]').trigger('click');
      await flush();
      expect(chips(w).map((b: any) => b.text())).toEqual([`All ${PAGE + 16}`, `Deer (All) ${PAGE + 8}`, `Doe ${PAGE + 7}`, 'Buck 1', 'Fox 1', 'More']);
    } finally {
      W.mockRestore();
      C.mockRestore();
    }
  });
});

const recentChips = (w: any) => w.findAll('[data-test="recent-pills"] button.chip');
const open14 = async (w: any) => {
  await w.get('[data-test="range-14"]').trigger('click');
  await flushPromises();
};

describe('Last 14 days (it took over Recent activity)', () => {
  test('the screen opens on it: a switch, the span, totals in visits (as the calendar counts) and the visits newest first', async () => {
    route.query = {};
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="range-14"]').attributes('aria-pressed')).toBe('true');
    expect(w.get('[data-test="view-calendar"]').attributes('aria-pressed')).toBe('false');
    expect(w.find('[data-test="calendar"]').exists()).toBe(false);
    expect(w.find('[data-test="month-nav"]').exists()).toBe(false);
    // no page heading repeating the switch: the picked chip and the span say it
    expect(w.find('[data-test="season-title"]').exists()).toBe(false);
    expect(w.findAll('h2, h3').filter((h: any) => h.text() === 'Last 14 days')).toHaveLength(0);
    // today is Nov 16: Nov 3 to Nov 16, today included
    expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 3 – Nov 16 · All cameras');
    // visits, not sightings: the same numbers the calendar's days add up to (Nov 14: 3, Nov 15: PAGE + 6)
    expect(recentChips(w).map((b: any) => b.text())).toEqual([`All ${PAGE + 9}`, `Deer (All) ${PAGE + 8}`, `Doe ${PAGE + 7}`, 'Buck 1', 'Turkey 1']);
    expect(w.get('[data-test="recent-head"]').text()).toBe(`${PAGE + 8} deer visits · 1 other animal visit`);
    expect(w.get('[data-test="recent-note"]').text()).toBe('Newest first. Tap a photo to see it large.');
    // the visits as Season log cards with photos, newest first, in days with headings
    const days = w.findAll('[data-test="recent-day"]');
    expect(days.map((d: any) => d.find('h4').text())).toEqual(['Sun, Nov 15']); // the first page is all Nov 15
    const shots = w.findAll('[data-test="recent"] [data-test="shot"]');
    expect(shots).toHaveLength(PAGE);
    expect(shots[0].text()).toContain('Doe · 10:50 AM');
    expect(w.findAll('[data-test="recent"] [data-test="fix-open"]')).toHaveLength(PAGE);
    await w.get('[data-test="recent-more"]').trigger('click');
    await flushPromises();
    expect(w.findAll('[data-test="recent-day"]').map((d: any) => d.find('h4').text())).toEqual(['Sun, Nov 15', 'Sat, Nov 14']);
    const last = w.findAll('[data-test="recent"] [data-test="shot"]');
    expect(last).toHaveLength(PAGE + 9);
    expect(last[last.length - 1].text()).toContain('Buck · 6:40 AM'); // the oldest at the end
    // the notice stays on top
    expect(w.text()).toContain("You're responsible for following your state's laws.");
  });

  test('smooth: switching views and back keeps every card and photo; pull to refresh updates in place', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await open14(w);
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.get('[data-test="view-calendar"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    const n = photoCalls().length;
    // back and forth: every photo already came once, nothing is fetched again
    await open14(w);
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(photoCalls().length).toBe(n);
    const el = w.findAll('[data-test="recent"] [data-test="shot"]')[0].element;
    // loading the same season again (what a fix or pull to refresh does) keeps the very same card on screen
    await w.findComponent({ name: 'ion-refresher' }).vm.$emit('ion-refresh', { target: { complete: () => {} } });
    for (let i = 0; i < 6; i++) await flushPromises();
    expect(w.findAll('[data-test="recent"] [data-test="shot"]')[0].element).toBe(el);
    expect(photoCalls().length).toBe(n);
    expect(revoked).toEqual([]);
    await w.get('[data-test="view-calendar"]').trigger('click');
    await flushPromises();
    expect(photoCalls().length).toBe(n);
  });

  test('one animal: its pill lit, only its visits, the heading names it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await open14(w);
    await recentChips(w).find((b: any) => b.text() === 'Turkey 1').trigger('click');
    await flushPromises();
    expect(recentChips(w).find((b: any) => b.text() === 'Turkey 1').classes()).toContain('active');
    expect(w.get('[data-test="recent-head"]').text()).toBe('Turkey · 1 visit');
    expect(w.findAll('[data-test="recent"] [data-test="shot"]')).toHaveLength(1);
  });

  test('a photo opens the viewer, stepping through the 14 days; Back closes it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await open14(w);
    await w.findAll('[data-test="recent"] [data-test="shot"]')[0].trigger('click');
    await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')).not.toBeNull();
    nav.back[nav.back.length - 1]();
    await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')).toBeNull();
  });

  test('never a dead end: each day leads to that day on the calendar', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await open14(w);
    await w.get('[data-test="recent-more"]').trigger('click');
    await flushPromises();
    const see = w.findAll('[data-test="recent-see-day"]');
    expect(see[1].attributes('aria-label')).toBe('See this day, Sat, Nov 14, on the calendar'); // starts with the words shown
    await see[1].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-test="recent"]').exists()).toBe(false);
    expect(w.get('[data-test="view-calendar"]').attributes('aria-pressed')).toBe('true');
    expect(w.get('[data-test="day-title"]').text()).toBe('Photos from Sat, Nov 14');
    expect(w.get('[data-d="2026-11-14"]').attributes('aria-selected')).toBe('true');
  });

  test('?view=recent (the old Recent activity address) opens on it, with the camera it was opened for', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    route.query = { view: 'recent', camera: 'cam-b', property: '1' };
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="recent"]').exists()).toBe(true);
    expect(calls.filter((c) => c.url.includes('/web/api/season')).pop()!.url).toContain('cameras=cam-b');
    expect(w.get('[data-test="recent-title"]').text()).toContain('Ridge');
    expect(w.get('[data-test="cams-note"]').text()).toContain('Showing Ridge only.');
    // nothing asks the old text-only feeds
    expect(calls.some((c) => /\/api\/v1\/(visits|sightings)/.test(c.url))).toBe(false);
  });

  test('a share key without photos: a usable text view, its note, no photo request, no action', async () => {
    await pair(manualPairing(URL_, 'chs_text'));
    route.query = { view: 'recent' };
    const w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="season-title"]').exists()).toBe(false);
    expect(recentChips(w)[0].text()).toBe(`All ${PAGE + 9}`);
    expect(w.get('[data-test="recent-note"]').text()).toBe('Newest first. Photos aren’t shared with this key.');
    expect(w.findAll('[data-test="recent"] [data-test="shot-text"]')).toHaveLength(PAGE);
    expect(w.findAll('[data-test="shot"]')).toHaveLength(0);
    expect(w.find('[data-test="fix-open"]').exists()).toBe(false);
    expect(w.findAll('[data-test="recent-see-day"]').length).toBeGreaterThan(0);
    expect(photoCalls()).toHaveLength(0);
    expect(w.find('[data-test="photos-notice"]').exists()).toBe(false);
  });

  test("a share key with photos: the server's photos notice and its photos", async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    route.query = { view: 'recent' };
    const w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="photos-notice"]').text()).toBe(PHOTOS_NOTICE);
    expect(w.findAll('[data-test="recent"] [data-test="shot"]').length).toBeGreaterThan(0);
  });

  test('the web build: text cards with the note on where photos show', async () => {
    web.needsApp = true;
    await pair(manualPairing(URL_, 'test-token'));
    route.query = { view: 'recent' };
    const w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="recent-note"]').text()).toContain('Photos show in the Android app');
    expect(w.findAll('[data-test="shot"]')).toHaveLength(0);
    expect(photoCalls()).toHaveLength(0);
  });

  test('nothing in the last 14 days: says so, with the way to the calendar', async () => {
    vi.setSystemTime(new Date('2026-12-20T15:00:00Z'));
    data.last = '2026-11-16';
    await pair(manualPairing(URL_, 'test-token'));
    route.query = { view: 'recent' };
    const w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="recent-empty"]').text()).toBe('No animal visits in the last 14 days');
    expect(w.find('[data-test="recent-pills"]').exists()).toBe(false);
    // the whole season is one tap away, right there
    expect(w.find('[data-test="recent-to-season"]').exists()).toBe(true);
    await w.get('[data-test="recent-to-calendar"]').trigger('click');
    await flushPromises();
    expect(w.find('[data-test="recent"]').exists()).toBe(false);
    expect(w.find('[data-test="month-nav"]').exists()).toBe(true);
  });

  test('offline: the same banner, Try again and Saved forecast; back online it loads', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    offline = true;
    route.query = { view: 'recent' };
    const w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="season-error"]').text()).toContain('need a connection to your server');
    expect(w.findAll('button').some((b: any) => b.text() === 'Saved forecast')).toBe(true);
    offline = false;
    await w.findAll('button').find((b: any) => b.text() === 'Try again')!.trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-test="season-error"]').exists()).toBe(false);
    expect(w.find('[data-test="recent"]').exists()).toBe(true);
  });
});

describe('ranges', () => {
  const rangeTo = async (w: any, id: string) => {
    await w.get(`[data-test="range-${id}"]`).trigger('click');
    for (let i = 0; i < 3; i++) await flushPromises();
  };
  const shots = (w: any) => w.findAll('[data-test="recent"] [data-test="shot"]');

  test('every range is one tap: 7, 14 and 30 days, the whole season and Custom, each lit when picked', async () => {
    // today Nov 22: the last 7 days (Nov 16–22) had no visits, the last 14 had all of them
    vi.setSystemTime(new Date('2026-11-22T15:00:00Z'));
    route.query = {};
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    expect(w.findAll('[data-test="view-switch"] button.chip').map((b: any) => b.text())).toEqual([
      'Last 7 days',
      'Last 14 days',
      'Last 30 days',
      'Whole season',
      'Custom',
      'Calendar',
    ]);
    expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 9 – Nov 22 · All cameras');
    await rangeTo(w, '7');
    expect(w.get('[data-test="range-7"]').attributes('aria-pressed')).toBe('true');
    expect(w.get('[data-test="range-14"]').attributes('aria-pressed')).toBe('false');
    expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 16 – Nov 22 · All cameras');
    expect(w.get('[data-test="recent-empty"]').text()).toBe('No animal visits in the last 7 days');
    await rangeTo(w, '30');
    expect(w.get('[data-test="recent-title"]').text()).toBe('Oct 24 – Nov 22 · All cameras');
    expect(recentChips(w)[0].text()).toBe(`All ${PAGE + 9}`);
    await rangeTo(w, 'season');
    // the season: from its first day to today
    expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 10 – Nov 22 · All cameras');
    expect(recentChips(w)[0].text()).toBe(`All ${PAGE + 9}`);
    expect(w.find('[data-test="custom-range"]').exists()).toBe(false);
  });

  test('Custom: starts on the days shown; From and To change the list at once, no Apply step', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    route.query = {};
    const w = await show(ForecastSeasonPage);
    await rangeTo(w, 'custom');
    const from = w.get('[data-test="custom-from"]'),
      to = w.get('[data-test="custom-to"]');
    // the 14 days shown, inside the season (it began Nov 10)
    expect((from.element as HTMLInputElement).value).toBe('2026-11-10');
    expect((to.element as HTMLInputElement).value).toBe('2026-11-16');
    // kept inside the season: from its first day, to today
    expect(from.attributes('min')).toBe('2026-11-10');
    expect(to.attributes('max')).toBe('2026-11-16');
    (to.element as HTMLInputElement).value = '2026-11-14';
    await to.trigger('change');
    await flushPromises();
    (from.element as HTMLInputElement).value = '2026-11-14';
    await from.trigger('change');
    await flushPromises();
    expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 14 · All cameras');
    expect(recentChips(w).map((b: any) => b.text())).toEqual(['All 3', 'Deer (All) 2', 'Doe 1', 'Buck 1', 'Turkey 1']);
    expect(shots(w)).toHaveLength(3);
    expect(w.findAll('[data-test="recent-day"]').map((d: any) => d.find('h4').text())).toEqual(['Sat, Nov 14']);
  });

  test('Custom goes back past the season start, to the first photo; The season still begins at its start', async () => {
    data.seasonStart = '2026-11-15';
    try {
      await pair(manualPairing(URL_, 'test-token'));
      route.query = { range: 'season' };
      const w = await show(ForecastSeasonPage);
      expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 15 – Nov 16 · All cameras');
      await rangeTo(w, 'custom');
      const from = w.get('[data-test="custom-from"]');
      expect(from.attributes('min')).toBe('2026-11-10');
      (from.element as HTMLInputElement).value = '2026-11-14';
      await from.trigger('change');
      await flushPromises();
      expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 14 – Nov 16 · All cameras');
      expect(w.find('[data-test="recent-empty"]').exists()).toBe(false);
    } finally {
      data.seasonStart = null;
    }
  });

  test('a long range: a page of cards, the next as the list nears its end (no tap), photos only as cards come near', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    route.query = { range: 'season' };
    const w = await show(ForecastSeasonPage);
    expect(shots(w)).toHaveLength(PAGE);
    const firstEl = shots(w)[0].element;
    const n = photoCalls().length;
    scrollToEnd();
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(shots(w)).toHaveLength(PAGE + 9);
    // the cards already there stay (no redraw), and their photos aren't fetched again
    expect(shots(w)[0].element).toBe(firstEl);
    expect(photoCalls().length).toBe(n + 9);
    expect(w.find('[data-test="recent-more"]').exists()).toBe(false);
  });

  test('switching ranges keeps the photos already fetched: nothing fetched again, nothing revoked', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    route.query = {};
    const w = await show(ForecastSeasonPage);
    const n = photoCalls().length;
    const el = shots(w)[0].element;
    await rangeTo(w, '30');
    await rangeTo(w, '7');
    await rangeTo(w, 'season');
    expect(photoCalls().length).toBe(n);
    expect(revoked).toEqual([]);
    expect(shots(w)[0].element).toBe(el);
  });

  test('a link opens its range (?range=30, ?range=custom&from&to, ?view=calendar); a picked range goes in the address', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    route.query = { range: 'custom', from: '2026-11-15', to: '2026-11-15' };
    let w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="range-custom"]').attributes('aria-pressed')).toBe('true');
    expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 15 · All cameras');
    w.unmount();
    route.query = { view: 'calendar' };
    w = await show(ForecastSeasonPage);
    expect(w.find('[data-test="month-nav"]').exists()).toBe(true);
    w.unmount();
    window.history.replaceState(null, '', '/forecast/season?camera=cam-a&property=1');
    route.query = { range: '30', camera: 'cam-a', property: '1' };
    w = await show(ForecastSeasonPage);
    expect(w.get('[data-test="range-30"]').attributes('aria-pressed')).toBe('true');
    expect(window.location.search).toBe('?camera=cam-a&property=1');
    await rangeTo(w, '7');
    expect(new URLSearchParams(window.location.search).get('range')).toBe('7');
    expect(new URLSearchParams(window.location.search).get('camera')).toBe('cam-a');
    await rangeTo(w, 'custom');
    expect(window.location.search).toContain('range=custom&from=2026-11-10&to=2026-11-16');
    await w.get('[data-test="view-calendar"]').trigger('click');
    expect(new URLSearchParams(window.location.search).get('view')).toBe('calendar');
    expect(new URLSearchParams(window.location.search).get('range')).toBeNull();
    window.history.replaceState(null, '', '/');
  });

  test('nothing remembered: opened again, it is Last 14 days, whatever was picked last time', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    route.query = {};
    const w = await show(ForecastSeasonPage);
    await rangeTo(w, 'season');
    await w.get('[data-test="view-calendar"]').trigger('click');
    await flushPromises();
    // leave and come back (Ionic keeps the page: its enter hook runs again)
    await nav.enter[nav.enter.length - 1]();
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.get('[data-test="range-14"]').attributes('aria-pressed')).toBe('true');
    expect(w.get('[data-test="recent-title"]').text()).toBe('Nov 3 – Nov 16 · All cameras');
  });
});

test('opened for one day (a line of the Forecast screen’s chart): that day on the calendar; junk or a future day: as usual', async () => {
  await pair(manualPairing(URL_, 'test-token'));
  route.query = { day: '2026-11-14' };
  const w = await show(ForecastSeasonPage);
  expect(w.text()).toMatch(/Sat, Nov 14/);
  expect(w.text()).toContain('Turkey');
  for (const day of ['soon', '2999-01-01']) {
    route.query = { day };
    const x = await show(ForecastSeasonPage);
    expect(x.text()).not.toMatch(/Visits on Sat, Nov 14/);
  }
});
