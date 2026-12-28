// The Gallery screen, its grid and the open photo, with a made-up server.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ pushed: [] as string[], leave: [] as (() => void)[], toasts: [] as string[] }));
vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidEnter: () => {},
  onIonViewWillLeave: (f: () => void) => nav.leave.push(f),
  onIonViewDidLeave: () => {},
  useBackButton: () => ({ unregister: () => {} }),
  useIonRouter: () => ({ push: (p: string) => nav.pushed.push(p) }),
  toastController: { create: async (o: any) => (nav.toasts.push(o.message), { present: async () => {}, onDidDismiss: async () => ({}) }) },
  alertController: { create: vi.fn() },
  IonRefresher: { render: () => null },
  IonRefresherContent: { render: () => null },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({
    props: ['title', 'onBack', 'noPadBottom'],
    setup: (p, { slots }) => () => h('div', [h('h1', p.title), slots.actions?.(), slots.default?.(), slots.overlay?.(), slots.footer?.()]),
  }),
}));
const out = vi.hoisted(() => ({ saved: [] as number[][], shared: [] as number[][] }));
vi.mock('../../src/composables/galleryActions', () => ({
  save: async (ps: any[], started: () => void) => (out.saved.push(ps.map((p) => p.id)), started()),
  share: async (ps: any[], started?: () => void) => (out.shared.push(ps.map((p) => p.id)), started?.()),
  saveOne: async (p: any) => out.saved.push([p.id]),
}));
const srv = vi.hoisted(() => ({ days: null as any, undated: 0, fail: null as any, photo: null as any, asked: [] as string[], props: null as any }));
vi.mock('../../src/lib/platform/http', async (orig) => {
  const real = await orig<any>();
  return {
    ...real,
    getJson: async (url: string) => {
      const u = new URL(url);
      srv.asked.push(u.pathname.replace('/api/v1', '') + u.search);
      if (u.pathname.endsWith('/properties')) return srv.props;
      if (srv.fail) throw srv.fail;
      const cams = u.searchParams.getAll('camera');
      const all: any[] = [];
      let id = 1;
      for (const [d, n] of srv.days) for (let i = 0; i < n; i++) all.push({ id: id++, ts: `${d}T06:41:00`, camera: id % 2 ? 'b' : 'a', size: 100 });
      for (let i = 0; i < srv.undated; i++) all.push({ id: id++, ts: null, camera: null });
      const mine = all.filter((p) => !cams.length || cams.includes(p.camera));
      if (u.pathname.endsWith('/days')) {
        const n = new Map<string, number>();
        for (const p of mine) if (p.ts) n.set(p.ts.slice(0, 10), (n.get(p.ts.slice(0, 10)) ?? 0) + 1);
        return { days: [...n], undated: mine.filter((p) => !p.ts).length };
      }
      const cur = u.searchParams.get('cursor'),
        until = u.searchParams.get('until');
      const at = cur ? Number(cur) : mine.findIndex((p) => !p.ts || p.ts.slice(0, 10) <= until!);
      return { photos: at < 0 ? [] : mine.slice(at, at + 200), next: at >= 0 && at + 200 < mine.length ? String(at + 200) : null };
    },
    getImage: async (url: string, o: any) => {
      srv.asked.push(new URL(url).pathname.replace('/api/v1', ''));
      expect(o.headers.Authorization).toContain('made-up-key');
      expect(url).not.toContain('made-up-key');
      return { blob: await srv.photo(url), headers: {} };
    },
  };
});

import { forecastServer } from '../../src/lib/forecastServer';
import { closeJob } from '../../src/lib/galleryOut';
import { HttpError } from '../../src/lib/platform/http';
import ForecastGalleryPage, { forgetGallery } from '../../src/views/ForecastGalleryPage.vue';

const as = (role: 'admin' | 'share' | null, scopes = ['photos', 'activity']) => {
  forecastServer.loaded = true;
  forecastServer.pairing = role && ({ url: location.origin.replace('null', 'https://forecast.example.com'), token: 'made-up-key', role, scopes, ...(scopes.includes('gallery') && role === 'share' ? { tier: 'privileged' } : {}), properties: null, cameras: null, pairedAt: 0, checkedAt: 0 } as any);
};
let w: ReturnType<typeof mount> | null = null;
const open = async () => {
  w = mount(ForecastGalleryPage, { attachTo: document.body });
  await flushPromises();
  await flushPromises();
  return w;
};
const has = (t: string) => !!document.querySelector(`[data-test="${t}"]`);
const el = (t: string) => document.querySelector<HTMLElement>(`[data-test="${t}"]`)!;
const tiles = () => [...document.querySelectorAll<HTMLElement>('[data-test="gallery-tile"]')];
const click = async (e: Element, o: object = {}) => (e.dispatchEvent(new MouseEvent('click', { bubbles: true, ...o })), await flushPromises());
const h1 = () => document.querySelector('h1')!.textContent;

