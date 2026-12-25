// "Wrong animal?" on the Season log cards (the calendar's day and the Last 14 days view) and in the photo viewer, with a
// fake server: the admin fixes and undoes; share keys never see the action; a card with no photo has none either (nothing
// to judge the animal from); an older server gets the "needs an update" note.
// Ionic's page plumbing is stubbed; the keys and data are made up.
import { Preferences } from '@capacitor/preferences';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[], back: [] as (() => void)[], enter: [] as (() => unknown)[], toasts: [] as string[] }));
const route = vi.hoisted(() => ({ query: {} as Record<string, string> }));
/** The IntersectionObservers made; scroll(): each list's end comes into sight once. */
const io = vi.hoisted(() => ({ all: [] as any[] }));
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
    toastController: { create: vi.fn(async (o: any) => (nav.toasts.push(o.message), { present: async () => {} })) },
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
import { forecastPick, forecastServer, manualPairing, pair, resetLaunchStateForTests } from '../../src/lib/forecastServer';
import { DAY_PAGE as PAGE } from '../../src/lib/serverPhotos';
import { _forgetChoices } from '../../src/lib/fixAnimal';
import ForecastSeasonPage from '../../src/views/ForecastSeasonPage.vue';
import FixAnimalSheet from '../../src/components/FixAnimalSheet.vue';

const URL_ = 'https://forecast.example.com';
const KEYS: Record<string, any> = {
  'test-token': { role: 'admin' },
  'chs_photos': { role: 'share', scopes: ['activity', 'forecast', 'photos'], properties: null, cameras: null },
  'chs_text': { role: 'share', scopes: ['activity', 'forecast'], properties: null, cameras: null },
  'chs_forecast': { role: 'share', scopes: ['forecast'], properties: null, cameras: null },
};
/** A made-up season: Nov 14 has a buck, a doe and a turkey; Nov 15 a big day of doe visits (paging). */
const big = Array.from({ length: PAGE + 6 }, (_, i) => [`2026-11-15T${String(6 + Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}:00`, `2026-11-15T${String(6 + Math.floor(i / 6)).padStart(2, '0')}:${String((i % 6) * 10).padStart(2, '0')}:00`, 1, 'cam-a', 100 + i, 0.9, 'model', 40]);
const startLog = (): Record<string, any[]> => ({
  buck: [['2026-11-14T06:40:00', '2026-11-14T06:52:00', 1, 'cam-a', 11, 0.91, 'model', 40]],
  doe: [['2026-11-14T17:10:00', '2026-11-14T17:10:00', 3, 'cam-a', 12, 0.5, 'checked', 41], ...big],
  turkey: [['2026-11-14T09:00:00', '2026-11-14T09:30:00', 4, 'cam-b', 13, 0.35, 'model', 45]],
});
/** The server's log: a saved fix of a card moves its visit (as the real server counts it at once). */
let LOG = startLog();
/** What the server sends each key: photo ids only with photos, and never one with a person (13 here, for guests). */
function seasonFor(who: any) {
  const ids = who.role === 'admin' ? (id: number) => id : who.scopes.includes('photos') ? (id: number) => (id === 13 ? null : id) : () => null;
  const log = Object.fromEntries(Object.entries(LOG).map(([g, vs]) => [g, vs.map((v) => [v[0], v[1], v[2], v[3], data.noPhoto.includes(g) ? null : ids(v[4]), v[5], v[6], v[7]])]));
  return {
    tz: 'UTC',
    first: data.first,
    last: data.last,
    days: data.days,
    properties: [{ property_id: 1, name: 'North lot' }],
    cameras: [{ camera: 'cam-a', name: 'Water hole', property_id: 1 }, { camera: 'cam-b', name: 'Ridge', property_id: 1 }],
    groups: ['deer_all', ...Object.keys(log)],
    names: { deer_all: 'All deer', buck: 'Buck', doe: 'Doe', turkey: 'Turkey', raccoon: 'Raccoon' },
    log: { deer_all: ['buck', 'doe', 'fawn', 'deer'].flatMap((k) => log[k] ?? []), ...log },
  };
}
/** Camera hours per day: Nov 10–16 covered; before that, no photos for 3 days or more (striped). */
const DAYS: Record<string, number[]> = Object.fromEntries(
  Array.from({ length: 30 }, (_, i) => {
    const d = `2026-11-${String(i + 1).padStart(2, '0')}`;
    return [d, [i + 1 >= 10 && i + 1 <= 16 ? 24 : 0, 50, 30]];
  }),
);
const data = { first: '2026-11-10' as string | null, last: '2026-11-16' as string | null, days: DAYS as Record<string, number[]>, noPhoto: [] as string[] };
let calls: { url: string; init: any }[] = [];
let offline = false;
/** hold: POSTs wait until released (to look at the screen while a fix is being saved); fail: they answer 500. */
const fix = { old: false, saved: [] as any[], fail: false, hold: null as null | Promise<void> };
let release = () => {};
const holdPosts = () => (fix.hold = new Promise<void>((r) => (release = r)));
const CHOICES = ['buck', 'doe', 'deer', 'fawn', 'raccoon', 'turkey', 'coyote', 'none', 'other', 'person', 'vehicle'].map((l) => ({ label: l, name: l === 'none' ? 'No animal' : l === 'other' ? 'Something else' : l === 'deer' ? 'Deer (not sure if buck or doe)' : l[0].toUpperCase() + l.slice(1), group: ['buck', 'doe', 'deer', 'fawn'].includes(l) ? 'deer' : 'animal' }));
const made: string[] = [];
const revoked: string[] = [];

