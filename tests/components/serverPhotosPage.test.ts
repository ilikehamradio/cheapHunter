// The server shell's Photos screen: which visits make the galleries, and the shared photo card with "Wrong animal?"
// as a real button inside the card. Visits, cameras and photo ids are made up.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[] }));
vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: () => {},
  useBackButton: () => ({ unregister: () => {} }),
  useIonRouter: () => ({ push: (p: string) => nav.pushed.push(p) }),
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  alertController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
const season = vi.hoisted(() => ({ value: null as any, fail: null as any }));
vi.mock('../../src/lib/serverPhotos', async (orig) => {
  const real = await orig<any>();
  class FakeUrls {
    get = async () => 'blob:fake';
    drop() {}
    clear() {}
  }
  return {
    ...real,
    PhotoUrls: FakeUrls,
    getSeason: async () => {
      if (season.fail) throw season.fail;
      return season.value;
    },
  };
});

const visit = vi.hoisted(() => ({ photos: [] as any[], asked: 0 }));
vi.mock('../../src/lib/visitPhotos', async (orig) => ({ ...(await orig<any>()), getVisitPhotos: async () => (visit.asked++, visit.photos) }));

import SeasonShot from '../../src/components/SeasonShot.vue';
import { forecastServer } from '../../src/lib/forecastServer';
import { galleries, skippedLine } from '../../src/server/gallery';
import PhotosPage from '../../src/server/views/PhotosPage.vue';

const v = (start: string, o: object = {}) => ({ start, end: start, most: 1, cameras: ['A'], photo: Number(start.slice(8, 10)) * 100 + Number(start.slice(11, 13)), confidence: 0.9, checked: false, ...o });
const S = (o: object = {}) => ({
  groups: ['deer_all', 'buck', 'doe', 'raccoon', 'bear', 'other'],
  names: { deer_all: 'All deer', buck: 'Buck', doe: 'Doe', raccoon: 'Raccoon', bear: 'Black bear', other: 'Other' },
  log: {
    deer_all: [v('2026-12-01T07:00:00')],
    buck: [v('2026-12-01T07:00:00'), v('2026-12-05T17:30:00', { confidence: 0.4 }), v('2026-12-09T06:10:00', { confidence: 0.2, checked: true }), v('2026-12-10T06:10:00', { photo: null })],
    doe: [v('2026-12-02T08:00:00')],
    raccoon: [v('2026-12-03T01:00:00'), v('2026-12-04T02:00:00'), v('2026-12-06T03:00:00')],
    bear: [v('2026-12-07T04:00:00')],
    other: [v('2026-12-08T05:00:00')],
  },
  cameras: { A: 'Water hole' }, cameraProperty: {}, properties: [], first: '2026-12-01', last: '2026-12-10', covered: {}, tz: 'America/Denver', ...o,
});
const as = (role: 'admin' | 'share', scopes: string[] = []) =>
  (forecastServer.pairing = { url: 'https://forecast.example.com', token: role === 'admin' ? '' : 'chs_made_up_key', role, scopes, properties: null, cameras: null, pairedAt: 0, checkedAt: 0 } as any);

beforeEach(() => {
  season.value = S();
  season.fail = null;
  nav.pushed.length = 0;
  as('admin');
});

describe('which visits are shown', () => {
  test.each([undefined, null, {}, { groups: 'x', log: null }, { groups: ['buck'], log: { buck: 'none' } }, { groups: [], log: {} }])('junk %j: no galleries, no crash', (raw) => {
    expect(galleries(raw as any)).toEqual([]);
  });

  test('bucks first, then the rare visitors, rarest first; never does, all deer or "other"; unsure ones left out and counted', () => {
    const g = galleries(S() as any);
    expect(g.map((x) => x.group)).toEqual(['buck', 'bear', 'raccoon']);
    expect(g[0].cards.map((c) => c.start.slice(5, 10))).toEqual(['12-09', '12-01']); // newest first; checked by eye counts whatever the score
    expect(g[0].skipped).toBe(1);
    expect(g[0].cards.every((c) => c.photo != null)).toBe(true);
    expect(new Set(g.flatMap((x) => x.cards.map((c) => c.key))).size).toBe(g.flatMap((x) => x.cards).length);
    expect(skippedLine(g[0])).toBe('1 visit left out: the computer wasn’t sure it was a buck.');
    expect(skippedLine({ skipped: 3, noun: 'fox' })).toBe('3 visits left out: the computer wasn’t sure they were foxes.');
    expect(skippedLine({ skipped: 2, noun: 'turkey' })).toBe('2 visits left out: the computer wasn’t sure they were turkeys.');
    expect(skippedLine({ skipped: 0, noun: 'buck' })).toBe('');
  });
});