beforeEach(() => {
  Object.assign(srv, { days: [['2026-11-03', 3], ['2026-11-02', 2]], undated: 1, fail: null, photo: async () => new Blob(['x']), asked: [], props: [{ property_id: 1, name: 'West Fork', cameras: [{ camera: 'a', name: 'North Feeder' }, { camera: 'b', name: 'Water hole' }] }] });
  nav.pushed.length = nav.leave.length = nav.toasts.length = out.saved.length = out.shared.length = 0;
  let n = 0;
  URL.createObjectURL = () => `blob:${++n}`;
  URL.revokeObjectURL = () => {};
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 390 });
  as('admin');
});
afterEach(async () => {
  w?.unmount();
  w = null;
  forgetGallery();
  closeJob();
  await flushPromises();
});

describe('who gets it', () => {
  test('no server: the way to connect one', async () => {
    as(null);
    await open();
    await click(el('connect-server'));
    expect(nav.pushed).toEqual(['/forecast/pair']);
    expect(srv.asked).toEqual([]);
  });
  test('a shared key: said plainly, nothing asked of the server, no buttons', async () => {
    as('share');
    await open();
    expect(has('gallery-not-owner')).toBe(true);
    expect(has('gallery-select')).toBe(false);
    expect(srv.asked).toEqual([]);
  });
  test('a Privileged key that may save: the notice on top, Select, Save and Share with its own line', async () => {
    as('share', ['gallery', 'save']);
    await open();
    expect(el('gallery-notice').textContent).toContain('personal use only');
    await click(el('gallery-select'));
    expect(el('gallery-note').textContent).toContain('For personal use');
    await click(tiles()[0]);
    await click(el('gallery-save-picked'));
    expect(out.saved).toEqual([[1]]);
  });
  test('a Privileged key that may only look: no Select, Save or Share anywhere, and no way to pick', async () => {
    as('share', ['gallery']);
    await open();
    expect(el('gallery-notice').textContent).toBeTruthy();
    expect(has('gallery-select')).toBe(false);
    const press = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    tiles()[0].dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    await click(tiles()[0], { shiftKey: true });
    expect(h1()).toBe('Gallery');
    expect(has('gallery-viewer')).toBe(true);
    for (const b of ['gallery-save', 'gallery-share', 'gallery-note', 'gallery-save-picked']) expect(has(b)).toBe(false);
    expect(has('gallery-zoom')).toBe(true);
  });
  test('Save taken off the key while picking stops it; the Gallery taken off clears the screen', async () => {
    as('share', ['gallery', 'save']);
    await open();
    await click(el('gallery-select'));
    forecastServer.pairing = { ...forecastServer.pairing!, scopes: ['gallery'] } as any;
    await flushPromises();
    expect(h1()).toBe('Gallery');
    expect(has('gallery-save-picked')).toBe(false);
    forecastServer.pairing = { ...forecastServer.pairing!, scopes: ['forecast'] } as any;
    await flushPromises();
    expect(tiles()).toHaveLength(0);
    expect(has('gallery-not-owner')).toBe(true);
  });
});