beforeEach(async () => {
  // "today" is Mon, Nov 16, 2026 (the server's zone is UTC here): no visits today, so the latest day, Nov 15, opens
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-16T15:00:00Z'));
  data.first = '2026-11-10';
  data.last = '2026-11-16';
  data.days = DAYS;
  data.noPhoto = [];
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
  fix.old = false;
  LOG = startLog();
  fix.saved.length = 0;
  fix.fail = false;
  fix.hold = null;
  nav.toasts.length = 0;
  _forgetChoices();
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
    if (u.pathname.startsWith('/api/v1/corrections')) {
      if (who.role !== 'admin') return res(403, { detail: "this is a read-only share key: it can't do that" });
      if (fix.old) return res(404, { detail: 'Not Found' });
      if (u.pathname === '/api/v1/corrections/choices') return res(200, { choices: CHOICES, learns: true });
      if (u.pathname === '/api/v1/corrections' && init.method === 'POST') {
        const body = JSON.parse(init.body);
        fix.saved.push(body);
        if (fix.hold) await fix.hold;
        if (fix.fail) return res(500, { detail: 'disk full' });
        const t = body.target.card ?? { group: body.target.from };
        const at = (v: any[]) => (body.target.photo_id ? v[4] === body.target.photo_id : v[0] === t.start);
        const i = t.group ? (LOG[t.group] ?? []).findIndex(at) : -1;
        if (i >= 0) {
          const [v] = LOG[t.group].splice(i, 1);
          if (!LOG[t.group].length) delete LOG[t.group];
          if (!['none', 'person', 'vehicle'].includes(body.label)) (LOG[body.label] ??= []).push([...v.slice(0, 6), 'checked', v[7]]);
        }
        return res(201, { correction_id: fix.saved.length, label: body.label, name: 'Doe', photos: 1, boxes: 1, undone: false, message: 'Saved: this photo now counts as doe. The server learns from it: photos that look like this one get checked again in the background.' });
      }
    }
    if (u.pathname === '/api/v1/visits') return res(200, [{ visit_id: 7, property_id: 1, start_ts: '2026-11-15T01:28:00', end_ts: '2026-11-15T01:36:00', photos: 3, animals_max: { raccoon: 2 }, bucks: 0, does: 0, cameras: ['cam-a'] }, { visit_id: 8, property_id: 1, start_ts: '2026-11-15T05:00:00', end_ts: '2026-11-15T05:10:00', photos: 2, animals_max: { raccoon: 1, doe: 1 }, bucks: 0, does: 1, cameras: ['cam-a'] }]);
    if (u.pathname === '/api/v1/sightings') return res(200, [{ label: 'raccoon' }]);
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

const posts = () => calls.filter((c) => c.url.includes('/api/v1/corrections') && c.init.method === 'POST');

describe('Season log cards', () => {
  test('the owner: Wrong animal? under each card opens the picker in the page, under that card', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    const opens = w.findAll('[data-test="fix-open"]');
    expect(opens).toHaveLength(3);
    expect(w.find('[data-test="fix-sheet"]').exists()).toBe(false);
    await opens[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    const sheet = w.find('[data-test="fix-sheet"]');
    expect(sheet.exists()).toBe(true);
    // right after its card in the gallery, the card outlined, and nothing laid over the page (not a dialog)
    const box = w.findAll('.gallery .cardbox')[0];
    expect(box.classes()).toContain('fixing');
    expect(box.element.nextElementSibling).toBe(sheet.element);
    expect(sheet.attributes('role')).toBe('region');
    expect(w.find('[role="dialog"]').exists()).toBe(false);
    const names = sheet.findAll('[data-test="fix-choices"] button').map((b) => b.text());
    expect(names.slice(0, 7)).toEqual(['Buck (now)', 'Doe', 'Deer (not sure if buck or doe)', 'Fawn', 'Raccoon', 'Turkey', 'Coyote']);
    expect(names).toContain('No animal');
    expect(names).toContain('Something else');
    expect(sheet.find('[data-label="buck"]').attributes('disabled')).toBeDefined();
    expect(sheet.text()).toContain('It says: Very likely buck · 6:40 AM–6:52 AM');
    expect(sheet.text()).toContain('the server learns from it');
  });

  test('picking closes the picker and the card shows it at once, with a spinner on that card only until the server has it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    holdPosts();
    await w.find('[data-test="fix-sheet"] [data-label="doe"]').trigger('click');
    await flushPromises();
    // the picker is gone, nothing covers the page, and the card already says Doe (checked by you), saving
    expect(w.find('[data-test="fix-sheet"]').exists()).toBe(false);
    expect(w.find('[data-test="fix-done"]').exists()).toBe(false);
    expect(w.find('[data-test="fix-undo"]').exists()).toBe(false);
    const box = w.findAll('.gallery .cardbox')[0];
    expect(box.text()).toContain('Doe');
    expect(box.find('[data-test="badge"]').text()).toContain('Checked by you');
    expect(w.findAll('[data-test="fix-saving"]')).toHaveLength(1);
    expect(box.find('[data-test="fix-saving"]').exists()).toBe(true);
    expect(fix.saved).toEqual([{ target: { card: { group: 'buck', start: '2026-11-14T06:40:00', end: '2026-11-14T06:52:00', cameras: ['cam-a'] } }, label: 'doe' }]);
    expect(posts()[0].init.headers.Authorization).toBe('Bearer test-token');
    const seasonsBefore = calls.filter((c) => c.url.includes('/web/api/season')).length;
    release();
    for (let i = 0; i < 8; i++) await flushPromises();
    // saved: the spinner goes, the server's log comes in quietly once, and the card still says Doe
    expect(w.find('[data-test="fix-saving"]').exists()).toBe(false);
    expect(calls.filter((c) => c.url.includes('/web/api/season')).length).toBe(seasonsBefore + 1);
    expect(w.findAll('.gallery .cardbox')[0].text()).toContain('Doe');
    expect(nav.toasts).toEqual([]);
  });

  test('no redraw: the day stays mounted, the same cards stay, and no photo is fetched or dropped again', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    for (let i = 0; i < 4; i++) await flushPromises();
    const gallery = w.find('.gallery').element;
    const boxes = w.findAll('.gallery .cardbox').map((b) => b.element);
    const imgs = w.findAll('.gallery img').map((i) => i.attributes('src'));
    expect(imgs.length).toBe(3);
    const photosBefore = photoCalls().length;
    const revokedBefore = revoked.length;
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.find('[data-test="fix-sheet"] [data-label="raccoon"]').trigger('click');
    for (let i = 0; i < 8; i++) await flushPromises();
    expect(w.find('.gallery').element).toBe(gallery);
    const after = w.findAll('.gallery .cardbox').map((b) => b.element);
    expect(after).toHaveLength(3);
    for (const b of boxes) expect(after).toContain(b);
    expect(w.findAll('.gallery img').map((i) => i.attributes('src')).sort()).toEqual([...imgs].sort());
    expect(photoCalls().length).toBe(photosBefore);
    expect(revoked.length).toBe(revokedBefore);
    expect(w.text()).toContain('Raccoon');
    // one request for the fix, one quiet reload of the log
    expect(posts()).toHaveLength(1);
  });

  test('a fix right after a fix, on the same card, works every time (as the card shows it now)', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    for (const [to, from] of [['doe', 'buck'], ['fawn', 'doe'], ['buck', 'fawn']]) {
      const first = w.findAll('.gallery .cardbox')[0];
      await first.find('[data-test="fix-open"]').trigger('click');
      for (let i = 0; i < 4; i++) await flushPromises();
      expect(w.find(`[data-test="fix-sheet"] [data-label="${from}"]`).attributes('disabled')).toBeDefined(); // (now)
      await w.find(`[data-test="fix-sheet"] [data-label="${to}"]`).trigger('click');
      await flushPromises();
    }
    for (let i = 0; i < 12; i++) await flushPromises();
    expect(fix.saved.map((b) => [b.target.card.group, b.label])).toEqual([['buck', 'doe'], ['doe', 'fawn'], ['fawn', 'buck']]);
    expect(w.findAll('.gallery .cardbox')[0].text()).toContain('Buck');
    expect(w.find('[data-test="fix-saving"]').exists()).toBe(false);
  });

  test('a fix the server refuses: the card goes back and a quiet message says so', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    const box = w.findAll('.gallery .cardbox')[0];
    await box.find('[data-test="fix-open"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    fix.fail = true;
    await w.find('[data-test="fix-sheet"] [data-label="doe"]').trigger('click');
    for (let i = 0; i < 8; i++) await flushPromises();
    expect(w.findAll('.gallery .cardbox')[0].element).toBe(box.element);
    expect(box.text()).toContain('Buck');
    expect(box.find('[data-test="badge"]').text()).toContain('Very likely buck');
    expect(w.find('[data-test="fix-saving"]').exists()).toBe(false);
    expect(nav.toasts).toHaveLength(1);
    expect(nav.toasts[0]).toContain("wasn't saved");
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  test('"How many at once?" is sent only when changed', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    const turkey = w.findAll('[data-test="fix-open"]')[1];
    await turkey.trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    const sel = w.find('[data-test="fix-count"]');
    expect((sel.element as HTMLSelectElement).value).toBe('4');
    await sel.setValue('1');
    await w.find('[data-test="fix-sheet"] [data-label="raccoon"]').trigger('click');
    for (let i = 0; i < 6; i++) await flushPromises();
    expect(fix.saved[0].count).toBe(1);
  });

  test('a second tap on the link, another day or another animal closes the picker', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    await flushPromises();
    expect(w.find('[data-test="fix-sheet"]').exists()).toBe(false);
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await tapDay(w, '2026-11-15');
    expect(w.find('[data-test="fix-sheet"]').exists()).toBe(false);
  });

  test('an older server: the picker says the server needs an update, nothing is sent', async () => {
    fix.old = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-test="fix-old"]').text()).toContain('needs a newer CheapHunter Forecast server');
    expect(w.find('[data-test="fix-choices"]').exists()).toBe(false);
    expect(posts()).toHaveLength(0);
  });

  test('share keys never get the action', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    expect(w.findAll('[data-test="shot"]').length).toBeGreaterThan(0);
    expect(w.find('[data-test="fix-open"]').exists()).toBe(false);
    await w.findAll('[data-test="shot"]')[0].trigger('click');
    await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')).not.toBeNull();
    expect(document.querySelector('[data-test="viewer-wrong"]')).toBeNull();
    expect(calls.some((c) => c.url.includes('/corrections'))).toBe(false);
  });
});