describe('Photos', () => {
  test('the owner sees the galleries with counts on the right, Upload, and a real "Wrong animal?" button in every card', async () => {
    const w = mount(PhotosPage);
    await flushPromises();
    expect(w.find('[data-test=gallery-buck]').text()).toMatch(/Buck visits\s*2/);
    expect(w.findAll('[data-test=shot]')).toHaveLength(6);
    const cards = w.findAll('.cardbox');
    for (const c of cards) {
      const b = c.find('[data-test=fix-open]');
      expect(b.exists()).toBe(true);
      expect(b.element.tagName).toBe('BUTTON');
      expect(b.element.parentElement).toBe(c.element); // inside the card's own box, after the caption
      expect(c.element.lastElementChild).toBe(b.element);
    }
    expect(w.find('[data-test=skipped-buck]').text()).toContain('Check them in Teach');
    await w.find('[data-test=photos-upload]').trigger('click');
    expect(nav.pushed).toEqual(['/forecast/upload']);
  });

  test('the picker opens under the card it belongs to, one at a time, and closes on a second tap', async () => {
    const w = mount(PhotosPage, { global: { stubs: { FixAnimalSheet: { template: '<div data-test="sheet" />' } } } });
    await flushPromises();
    const opens = w.findAll('[data-test=fix-open]');
    await opens[0].trigger('click');
    await opens[3].trigger('click');
    expect(w.findAll('[data-test=sheet]')).toHaveLength(1);
    await w.findAll('[data-test=fix-open]')[3].trigger('click');
    expect(w.findAll('[data-test=sheet]')).toHaveLength(0);
  });

  test('a guest with photos sees them without Upload, fixes or Teach; a guest without gets a plain note', async () => {
    as('share', ['forecast', 'activity', 'photos']);
    const w = mount(PhotosPage);
    await flushPromises();
    expect(w.findAll('[data-test=shot]')).toHaveLength(6);
    expect(w.find('[data-test=photos-upload]').exists()).toBe(false);
    expect(w.find('[data-test=fix-open]').exists()).toBe(false);
    expect(w.find('[data-test=skipped-buck]').text()).not.toContain('Teach');
    expect(w.text()).toContain('a person or a vehicle are never shared');
    as('share', ['forecast']);
    const w2 = mount(PhotosPage);
    await flushPromises();
    expect(w2.find('[data-test=photos-notallowed]').exists()).toBe(true);
    expect(w2.find('[data-test=shot]').exists()).toBe(false);
  });

  test('a visit of several photos: the viewer goes through all of them, Download and "Show this day" are about the one on screen', async () => {
    const p = (id: number, ts: string) => ({ id, ts, camera: 'A', labels: [{ label: 'buck', count: 1, confidence: 0.9, checked: false }] });
    visit.photos = [p(11, '2026-12-01T06:58:00'), p(107, '2026-12-01T07:00:00'), p(13, '2026-12-01T07:03:00')];
    visit.asked = 0;
    season.value = S({ groups: ['buck'], log: { buck: [v('2026-12-01T07:00:00', { start: '2026-12-01T06:58:00', end: '2026-12-01T07:03:00', photos: 3 })] } });
    const w = mount(PhotosPage, { attachTo: document.body });
    await flushPromises();
    await w.find('[data-test=shot]').trigger('click');
    await flushPromises();
    const at = (t: string) => document.querySelector<HTMLElement>(`[data-test=${t}]`);
    expect(visit.asked).toBe(1);
    expect(at('viewer-count')!.textContent).toBe('Photo 2 of 3'); // on the card's own photo
    at('viewer-next')!.click();
    await flushPromises();
    expect(at('viewer-count')!.textContent).toBe('Photo 3 of 3');
    expect(at('viewer-only')!.textContent).toMatch(/only this photo/i);
    at('viewer-day')!.click();
    expect(nav.pushed).toEqual(['/forecast/season?day=2026-12-01']);
    w.unmount();
  });

  test('an older server that doesn’t say how many photos a visit has: swiping goes through the visits, as before', async () => {
    visit.asked = 0;
    const w = mount(PhotosPage, { attachTo: document.body });
    await flushPromises();
    await w.find('[data-test=shot]').trigger('click');
    await flushPromises();
    expect(visit.asked).toBe(0);
    expect(document.querySelector('[data-test=viewer] .count')!.textContent).toBe('1 / 2');
    w.unmount();
  });

  test('many photos: 12 first, then more on a tap', async () => {
    season.value = S({ log: { buck: Array.from({ length: 40 }, (_, i) => v(`2026-11-${String((i % 28) + 1).padStart(2, '0')}T${String(i % 24).padStart(2, '0')}:00:00`, { photo: 1000 + i })) }, groups: ['buck'] });
    const w = mount(PhotosPage);
    await flushPromises();
    expect(w.findAll('[data-test=shot]')).toHaveLength(12);
    expect(w.find('[data-test=more-buck]').text()).toBe('Show 24 more (28 left)');
    await w.find('[data-test=more-buck]').trigger('click');
    expect(w.findAll('[data-test=shot]')).toHaveLength(36);
  });

  test.each([
    [S({ log: {}, groups: [], first: null, last: null }), 'No photos yet'],
    [S({ log: { doe: [v('2026-12-02T08:00:00')] }, groups: ['doe'] }), 'No bucks or less common visitors yet'],
  ])('nothing to show is said plainly', async (s, words) => {
    season.value = s;
    const w = mount(PhotosPage);
    await flushPromises();
    expect(w.find('[data-test=photos-empty]').text()).toContain(words);
  });

  test('the server can’t be read: a plain message', async () => {
    season.fail = new TypeError('Failed to fetch');
    const w = mount(PhotosPage);
    await flushPromises();
    expect(w.find('[data-test=photos-error]').text()).toMatch(/Couldn't reach the server/);
  });
});

test('the shared card without a photo has no "Wrong animal?" (nothing to judge from)', () => {
  const card = { ...v('2026-12-01T07:00:00', { photo: null }), group: 'buck', name: 'Buck', key: 'k', kinds: null };
  const w = mount(SeasonShot, { props: { card, urls: { get: async () => '', drop() {} } as any, named: true, cameras: 'Water hole', guest: false, fixable: true } });
  expect(w.find('[data-test=fix-open]').exists()).toBe(false);
});

describe('the viewer’s Show this day and Download', () => {
  const open = async () => {
    const w = mount(PhotosPage, { attachTo: document.body });
    await flushPromises();
    await w.findComponent(SeasonShot).find('button').trigger('click');
    await flushPromises();
    return w;
  };
  const q = (t: string) => document.querySelector<HTMLElement>(`[data-test=${t}]`);
  afterEach(() => {
    vi.unstubAllEnvs();
    document.body.innerHTML = '';
  });
  test('the owner on the server’s pages has both; the day opens in the Season log and the viewer closes', async () => {
    vi.stubEnv('VITE_SHELL', 'server');
    const w = await open();
    expect(q('viewer-download')?.getAttribute('download')).toMatch(/^photo-\d+-\d{12}\.jpg$/);
    q('viewer-day')!.click();
    await flushPromises();
    expect(nav.pushed.at(-1)).toMatch(/^\/forecast\/season\?day=2026-12-\d\d$/);
    expect(q('viewer')).toBeNull();
    w.unmount();
  });
  test('a guest has neither, and the phone app never has Download', async () => {
    vi.stubEnv('VITE_SHELL', 'server');
    as('share', ['forecast', 'activity', 'photos']);
    let w = await open();
    expect(q('viewer')).not.toBeNull();
    expect(q('viewer-download') ?? q('viewer-day')).toBeNull();
    w.unmount();
    document.body.innerHTML = '';
    vi.stubEnv('VITE_SHELL', '');
    as('admin');
    w = await open();
    expect(q('viewer')).not.toBeNull();
    expect(q('viewer-download')).toBeNull();
    w.unmount();
  });
});