describe('the grid', () => {
  test('days newest first with their counts, no date last; pictures only by address in memory', async () => {
    await open();
    expect([...document.querySelectorAll('.day')].map((d) => d.querySelector('.title')!.textContent + ' ' + d.querySelector('.count')!.textContent)).toEqual([expect.stringMatching(/November 3.* 3$/), expect.stringMatching(/November 2.* 2$/), 'No date 1']);
    expect(el('gallery-count').textContent).toBe('6 photos');
    expect(tiles()).toHaveLength(6);
    expect(tiles().every((t) => t.querySelector('img')!.src.startsWith('blob:'))).toBe(true);
    expect(tiles()[0].getAttribute('aria-label')).toMatch(/^Photo, 6:41 AM, .*November 3.*, North Feeder$/);
    expect(tiles()[5].getAttribute('aria-label')).toBe('Photo, No date, No camera');
    expect(has('gallery-notice')).toBe(false);
  });
  test('fifty thousand photos: a few dozen tiles and one page', async () => {
    srv.days = Array.from({ length: 500 }, (_, i) => [new Date(Date.UTC(2026, 10, 1) - i * 864e5).toISOString().slice(0, 10), 100]);
    await open();
    expect(el('gallery-count').textContent).toBe('50,001 photos');
    expect(tiles().length).toBeLessThan(120);
    expect(srv.asked.filter((a) => a.startsWith('/gallery?')).length).toBeLessThanOrEqual(2);
  });
  test('none at all; none from this camera has a way back', async () => {
    srv.days = [];
    srv.undated = 0;
    await open();
    expect(has('gallery-empty')).toBe(true);
    expect(has('gallery-select')).toBe(false);
    w!.unmount();
    forgetGallery();
    srv.days = [['2026-11-03', 1]]; // only camera a
    await open();
    const s = el('gallery-cameras') as HTMLSelectElement;
    s.value = 'c:b';
    s.dispatchEvent(new Event('change'));
    await flushPromises();
    expect(has('gallery-no-match')).toBe(true);
    await click(el('gallery-no-match').querySelector('button')!);
    expect(tiles()).toHaveLength(1);
  });
  test('a camera: its photos, said on the page', async () => {
    await open();
    const s = el('gallery-cameras') as HTMLSelectElement;
    s.value = 'c:a';
    s.dispatchEvent(new Event('change'));
    await flushPromises();
    expect(srv.asked).toContain('/gallery/days?camera=a');
    expect(el('gallery-count').textContent).toBe('3 photos · North FeederShow all cameras');
    expect(tiles()).toHaveLength(3);
  });
  test('a damaged photo is its own tile’s trouble', async () => {
    srv.photo = async (u: string) => {
      if (u.includes('/2/')) throw new HttpError(415);
      return new Blob(['x']);
    };
    await open();
    expect(tiles().map((t) => t.classList.contains('bad'))).toEqual([false, true, false, false, false, false]);
    expect(has('gallery-trouble')).toBe(false);
  });
});

describe('when it doesn’t work', () => {
  test('no signal at the start: plain words and Retry', async () => {
    srv.fail = new TypeError('Failed to fetch');
    await open();
    expect(el('gallery-failed').textContent).toContain('No connection to your server');
    srv.fail = null;
    await click(el('gallery-retry'));
    expect(tiles()).toHaveLength(6);
    expect(has('gallery-failed')).toBe(false);
  });
  test('an older server says it needs an update; a key turned off leads to signing in', async () => {
    srv.fail = new HttpError(404);
    await open();
    expect(el('gallery-failed').textContent).toContain('needs an update');
    w!.unmount();
    srv.fail = new HttpError(401);
    await open();
    await click(el('gallery-failed').querySelector('button')!);
    expect(nav.pushed).toEqual(['/forecast/pair']);
  });
  test('left and opened again with no signal: what was here is here, and the trouble is said under it', async () => {
    await open();
    nav.leave.forEach((f) => f());
    w!.unmount();
    srv.fail = new TypeError('Failed to fetch');
    await open();
    expect(tiles()).toHaveLength(6);
    expect(has('gallery-trouble')).toBe(true);
  });
  test('another server or key: nothing of the last one shows', async () => {
    await open();
    nav.leave.forEach((f) => f());
    w!.unmount();
    forecastServer.pairing = { ...forecastServer.pairing!, token: 'other-made-up-key' };
    srv.fail = new TypeError('Failed to fetch');
    await open();
    expect(tiles()).toHaveLength(0);
  });
});

describe('picking several', () => {
  test('Select, taps, a whole day, the note by Share, Save', async () => {
    await open();
    await click(el('gallery-select'));
    expect(h1()).toBe('Pick photos');
    expect(el('gallery-note').textContent).toMatch(/Some states limit sharing.*Check your state’s regulations/);
    expect((el('gallery-save-picked') as HTMLButtonElement).disabled).toBe(true);
    await click(tiles()[3]);
    await click(document.querySelectorAll('[data-test="gallery-day"]')[0]);
    expect(h1()).toBe('4 selected');
    expect(tiles().map((t) => t.getAttribute('aria-checked'))).toEqual(['true', 'true', 'true', 'true', 'false', 'false']);
    await click(document.querySelectorAll('[data-test="gallery-day"]')[0]);
    expect(h1()).toBe('1 selected');
    await click(el('gallery-save-picked'));
    expect(out.saved).toEqual([[4]]);
    expect(h1()).toBe('Gallery');
    expect(has('gallery-viewer')).toBe(false);
  });
  test('Shift picks from the last one to here', async () => {
    await open();
    await click(el('gallery-select'));
    await click(tiles()[1]);
    await click(tiles()[4], { shiftKey: true });
    await click(el('gallery-share-picked'));
    expect(out.shared).toEqual([[2, 3, 4, 5]]);
  });
  test('a long press starts it with that photo, and the click after isn’t a tap', async () => {
    await open();
    vi.useFakeTimers();
    try {
      const e = new MouseEvent('pointerdown', { bubbles: true });
      Object.assign(e, { pointerType: 'touch', isPrimary: true, pointerId: 1 });
      tiles()[2].dispatchEvent(e);
      vi.advanceTimersByTime(500);
    } finally {
      vi.useRealTimers();
    }
    await click(tiles()[2]);
    expect(h1()).toBe('1 selected');
    expect(has('gallery-viewer')).toBe(false);
  });
  test('50 is the most: a bigger day adds none of itself, and the 51st says so', async () => {
    srv.days = [['2026-11-03', 49], ['2026-11-02', 51], ['2026-11-01', 2]];
    srv.undated = 0;
    await open();
    await click(el('gallery-select'));
    const days = () => document.querySelectorAll('[data-test="gallery-day"]');
    await click(days()[0]);
    expect(h1()).toBe('49 selected');
    await click(days()[1]);
    expect(nav.toasts.at(-1)).toMatch(/November 2.* has 51 photos.*50 is the most at once/);
    expect(h1()).toBe('49 selected');
    const more = tiles().filter((t) => t.dataset.day === '2026-11-02');
    await click(more[0]);
    await click(more[1]);
    expect(h1()).toBe('50 selected');
    expect(nav.toasts.at(-1)).toBe('You have 50 photos picked. 50 is the most at once.');
    await click(more[0]);
    expect(h1()).toBe('49 selected');
  });
});