describe('a Buck + Doe card', () => {
  test('asks which one is wrong: Buck fixes only the buck in the visit, The whole visit every deer in it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const card = { group: 'deer_all', start: '2026-11-14T06:40:00', end: '2026-11-14T06:52:00', cameras: ['cam-a'] };
    const w = mount(FixAnimalSheet, { props: { target: { card }, from: null, most: 2, what: 'This visit', kinds: ['buck', 'doe'] } });
    for (let i = 0; i < 4; i++) await flushPromises();
    const which = w.find('[data-test="fix-which"]');
    expect(which.text()).toContain('Which one is wrong?');
    expect(which.findAll('button').map((b) => [b.text(), b.attributes('aria-pressed')])).toEqual([
      ['Buck', 'false'], ['Doe', 'false'], ['The whole visit', 'true'],
    ]);
    await which.find('[data-kind="buck"]').trigger('click');
    expect(w.find('[data-label="buck"]').attributes('disabled')).toBeDefined();
    expect(w.text()).toContain('The buck in this visit will count as that');
    await w.find('[data-label="doe"]').trigger('click');
    // the picker only says what was picked (the screen shows it and saves it)
    expect(w.emitted('pick')![0][0]).toEqual({ target: { card: { ...card, group: 'buck' } }, label: 'doe', group: 'deer', name: 'Doe' });
    expect(posts()).toHaveLength(0);
    const w2 = mount(FixAnimalSheet, { props: { target: { card }, from: null, most: 2, what: 'This visit', kinds: ['buck', 'doe'] } });
    for (let i = 0; i < 4; i++) await flushPromises();
    await w2.find('[data-label="raccoon"]').trigger('click');
    expect(w2.emitted('pick')![0][0]).toEqual({ target: { card }, label: 'raccoon', group: 'animal', name: 'Raccoon' });
    w.unmount();
    w2.unmount();
  });
});

