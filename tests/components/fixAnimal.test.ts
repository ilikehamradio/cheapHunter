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
    toastController: { create: vi.fn(async (o: any) => (nav.toasts.push(o.message), { present: async () => {}, onDidDismiss: async () => ({ role: o.buttons?.length ? 'undo' : 'timeout' }) })) },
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
  const log = Object.fromEntries(Object.entries(LOG).map(([g, vs]) => [g, vs.map((v) => [v[0], v[1], v[2], v[3], data.noPhoto.includes(g) ? null : ids(v[4]), v[5], v[6], v[7], ...(v.length > 8 ? [v[8]] : [])])]));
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
/** look: what the server says a fix would change (null: a server without it); choices: its picker; status, detail: how a POST fails. */
const fix = { old: false, look: null as null | ((target: any) => any), choices: null as null | any[], status: 500, detail: 'disk full', saved: [] as any[], same: null as any, offers: null as null | any[], cleared: [] as any[], /** the photos of a visit (null: the server's list fails); after: the log once a fix is saved */ sightings: undefined as undefined | null | any, after: null as null | (() => void), /** the season log waits for this */ holdSeason: null as null | Promise<void>, fail: false, hold: null as null | Promise<void> };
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
  fix.look = fix.choices = fix.same = fix.offers = null;
  fix.cleared.length = 0;
  fix.status = 500;
  fix.detail = 'disk full';
  fix.fail = false;
  fix.hold = null;
  fix.sightings = undefined;
  fix.after = null;
  fix.holdSeason = null;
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
    if (u.pathname === '/web/api/season') {
      if (fix.holdSeason) await fix.holdSeason;
      return res(200, seasonFor(who));
    }
    if (u.pathname.startsWith('/api/v1/corrections')) {
      if (who.role !== 'admin') return res(403, { detail: "this is a read-only share key: it can't do that" });
      if (fix.old) return res(404, { detail: 'Not Found' });
      if (u.pathname === '/api/v1/corrections/choices') return res(200, { choices: fix.choices ?? CHOICES, learns: true });
      if (u.pathname === '/api/v1/corrections/look') {
        if (!fix.look) return res(405, { detail: 'Method Not Allowed' });
        const a = fix.look(JSON.parse(init.body).target);
        return a?.detail ? res(404, a) : res(200, a);
      }
      if (u.pathname === '/api/v1/corrections' && init.method === 'POST') {
        const body = JSON.parse(init.body);
        fix.saved.push(body);
        if (fix.hold) await fix.hold;
        if (fix.fail) return res(fix.status, { detail: fix.detail });
        if (fix.after) {
          fix.after();
          return res(201, { correction_id: fix.saved.length, label: body.label, name: body.label, photos: 1, boxes: 1 });
        }
        const t = body.target.card ?? { group: body.target.from };
        const at = (v: any[]) => (body.target.photo_id ? v[4] === body.target.photo_id : v[0] === t.start);
        const i = t.group ? (LOG[t.group] ?? []).findIndex(at) : -1;
        if (i >= 0) {
          const [v] = LOG[t.group].splice(i, 1);
          if (!LOG[t.group].length) delete LOG[t.group];
          if (!['none', 'person', 'vehicle'].includes(body.label)) (LOG[body.label] ??= []).push([...v.slice(0, 6), 'checked', v[7]]);
        }
        return res(201, { correction_id: fix.saved.length, label: body.label, name: 'Doe', photos: 1, boxes: 1, undone: false, ...(fix.same ? { same: fix.same } : {}), ...(fix.offers ? { same_id: fix.saved.length } : {}), message: 'Saved: this photo now counts as doe. The server learns from it: photos that look like this one get checked again in the background.' });
      }
    }
    if (u.pathname.startsWith('/api/v1/objects/offers/')) {
      const a = fix.offers!.length > 1 ? fix.offers!.shift() : fix.offers![0];
      return a === 'fail' ? res(500, {}) : res(200, a);
    }
    if (u.pathname.startsWith('/api/v1/objects/')) {
      fix.cleared.push([init.method, u.pathname, init.body ? JSON.parse(init.body).det_ids : undefined]);
      return init.method === 'DELETE' ? res(204, null) : res(201, { batch: 5, photos: 1 });
    }
    if (u.pathname.startsWith('/web/api/teach/crop/')) return u.pathname.endsWith('/903') ? res(404, {}) : res(200, 'img');
    if (u.pathname === '/api/v1/visits') return res(200, [{ visit_id: 7, property_id: 1, start_ts: '2026-11-15T01:28:00', end_ts: '2026-11-15T01:36:00', photos: 3, animals_max: { raccoon: 2 }, bucks: 0, does: 0, cameras: ['cam-a'] }, { visit_id: 8, property_id: 1, start_ts: '2026-11-15T05:00:00', end_ts: '2026-11-15T05:10:00', photos: 2, animals_max: { raccoon: 1, doe: 1 }, bucks: 0, does: 1, cameras: ['cam-a'] }]);
    if (u.pathname === '/api/v1/sightings' && fix.sightings !== undefined) return fix.sightings === null ? res(500, {}) : res(200, fix.sightings);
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