describe('the open photo', () => {
  const key = async (k: string) => (window.dispatchEvent(new KeyboardEvent('keydown', { key: k })), await flushPromises());
  test('camera and time, next and previous to both ends, Save, Share, the note, close', async () => {
    await open();
    await click(tiles()[0]);
    expect(el('gallery-camera').textContent).toBe('North Feeder');
    expect(el('gallery-time').textContent).toMatch(/November 3.* · 6:41 AM/);
    expect(has('gallery-large')).toBe(true);
    expect(has('gallery-prev')).toBe(false);
    expect(has('gallery-note')).toBe(true);
    await click(el('gallery-next'));
    await key('ArrowRight');
    await key('ArrowRight');
    expect(el('gallery-time').textContent).toMatch(/November 2/);
    await click(el('gallery-save'));
    await click(el('gallery-share'));
    expect([out.saved, out.shared]).toEqual([[[4]], [[4]]]);
    await key('ArrowRight');
    await key('ArrowRight');
    expect(el('gallery-time').textContent).toBe('No date');
    expect(has('gallery-next')).toBe(false);
    await key('Escape');
    expect(has('gallery-viewer')).toBe(false);
    expect(tiles()).toHaveLength(6);
  });
  test('it sits in the app’s frame, so messages show over it', async () => {
    const frame = document.body.appendChild(document.createElement('ion-app'));
    await open();
    await click(tiles()[0]);
    expect(el('gallery-viewer').parentElement).toBe(frame);
    await key('Escape');
    frame.remove();
  });
  test('zoom by button; another photo starts whole again', async () => {
    await open();
    await click(tiles()[0]);
    HTMLElement.prototype.getBoundingClientRect = () => ({ left: 0, top: 0, width: 400, height: 300, right: 400, bottom: 300, x: 0, y: 0 }) as any;
    await click(el('gallery-zoom'));
    expect(el('gallery-photo').style.transform).toContain('scale(2.5)');
    await click(el('gallery-next'));
    expect(el('gallery-photo').style.transform).toContain('scale(1)');
  });
  test('gone, damaged or no signal: said on it, with Retry', async () => {
    let bad = true;
    srv.photo = async (u: string) => {
      if (u.endsWith('/1/full') && bad) throw new HttpError(404);
      return new Blob(['x']);
    };
    await open();
    await click(tiles()[0]);
    expect(el('gallery-wrong').textContent).toContain('isn’t in your photo storage any more');
    bad = false;
    await click(el('gallery-wrong').querySelector('button')!);
    expect(has('gallery-wrong')).toBe(false);
    expect(has('gallery-large')).toBe(true);
  });
  test('another page opens over it (a share from another app): the photo closes, and nothing is waiting behind', async () => {
    await open();
    await click(tiles()[0]);
    await click(el('gallery-next'));
    srv.days = [['2026-11-04', 1], ...srv.days]; // newer photos wait while it's open
    const n = history.length;
    const gone = vi.spyOn(history, 'back');
    history.pushState({}, '', '/forecast/upload'); // the router is on the next page already
    nav.leave.forEach((f) => f());
    await flushPromises();
    expect(has('gallery-viewer')).toBe(false);
    expect(gone).not.toHaveBeenCalled(); // Back here would leave the page that just opened
    expect([location.pathname, history.length]).toEqual(['/forecast/upload', n + 1]);
    expect(tiles().length).toBeGreaterThan(0);
    gone.mockRestore();
  });
});