describe('photo viewer', () => {
  test('Wrong animal? opens the picker under the photo; picking closes it and the caption and card follow; Back closes the picker first', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="shot"]')[1].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    (document.querySelector('[data-test="viewer-wrong"]') as HTMLButtonElement).click();
    for (let i = 0; i < 4; i++) await flushPromises();
    const sheet = document.querySelector('[data-test="viewer-fix"] [data-test="fix-sheet"]');
    expect(sheet).not.toBeNull();
    expect(document.querySelector('[data-test="viewer-next"]')).toBeNull();      // the arrows don't sit over the picker
    (document.querySelector('[data-test="viewer-fix"] [data-label="doe"]') as HTMLButtonElement).click();
    for (let i = 0; i < 6; i++) await flushPromises();
    expect(fix.saved[0]).toEqual({ target: { photo_id: 13, from: 'turkey' }, label: 'doe' });
    // the picker closed by itself; the viewer stays on the photo, its caption and the card behind say Doe now
    expect(document.querySelector('[data-test="viewer-fix"]')).toBeNull();
    expect(document.querySelector('[data-test="viewer"] .cap')?.textContent).toMatch(/^\s*Doe ·/);
    expect(w.findAll('.gallery .cardbox')[1].text()).toContain('Doe');
    // and again, straight away: the picker knows it is a doe now
    (document.querySelector('[data-test="viewer-wrong"]') as HTMLButtonElement).click();
    for (let i = 0; i < 4; i++) await flushPromises();
    expect((document.querySelector('[data-test="viewer-fix"] [data-label="doe"]') as HTMLButtonElement).disabled).toBe(true);
    nav.back[nav.back.length - 1]();
    await flushPromises();
    expect(document.querySelector('[data-test="viewer-fix"]')).toBeNull();
    expect(document.querySelector('[data-test="viewer"]')).not.toBeNull();
    nav.back[nav.back.length - 1]();
    await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')).toBeNull();
  });
});