const posts = () => calls.filter((c) => c.url.endsWith('/api/v1/corrections') && c.init.method === 'POST');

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
      for (let i = 0; i < 6; i++) await flushPromises();
    }
    for (let i = 0; i < 12; i++) await flushPromises();
    expect(fix.saved.map((b) => [b.target.card.group, b.label])).toEqual([['buck', 'doe'], ['doe', 'fawn'], ['fawn', 'buck']]);
    expect(w.findAll('.gallery .cardbox')[0].text()).toContain('Buck');
    expect(w.find('[data-test="fix-saving"]').exists()).toBe(false);
  });

  test('a fix the server refuses: the card goes back and says so, and Try again saves the same choice', async () => {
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
    expect(nav.toasts).toEqual([]);
    expect(box.find('[data-test="fix-failed"]').text()).toContain('Not saved: Doe. The server had a problem');
    expect(w.findAll('[data-test="fix-failed"]')).toHaveLength(1);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    // a busy server's own sentence, not its number
    fix.status = 503;
    fix.detail = 'Not saved, and nothing was changed: the server is busy checking photos. Try again in a minute';
    await box.find('[data-test="fix-retry"]').trigger('click');
    for (let i = 0; i < 8; i++) await flushPromises();
    expect(box.find('[data-test="fix-failed"] p').text()).toBe('Not saved: Doe. The server is busy checking photos. Try again in a minute.');
    fix.fail = false;
    await box.find('[data-test="fix-retry"]').trigger('click');
    for (let i = 0; i < 8; i++) await flushPromises();
    expect(w.find('[data-test="fix-failed"]').exists()).toBe(false);
    expect(w.findAll('.gallery .cardbox')[0].text()).toContain('Doe');
    expect(fix.saved.map((b) => b.label)).toEqual(['doe', 'doe', 'doe']);
  });

  test('a photo that is gone: trying again cannot help, so a message says why', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    Object.assign(fix, { fail: true, status: 404, detail: 'nothing to fix there any more' });
    await w.find('[data-test="fix-sheet"] [data-label="doe"]').trigger('click');
    for (let i = 0; i < 8; i++) await flushPromises();
    expect(w.find('[data-test="fix-failed"]').exists()).toBe(false);
    expect(nav.toasts).toEqual(['Not saved: Doe. nothing to fix there any more']);
    expect(w.findAll('.gallery .cardbox')[0].text()).toContain('Very likely buck');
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
  test('asks which one is wrong: Buck fixes only the buck in the visit, All of them every deer in it', async () => {
    await pair(manualPairing(URL_, 'test-token'));
    const card = { group: 'deer_all', start: '2026-11-14T06:40:00', end: '2026-11-14T06:52:00', cameras: ['cam-a'] };
    const w = mount(FixAnimalSheet, { props: { target: { card }, from: null, most: 2, what: 'This visit', kinds: ['buck', 'doe'] } });
    for (let i = 0; i < 4; i++) await flushPromises();
    const which = w.find('[data-test="fix-which"]');
    expect(which.text()).toContain('Which one is wrong?');
    expect(which.findAll('button').map((b) => [b.text(), b.attributes('aria-pressed')])).toEqual([
      ['Buck', 'false'], ['Doe', 'false'], ['All of them', 'true'],
    ]);
    await which.find('[data-kind="buck"]').trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.find('[data-label="buck"]').attributes('disabled')).toBeDefined();
    expect(w.text()).toContain('The buck in this visit will count as what you pick');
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

/** A newer server's picker: Not an animal with its hint, the usual ones, the rest marked more. */
const NEW = [
  { label: 'none', name: 'Not an animal', group: 'none', hint: 'stump, salt block, branch' },
  ...['buck', 'doe'].map((l) => ({ label: l, name: l === 'buck' ? 'Buck' : 'Doe', group: 'deer' })),
  { label: 'turkey', name: 'Turkey', group: 'animal' },
  { label: 'black_bear', name: 'Black bear', group: 'animal', more: true },
  { label: 'bobcat', name: 'Bobcat', group: 'animal', more: true },
  { label: 'person', name: 'Person', group: 'people', more: true },
];
const LOOK = { photos: 3, start: '2026-11-14T08:00:00', end: '2026-11-14T08:12:00', boxes: 3, most: 1, labels: [{ label: 'doe', name: 'Doe', boxes: 3 }], now: 'doe', others: [{ label: 'turkey', name: 'Turkey', most: 7 }] };
async function sheet(props: any = {}) {
  await pair(manualPairing(URL_, 'test-token'));
  const w = mount(FixAnimalSheet, { props: { target: { card: { group: 'doe', start: 'a', cameras: ['cam-a'] } }, from: 'doe', most: 1, what: 'This visit', photo: 12, ...props } });
  mounted.push(w);
  for (let i = 0; i < 6; i++) await flushPromises();
  return w;
}
const names = (w: any) => w.findAll('.pick').map((b: any) => b.attributes('data-label') ?? 'MORE');

describe('the picker on a newer server', () => {
  test('Not an animal on top with its hint, the usual ones, the rest behind More animals, opening in place', async () => {
    fix.choices = NEW;
    fix.look = () => LOOK;
    const w = await sheet();
    expect(names(w)).toEqual(['none', 'buck', 'doe', 'turkey', 'MORE']);
    expect(w.get('.pick.none').text()).toContain('stump, salt block, branch');
    await w.get('[data-test="fix-more"]').trigger('click');
    expect(names(w)).toEqual(['none', 'buck', 'doe', 'turkey', 'MORE', 'black_bear', 'bobcat', 'person']);
    expect(w.get('[data-test="fix-more"]').attributes('aria-expanded')).toBe('true');
  });

  test('the animal shown now is never behind More animals, by the card or by the server', async () => {
    fix.choices = NEW;
    fix.look = () => ({ ...LOOK, now: null, labels: [{ label: 'black_bear', name: 'Black bear' }, { label: 'doe', name: 'Doe' }] });
    const w = await sheet({ from: 'bobcat' });
    expect(names(w)).toEqual(['none', 'buck', 'doe', 'turkey', 'black_bear', 'bobcat', 'MORE']);
    // they differ: every choice makes sense
    expect(w.findAll('.pick[disabled]')).toHaveLength(0);
  });

  test('says what it covers; Only this photo asks again and fixes just that one; the other animals are named', async () => {
    fix.choices = NEW;
    fix.look = (t) => (t.photo_id ? { ...LOOK, photos: 1 } : LOOK);
    const w = await sheet();
    expect(w.get('[data-test="fix-scope"]').text()).toBe('This changes the doe in the whole visit: 3 photos, 8:00 AM to 8:12 AM. Also in these photos, not changed: 7 turkeys.');
    await w.get('[data-only="1"]').trigger('click');
    expect(w.get('[data-label="buck"]').attributes('disabled')).toBeDefined(); // not before it's known what it changes
    for (let i = 0; i < 4; i++) await flushPromises();
    expect(w.get('[data-test="fix-scope"]').text()).toBe('This changes the doe in this photo only. Also in this photo, not changed: 7 turkeys.');
    await w.get('[data-label="buck"]').trigger('click');
    expect(w.emitted('pick')![0][0]).toEqual({ target: { photo_id: 12, from: 'doe' }, label: 'buck', group: 'deer', name: 'Buck', looked: true });
  });

  test('the number alone: the animal it is now can be picked once the number is another', async () => {
    fix.choices = NEW;
    fix.look = () => ({ ...LOOK, most: 3 });
    const w = await sheet();
    const doe = w.get('[data-label="doe"]');
    expect(doe.attributes('disabled')).toBeDefined();
    await w.get('[data-test="fix-count"]').setValue('2');
    expect(doe.attributes('disabled')).toBeUndefined();
    await doe.trigger('click');
    expect(w.emitted('pick')![0][0]).toMatchObject({ label: 'doe', count: 2 });
  });

  test('nothing to fix there any more: the server says so, and there is nothing to tap but Close', async () => {
    fix.look = () => ({ detail: 'nothing to fix there any more' });
    const w = await sheet();
    expect(w.get('[data-test="fix-error"]').text()).toBe('Nothing to fix there any more.');
    expect(w.findAll('.pick')).toHaveLength(0);
    expect(w.find('[data-test="fix-close"]').exists()).toBe(true);
  });

  test.each([['nothing', null], ['a word', 'x'], ['no photos', { photos: 0 }], ['odd numbers', { photos: '3', most: -1 }]])('an odd answer (%s): the full list and the card’s own words, as before', async (_n, a) => {
    fix.look = () => a;
    const w = await sheet();
    expect(names(w)).toHaveLength(CHOICES.length);
    expect(w.find('[data-test="fix-more"]').exists()).toBe(false);
    expect(w.find('[data-test="fix-scope"]').exists()).toBe(false);
    expect(w.text()).toContain('This visit will count as what you pick');
    expect(w.get('[data-label="doe"]').attributes('disabled')).toBeDefined();
  });
});

describe('two animals in one photo', () => {
  const open2 = async (i: number) => {
    // a buck and a turkey in the same photo, at the same minute
    LOG.turkey = [['2026-11-14T06:40:00', '2026-11-14T06:52:00', 7, 'cam-a', 11, 0.9, 'model', 40]];
    fix.look = () => ({ ...LOOK, photos: 1 });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="shot"]')[i].trigger('click');
    for (let k = 0; k < 4; k++) await flushPromises();
    return w;
  };
  const tap = async (sel: string) => {
    (document.querySelector(sel) as HTMLButtonElement).click();
    for (let k = 0; k < 4; k++) await flushPromises();
  };
  const cards = (w: any) => w.findAll('.gallery .cardbox').map((b: any) => b.find('.cap b').text().replace(/\W+$/, '')).sort();

  test('the right card changes, saves and goes back; fixing it again is about that fix alone', async () => {
    const w = await open2(1); // the turkeys
    await tap('[data-test="viewer-wrong"]');
    holdPosts();
    await tap('[data-test="viewer-fix"] [data-label="raccoon"]');
    expect(cards(w)).toEqual(['Buck', 'Doe', 'Raccoon']);
    const busy = w.findAll('.gallery .cardbox').filter((b: any) => b.find('[data-test="fix-saving"]').exists());
    expect(busy.map((b: any) => b.find('.cap b').text())).toEqual([expect.stringContaining('Raccoon')]);
    expect(document.querySelector('[data-test="viewer-saving"]')).not.toBeNull();
    fix.fail = true;
    release();
    for (let k = 0; k < 6; k++) await flushPromises();
    expect(cards(w)).toEqual(['Buck', 'Doe', 'Turkey']);
    expect(document.querySelector('[data-test="viewer"] .cap')?.textContent).toMatch(/^\s*Turkey ·/);
    expect(document.querySelector('[data-test="viewer-failed"]')?.textContent).toContain('Not saved: Raccoon.');
    fix.fail = false;
    await tap('[data-test="viewer-retry"]');
    for (let k = 0; k < 6; k++) await flushPromises();
    expect(document.querySelector('[data-test="viewer-failed"]')).toBeNull();
    expect(cards(w)).toEqual(['Buck', 'Doe', 'Raccoon']);
    await tap('[data-test="viewer-wrong"]');
    await tap('[data-test="viewer-fix"] [data-label="coyote"]');
    expect(fix.saved.map((b) => b.target)).toEqual([{ photo_id: 11, from: 'turkey' }, { photo_id: 11, from: 'turkey' }, { correction_id: 2 }]);
  });

  test('the deer of that photo: the turkeys keep their card, and the spinner is on the deer', async () => {
    const w = await open2(0);
    await tap('[data-test="viewer-wrong"]');
    holdPosts();
    await tap('[data-test="viewer-fix"] [data-label="raccoon"]');
    const busy = w.findAll('.gallery .cardbox').filter((b: any) => b.find('[data-test="fix-saving"]').exists());
    expect(busy.map((b: any) => b.find('.cap b').text())).toEqual([expect.stringContaining('Raccoon')]);
    expect(cards(w)).toEqual(['Doe', 'Raccoon', 'Turkey']);
    release();
    for (let k = 0; k < 6; k++) await flushPromises();
    expect(fix.saved[0].target).toEqual({ photo_id: 11, from: 'buck' });
  });

  test('a card of all deer (not told apart) asks for the deer only, never every animal in the photo', async () => {
    LOG.deer = [['2026-11-14T12:00:00', '2026-11-14T12:00:00', 1, 'cam-a', 21, 0.9, 'model', 40]];
    LOG.fawn = [['2026-11-14T12:00:00', '2026-11-14T12:00:00', 1, 'cam-a', 21, 0.9, 'model', 40]];
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    const i = w.findAll('[data-test="shot"]').findIndex((b: any) => / \+ /.test(b.text()));
    expect(i).toBeGreaterThan(-1);
    await w.findAll('[data-test="shot"]')[i].trigger('click');
    for (let k = 0; k < 4; k++) await flushPromises();
    await tap('[data-test="viewer-wrong"]');
    await tap('[data-test="viewer-fix"] [data-label="raccoon"]');
    expect(fix.saved[0].target).toEqual({ photo_id: 21, from: 'deer_all' });
  });
});

describe('after Not an animal: more photos of the same thing', () => {
  const ph = (n: number, sure = true, object_id = 3) => ({ det_id: 900 + n, photo_id: 50 + n, object_id, ts: `2026-11-0${n}T10:49:00`, sure });
  const none = async (same: any) => {
    fix.same = same;
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="fix-open"]')[1].trigger('click');
    for (let i = 0; i < 4; i++) await flushPromises();
    await w.get('[data-test="fix-sheet"] [data-label="none"]').trigger('click');
    for (let i = 0; i < 10; i++) await flushPromises();
    return w;
  };

  test('offered where the card was; only the sure ones with a picture are picked; cleared by thing, with Undo', async () => {
    const w = await none({ total: 5, photos: [ph(1), ph(2, false), ph(3), ph(4, true, 4), null, { det_id: 'x' }, ph(1)] });
    const panel = w.get('[data-test="same"]');
    expect(panel.text()).toContain('5 more photos may show the same thing. Clear them too?');
    expect(panel.element.previousElementSibling).toBe(w.findAll('.gallery .cardbox')[0].element);
    const on = () => panel.findAll('.tile').filter((b: any) => b.attributes('aria-pressed') === 'true').map((b: any) => b.attributes('data-det'));
    expect(on()).toEqual(['901', '904']);
    expect(panel.get('[data-det="903"]').attributes('disabled')).toBeDefined();
    // each photo is a card with its own button inside
    expect(panel.findAll('.card')).toHaveLength(4);
    expect(panel.findAll('.card').every((c: any) => c.find('[data-test="same-open"]').exists())).toBe(true);
    // the whole photo, and back: the offer is as it was
    await panel.get('[data-det="901"]').trigger('click');
    await panel.get('[data-test="same-open"]').trigger('click');
    await flushPromises();
    expect(document.querySelector('[data-test="viewer"]')).not.toBeNull();
    expect(document.querySelector('[data-test="viewer-wrong"]')).toBeNull();
    nav.back[nav.back.length - 1]();
    await flushPromises();
    expect(on()).toEqual(['904']);
    await panel.get('[data-det="902"]').trigger('click');
    expect(panel.get('[data-test="same-clear"]').text()).toBe('Clear 2 photos');
    await panel.get('[data-test="same-clear"]').trigger('click');
    for (let i = 0; i < 10; i++) await flushPromises();
    expect(w.find('[data-test="same"]').exists()).toBe(false);
    expect(fix.cleared).toEqual([
      ['POST', '/api/v1/objects/3/clear', [902]],
      ['POST', '/api/v1/objects/4/clear', [904]],
      ['DELETE', '/api/v1/objects/cleared/5', undefined],
      ['DELETE', '/api/v1/objects/cleared/5', undefined],
    ]);
    expect(nav.toasts).toEqual(['2 photos cleared. They don’t count as an animal any more.', '2 photos count again.']);
  });

  test('only photos shown can be cleared: past six, Show all picks the rest; No closes it', async () => {
    const w = await none({ total: 8, photos: [1, 2, 4, 5, 6, 7, 8].map((n) => ph(n)) });
    expect(w.get('[data-test="same-clear"]').text()).toBe('Clear 6 photos');
    await w.get('[data-test="same-all"]').trigger('click');
    await flushPromises();
    expect(w.get('[data-test="same-clear"]').text()).toBe('Clear 7 photos');
    await w.get('[data-test="same-no"]').trigger('click');
    expect(w.find('[data-test="same"]').exists()).toBe(false);
    expect(fix.cleared).toEqual([]);
  });

  test.each([['an older server', null], ['nothing found', { total: 0, photos: [] }], ['junk', { total: 'x', photos: 'y' }]])('%s: nothing is shown', async (_n, same) => {
    const w = await none(same);
    expect(fix.saved).toHaveLength(1);
    expect(w.find('[data-test="same"]').exists()).toBe(false);
  });

  describe('looked for behind the save (same_id)', () => {
    const asks = () => calls.filter((c) => c.url.includes('/objects/offers/')).length;
    const W = { state: 'working' };
    const R = { state: 'ready', same: { total: 1, photos: [ph(1)] } };
    const wait = async (s: number) => {
      for (let i = 0; i < s; i++) {
        await vi.advanceTimersByTimeAsync(1000);
        await flushPromises();
      }
    };
    const start = async (offers: any[]) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
      fix.offers = offers;
      const w = await none(null);
      expect(fix.saved).toHaveLength(1);
      expect(w.find('[data-test="same"]').exists()).toBe(false);
      return w;
    };

    test('asked every second; shown when it is ready, then not asked again', async () => {
      const w = await start([W, W, R]);
      await wait(2);
      expect(w.find('[data-test="same"]').exists()).toBe(false);
      await wait(1);
      expect(w.get('[data-test="same"]').text()).toContain('1 more photo may show the same thing');
      await wait(5);
      expect(asks()).toBe(3);
    });

    test.each([
      ['never ready', [W], 20],
      ['nothing found', [{ state: 'none' }], 1],
      ['a server that fails', ['fail'], 1],
      ['junk', [{ state: 'ready', same: 'x' }], 1],
    ])('%s: nothing is shown and nothing is said', async (_n, offers, n) => {
      const w = await start(offers as any[]);
      await wait(25);
      expect(asks()).toBe(n);
      expect(w.find('[data-test="same"]').exists()).toBe(false);
      expect(nav.toasts).toEqual([]);
    });

    test('another day, or leaving the screen: not shown there, and not asked for any more', async () => {
      const w = await start([W, R]);
      await wait(1);
      await tapDay(w, '2026-11-15');
      await wait(5);
      expect(asks()).toBe(1);
      expect(w.find('[data-test="same"]').exists()).toBe(false);
    });

    test('another fix ends the wait for the one before', async () => {
      const w = await start([W]);
      await wait(1);
      await w.findAll('[data-test="fix-open"]')[0].trigger('click');
      await flushPromises();
      await vi.advanceTimersByTimeAsync(0);
      let go = () => {};
      fix.hold = new Promise<void>((r) => (go = r));
      await w.get('[data-test="fix-sheet"] [data-label="doe"]').trigger('click');
      const n = asks();
      await wait(5);
      expect(asks()).toBe(n);
      go();
    });
  });

  test('in the viewer: under the photo; Back closes the offer first', async () => {
    fix.same = { total: 1, photos: [ph(1)] };
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="shot"]')[1].trigger('click');
    for (const sel of ['[data-test="viewer-wrong"]', '[data-test="viewer-fix"] [data-label="none"]']) {
      for (let i = 0; i < 4; i++) await flushPromises();
      (document.querySelector(sel) as HTMLButtonElement).click();
    }
    for (let i = 0; i < 8; i++) await flushPromises();
    expect(document.querySelector('[data-test="viewer-same"]')?.textContent).toContain('1 more photo may show the same thing. Clear it too?');
    nav.back[nav.back.length - 1]();
    await flushPromises();
    expect(document.querySelector('[data-test="viewer-same"]')).toBeNull();
    expect(document.querySelector('[data-test="viewer"]')).not.toBeNull();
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

describe('every photo of a visit', () => {
  // the owner's night: four does at once from 12:15 AM, and a buck at 12:24 AM that the model took for a doe
  const at = (m: number) => `2026-11-14T00:${m}:00`;
  const row = (id: number, m: number, count = 1, label = 'doe') => ({ photo_id: id, visit_id: 9, ts: at(m), camera: 'cam-a', label, count, confidence: 0.7, id_source: 'model' });
  const NIGHT = () => [row(35, 24), row(34, 21), row(33, 19, 4), row(32, 17, 2), row(31, 15)]; // newest first, as the server lists them
  const night = (n: number | undefined = 5) => {
    LOG.doe = [[at(15), at(24), 4, 'cam-a', 33, 0.7, 'model', 40, n], ['2026-11-14T17:10:00', '2026-11-14T17:10:00', 3, 'cam-a', 12, 0.95, 'model', 41, 1]];
    delete LOG.buck;
    LOG.turkey[0][8] = 1;
    fix.sightings = NIGHT();
  };
  const settle = async (n = 8) => {
    for (let i = 0; i < n; i++) await flushPromises();
  };
  const $ = (sel: string) => document.querySelector(sel) as HTMLElement | null;
  const tap = async (sel: string) => {
    $(sel)!.click();
    await settle();
  };
  const openNight = async (key = 'test-token') => {
    await pair(manualPairing(URL_, key));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="shot"]')[0].trigger('click');
    await settle();
    return w;
  };
  const cardText = (w: any, i = 0) => w.findAll('.gallery .cardbox')[i].text();
  const count = () => $('[data-test="viewer-count"]')?.textContent;
  const listCalls = () => calls.filter((c) => c.url.includes('/api/v1/sightings'));

  test('the card says how many; it opens on its best photo and goes through that visit only, oldest first', async () => {
    night();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    expect(w.findAll('[data-test="shot-photos"]').map((x: any) => x.text())).toEqual(['5 photos']); // not on single-photo visits
    expect(listCalls()).toHaveLength(0); // nothing asked for before a card is opened
    await w.findAll('[data-test="shot"]')[0].trigger('click');
    await settle();
    expect(listCalls().map((c) => new URL(c.url).search)).toEqual(['?from=2026-11-14T00%3A15%3A00&to=2026-11-14T00%3A24%3A01&cameras=cam-a&limit=10000']);
    expect(count()).toBe('Photo 3 of 5');
    expect($('[data-test="viewer-words"]')!.textContent).toBe('Probably doe · 4 does at once');
    expect($('[data-test="viewer"]')!.textContent).toContain('12:19 AM');
    expect($('[data-test="viewer-visits"]')!.textContent).toContain('Visit 1 of 3');
    await tap('[data-test="viewer-next"]');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await settle();
    expect(count()).toBe('Photo 5 of 5');
    expect($('[data-test="viewer-next"]')).toBeNull(); // the visit ends here; another visit is its own button
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }));
    await settle();
    expect(count()).toBe('Photo 5 of 5');
    await tap('[data-test="viewer-next-visit"]');
    expect($('[data-test="viewer-visits"]')!.textContent).toContain('Visit 2 of 3');
    expect(count()).toBeUndefined(); // one photo: no "1 of 1", no arrows
    expect($('[data-test="viewer-next"]')).toBeNull();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    await settle();
    expect(count()).toBe('Photo 3 of 5'); // back on its best photo, not asked for again
    expect(listCalls()).toHaveLength(1);
    // the strip: tap a small picture
    ($('[data-test="viewer-strip"]')!.querySelectorAll('button')[0] as HTMLElement).click();
    await settle();
    expect(count()).toBe('Photo 1 of 5');
  });

  test('Buck on the 12:24 photo: only that photo; the card is Buck + Doe at once, the counts follow, the photo stays', async () => {
    night();
    fix.look = (t) => ({ photos: 1, start: at(24), end: at(24), boxes: 1, most: 1, labels: [{ label: 'doe', name: 'Doe' }], now: 'doe', others: [], t });
    fix.after = () => {
      LOG.buck = [[at(24), at(24), 1, 'cam-a', 35, 1, 'checked', 40, 1]];
      LOG.doe[0] = [at(15), at(21), 4, 'cam-a', 33, 0.7, 'model', 40, 4];
    };
    const w = await openNight();
    await tap('[data-test="viewer-strip"] button:last-child');
    expect(count()).toBe('Photo 5 of 5');
    expect($('[data-test="viewer-only"]')!.textContent).toBe('Changes only this photo');
    await tap('[data-test="viewer-wrong"]');
    expect($('[data-test="fix-scope"]')!.textContent).toContain('This changes the doe in this photo only.');
    expect($('[data-test="fix-scope-pick"]')).toBeNull();
    holdPosts();
    await tap('[data-test="viewer-fix"] [data-label="buck"]');
    // before the server has answered
    expect(cardText(w)).toContain('Buck + Doe · 12:15 AM–12:24 AM');
    expect(cardText(w)).toContain('5 photos');
    expect(chips(w).map((b: any) => b.text())).toEqual(['All 3', 'Deer (All) 2', 'Doe 2', 'Turkey 1', 'Buck 1']);
    expect(count()).toBe('Photo 5 of 5');
    expect($('[data-test="viewer-words"]')!.textContent).toBe('Checked by you: buck');
    expect($('[data-test="viewer-saving"]')).not.toBeNull();
    release();
    await settle();
    expect(fix.saved).toEqual([{ target: { photo_id: 35, from: 'doe' }, label: 'buck' }]);
    expect(count()).toBe('Photo 5 of 5');
    expect($('[data-test="viewer-saving"]')).toBeNull();
    // the other photos are still does
    await tap('[data-test="viewer-strip"] button:first-child');
    expect($('[data-test="viewer-words"]')!.textContent).toBe('Probably doe');
  });

  test('not saved: the card and the photo go back, said on that photo only, with Try again', async () => {
    night();
    const w = await openNight();
    await tap('[data-test="viewer-strip"] button:last-child');
    await tap('[data-test="viewer-wrong"]');
    fix.fail = true;
    await tap('[data-test="viewer-fix"] [data-label="buck"]');
    expect(cardText(w)).toContain('Doe · 12:15 AM–12:24 AM');
    expect(cardText(w)).not.toContain('Buck +');
    expect($('[data-test="viewer-words"]')!.textContent).toBe('Probably doe');
    expect($('[data-test="viewer-failed"]')!.textContent).toContain('Not saved: Buck.');
    await tap('[data-test="viewer-strip"] button:first-child');
    expect($('[data-test="viewer-failed"]')).toBeNull();
    await tap('[data-test="viewer-strip"] button:last-child');
    fix.fail = false;
    holdPosts();
    await tap('[data-test="viewer-retry"]');
    expect(cardText(w)).toContain('Buck + Doe');
    expect($('[data-test="viewer-words"]')!.textContent).toBe('Checked by you: buck');
    release();
  });

  test('Only this photo in the card’s own picker: the visit is Buck + Doe, not a buck', async () => {
    night();
    fix.look = (t) => ({ photos: t.photo_id ? 1 : 5, start: at(15), end: at(24), boxes: 5, most: 4, labels: [{ label: 'doe', name: 'Doe' }], now: 'doe', others: [] });
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    await w.findAll('[data-test="fix-open"]')[0].trigger('click');
    await settle();
    await w.get('[data-only="1"]').trigger('click');
    await settle();
    holdPosts();
    await w.get('[data-test="fix-sheet"] [data-label="buck"]').trigger('click');
    await settle();
    expect(cardText(w)).toContain('Buck + Doe · 12:15 AM–12:24 AM');
    expect(w.findAll('[data-test="fix-saving"]')).toHaveLength(1);
    release();
  });

  test.each([['fails', null], ['is junk', 'x'], ['is empty', []], ['has not the card’s own photo', [row(99, 16)]]])('the visit’s list %s: the card’s photo, which can be fixed, and Try again', async (_n, list) => {
    night();
    fix.sightings = list;
    const w = await openNight();
    expect($('[data-test="viewer-img"]')).not.toBeNull();
    expect($('[data-test="viewer-partial"]')!.textContent).toContain('other photos couldn’t be loaded');
    expect(($('[data-test="viewer-wrong"]') as HTMLButtonElement).disabled).toBe(false);
    fix.sightings = [null, 7, { photo_id: 'x' }, { ...row(36, 16), ts: 'soon' }, { ...row(37, 16), label: null }, { ...row(38, 16), count: -2, confidence: 'high' }, row(33, 19, 1, 'raccoon'), ...NIGHT()];
    await tap('[data-test="viewer-visit-retry"]');
    expect(count()).toBe('Photo 4 of 6'); // the junk rows are left out, the one with odd numbers isn't
    expect($('[data-test="viewer-partial"]')).toBeNull();
    expect(w.exists()).toBe(true);
  });

  // the list fails, the owner fixes the photo on screen, then Try again: the server's list has it as another animal, or
  // (Not an animal) not at all
  test.each([
    ['turkey', 'Turkey', () => [...NIGHT().filter((r) => r.photo_id !== 33), row(33, 19, 1, 'turkey')], 'Checked by you: turkey', 'Photo 3 of 5', '12:19 AM'],
    ['buck', 'Buck', () => [...NIGHT().filter((r) => r.photo_id !== 33), row(33, 19, 1, 'buck')], 'Checked by you: buck', 'Photo 3 of 5', '12:19 AM'],
    ['none', 'Not an animal', () => NIGHT().filter((r) => r.photo_id !== 33), 'Checked by you: no animal', 'Photo 3 of 5', '12:19 AM'],
    ['none', 'Not an animal', () => [], 'Checked by you: no animal', 'Photo 1 of 1', '12:19 AM'],
  ])('the list fails, the photo is fixed to %s, then Try again: the whole visit is there', async (label, _name, after, words, n, time) => {
    night();
    fix.look = (t) => ({ photos: 1, start: at(19), end: at(19), boxes: 1, most: 1, labels: [{ label: 'doe', name: 'Doe' }], now: 'doe', others: [], t });
    fix.sightings = null;
    await openNight();
    await tap('[data-test="viewer-wrong"]');
    await tap(`[data-test="viewer-fix"] [data-label="${label}"]`);
    expect($('[data-test="viewer-partial"]')).not.toBeNull();
    fix.sightings = after();
    await tap('[data-test="viewer-visit-retry"]');
    expect($('[data-test="viewer-partial"]')).toBeNull();
    expect(count()).toBe(n);
    expect($('[data-test="viewer-words"]')!.textContent).toBe(words);
    expect($('[data-test="viewer"]')!.textContent).toContain(time);
  });

  test('fixed, and still no list: the card’s photo with its fix, and Try again', async () => {
    night();
    fix.sightings = null;
    await openNight();
    await tap('[data-test="viewer-wrong"]');
    await tap('[data-test="viewer-fix"] [data-label="turkey"]');
    await tap('[data-test="viewer-visit-retry"]');
    expect($('[data-test="viewer-partial"]')!.textContent).toContain('Try again');
    expect($('[data-test="viewer"]')!.textContent).toContain('Checked by you: turkey');
  });

  test('a share key with photos: only the photos the server gave an id; no Wrong animal?', async () => {
    night(4);
    fix.sightings = NIGHT().map((r) => (r.photo_id === 34 ? { ...r, photo_id: null } : r));
    await openNight('chs_photos');
    expect(count()).toBe('Photo 3 of 4');
    expect($('[data-test="viewer-wrong"]')).toBeNull();
    expect($('[data-test="viewer-only"]')).toBeNull();
    expect(calls.some((c) => c.url.endsWith('/photos/34') || c.url.endsWith('/photos/34/thumb'))).toBe(false);
    expect(listCalls().every((c) => c.init.headers.Authorization === 'Bearer chs_photos' && !c.url.includes('chs_'))).toBe(true);
  });

  test('a share key without photos never asks for the list', async () => {
    night();
    await pair(manualPairing(URL_, 'chs_text'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    expect(w.findAll('[data-test="shot"]')).toHaveLength(0);
    expect(listCalls()).toHaveLength(0);
  });

  test('an older server (no count): swiping goes through the day’s cards as before, and nothing new is asked for', async () => {
    night();
    for (const vs of Object.values(LOG)) for (const v of vs) v.length = 8;
    const w = await openNight();
    expect(w.findAll('[data-test="shot-photos"]')).toHaveLength(0);
    expect($('[data-test="viewer"]')!.textContent).toContain('1 / 3');
    await tap('[data-test="viewer-next"]');
    expect($('[data-test="viewer"]')!.textContent).toContain('2 / 3');
    expect(listCalls()).toHaveLength(0);
    expect($('[data-test="viewer-visits"]')).toBeNull();
  });

  test('a visit of 1,200 photos: one list, a few small pictures, two large ones', async () => {
    night(1200);
    fix.sightings = Array.from({ length: 1200 }, (_, i) => ({ ...row(5000 + i, 15), ts: `2026-11-14T00:${15 + Math.floor(i / 150)}:${String(Math.floor((i % 150) / 2.5)).padStart(2, '0')}` }));
    LOG.doe[0][4] = 5600;
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-11-16T15:00:00Z'));
    await openNight();
    calls = calls.filter((c) => !c.url.includes('/thumb'));
    await vi.advanceTimersByTimeAsync(500);
    await settle(20);
    expect(count()).toBe('Photo 601 of 1,200');
    expect($('[data-test="viewer-strip"]')!.querySelectorAll('button').length).toBeLessThan(20);
    expect(calls.filter((c) => c.url.endsWith('/thumb')).length).toBeLessThan(20);
    expect(calls.filter((c) => /\/photos\/\d+$/.test(c.url)).length).toBe(3); // this one, the next and the one before
    expect(listCalls()).toHaveLength(1);
  });

  test('two photos fixed one after the other, the second not saved: it is a doe again, the first stays a buck', async () => {
    night(2);
    LOG.doe = [[at(15), at(24), 2, 'cam-a', 32, 0.7, 'model', 40, 2]];
    fix.sightings = [row(35, 24), row(32, 15, 2)];
    const w = await openNight();
    holdPosts();
    fix.after = () => (fix.fail = true); // the first is saved, then the server has a problem
    await tap('[data-test="viewer-wrong"]');
    await tap('[data-test="viewer-fix"] [data-label="buck"]');
    await tap('[data-test="viewer-next"]');
    await tap('[data-test="viewer-wrong"]');
    await tap('[data-test="viewer-fix"] [data-label="buck"]');
    expect(cardText(w)).toContain('Buck · 12:15 AM–12:24 AM');
    const season = calls.filter((c) => c.url.includes('/web/api/season')).length;
    fix.holdSeason = new Promise(() => {}); // before the server's own log is in
    release();
    await settle(20);
    expect($('[data-test="viewer-words"]')!.textContent).toBe('Probably doe');
    expect($('[data-test="viewer-failed"]')!.textContent).toContain('Not saved: Buck.');
    expect(cardText(w)).toContain('Buck + Doe · 12:15 AM–12:24 AM');
    // and the server's own log is asked for, for the one that was saved
    expect(calls.filter((c) => c.url.includes('/web/api/season')).length).toBe(season + 1);
  });

  test('the arrow keys in the picker are its own: “How many at once?” changes, the visit and the photo stay', async () => {
    night();
    await openNight();
    await tap('[data-test="viewer-wrong"]');
    const select = $('[data-test="viewer-fix"] select')!;
    for (const key of ['ArrowDown', 'ArrowRight']) select.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
    await settle();
    expect($('[data-test="viewer-fix"]')).not.toBeNull();
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await settle();
    expect($('[data-test="viewer-fix"]')).toBeNull();
    expect(count()).toBe('Photo 3 of 5');
  });

  test('on to another visit and back while the list is on its way: the photo on screen stays', async () => {
    night();
    const slow: ((v: any) => void)[] = [];
    fix.sightings = { then: (ok: any) => void slow.push(ok) };
    await openNight();
    await tap('[data-test="viewer-next-visit"]');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
    await settle();
    expect(slow).toHaveLength(2);
    slow[0](NIGHT());
    await settle();
    await tap('[data-test="viewer-next"]');
    expect(count()).toBe('Photo 4 of 5');
    slow[1](NIGHT());
    await settle();
    expect(count()).toBe('Photo 4 of 5');
  });

  test('the keyboard is on Close while a photo is open, and back on the card after', async () => {
    night();
    await pair(manualPairing(URL_, 'test-token'));
    const w = await show(ForecastSeasonPage);
    await tapDay(w, '2026-11-14');
    const card = w.findAll('[data-test="shot"]')[0].element as HTMLElement;
    document.body.appendChild(w.element); // on the page, so it can have the focus
    card.focus();
    expect(document.activeElement).toBe(card);
    card.click();
    await settle();
    expect(document.activeElement).toBe($('[data-test="viewer-close"]'));
    await tap('[data-test="viewer-next"]');
    await tap('[data-test="viewer-close"]');
    expect($('[data-test="viewer"]')).toBeNull();
    expect(document.activeElement).toBe(card);
  });
});