describe('no photo, no Wrong animal?', () => {
  test('the owner in the web build: text-only cards, so no Wrong animal? on the day or in the Last 14 days', async () => {
    web.needsApp = true;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    expect(w.findAll('[data-test="shot-text"]')).toHaveLength(3);
    expect(w.find('[data-test="fix-open"]').exists()).toBe(false);
    await w.get('[data-test="range-14"]').trigger('click');
    await flushPromises();
    expect(w.findAll('[data-test="recent"] [data-test="shot-text"]').length).toBeGreaterThan(3);
    expect(w.find('[data-test="fix-open"]').exists()).toBe(false);
    // never a dead end: each day of the list still leads to that day on the calendar
    expect(w.findAll('[data-test="recent-see-day"]').length).toBeGreaterThan(0);
  });

  test('in the Android app: only the card the server has no photo for loses it', async () => {
    data.noPhoto = ['turkey'];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    expect(w.findAll('[data-test="shot"]')).toHaveLength(2);
    expect(w.findAll('[data-test="shot-text"]')).toHaveLength(1);
    const opens = w.findAll('[data-test="fix-open"]');
    expect(opens).toHaveLength(2);
    expect(opens.every((b) => !/Turkey/.test(b.attributes('aria-label') ?? ''))).toBe(true);
  });
});

describe('Last 14 days', () => {
  test('the owner fixes a visit right there, under its photo: the picker closes, the card changes in place, no reload or redraw', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await w.get('[data-test="range-14"]').trigger('click');
    await flushPromises();
    const opens = w.findAll('[data-test="recent"] [data-test="fix-open"]');
    expect(opens.length).toBe(w.findAll('[data-test="recent"] [data-test="shot"]').length);
    const card = w.findAll('[data-test="recent"] .cardbox')[0];
    const el = card.element;
    expect(card.text()).toContain('Doe');
    await opens[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.get('[data-test="recent"] [data-test="fix-sheet"] [data-label="buck"]').trigger('click');
    for (let i = 0; i < 6; i++) await flushPromises();
    expect(fix.saved).toHaveLength(1);
    expect(fix.saved[0].target.card).toBeTruthy();
    expect(w.find('[data-test="recent"] [data-test="fix-sheet"]').exists()).toBe(false); // closed by itself
    const now = w.findAll('[data-test="recent"] .cardbox')[0];
    expect(now.element).toBe(el); // the same card on screen, not a redraw
    expect(now.text()).toContain('Buck');
  });

  test('a share key with activity gets no action there either', async () => {
    await pair(manualPairing(URL_, 'chs_photos'));
    route.query = { view: 'recent' };
    const w = await show(ForecastSeasonPage);
    expect(w.findAll('[data-test="recent"] [data-test="shot"]').length).toBeGreaterThan(0);
    expect(w.find('[data-test="fix-open"]').exists()).toBe(false);
  });
});
