// The server shell's Teach: one photo at a time, its animals one after the other; answers only once the picture is on
// screen; a photo that can't be opened is passed over with nothing saved; Undo; an older server.
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h, onBeforeUnmount, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: (f: () => void) => onBeforeUnmount(f), useIonRouter: () => ({ push: vi.fn() }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
import TeachPage from '../../src/server/views/TeachPage.vue';

type Box = { id: number; photo: number; x?: number; same?: number[]; label?: string | null };
type Call = { method: string; path: string; body: any };
let calls: Call[] = [];
let boxes: Box[] = [];
let closed = new Set<number>(); // photos that can't be opened
let older = false;
let status: (c: Call) => number | undefined = () => undefined;
const state = () => ({ counts: {}, recommend_per_class: 30, good_per_class: 100, min_per_class: 5, can_train: false, head: 'starter', classes: ['buck', 'doe', 'turkey'], species_off: [], embedded: 50, to_embed: 0 });
const wire = (b: Box) => ({ det_id: b.id, photo_id: b.photo, guess: 'doe', guess_prob: 0.62, camera: 'Ridge', ts: '2026-11-03T06:41:00', label: b.label ?? null, ...(older ? {} : { x: b.x ?? 0.1, y: 0.2, w: 0.1, h: 0.3, same: b.same ?? [] }) });

function serve(c: Call): Response {
  const json = (body: unknown, s = 200) => new Response(JSON.stringify(body), { status: s, headers: { 'Content-Type': 'application/json' } });
  const forced = status(c);
  if (forced) return json({ detail: 'made up' }, forced);
  const u = new URL(c.path, 'http://x');
  const p = u.pathname.replace('/web/api/teach', '');
  const id = Number(p.split('/').pop());
  if (p === '/next') {
    const skip = older ? [] : (u.searchParams.get('skip_photos') ?? '').split(',').map(Number);
    const first = new Map<number, Box>();
    for (const b of boxes) if (!b.label && !skip.includes(b.photo) && !first.has(older ? b.id : b.photo)) first.set(older ? b.id : b.photo, b);
    return json({ crops: [...first.values()].slice(0, Number(u.searchParams.get('limit'))).map(wire) });
  }
  if (p.startsWith('/photo/')) return json({ crops: boxes.filter((b) => b.photo === id).map(wire), waiting: 0 });
  if (p.startsWith('/crop/')) {
    const b = boxes.find((x) => x.id === id);
    if (!b) return json({}, 404);
    if (closed.has(b.photo)) return json({ detail: 'no' }, older ? 500 : 503);
    return new Response(new Blob(['jpeg'], { type: 'image/jpeg' }), { headers: { 'Content-Type': 'image/jpeg', ...(older ? {} : { 'X-CHF-Area': '0,0,1,1' }) } });
  }
  if (p === '/label' || p.startsWith('/label/')) {
    const b = boxes.find((x) => x.id === (c.body?.det_id ?? id));
    if (!b) return json({}, 404);
    b.label = c.method === 'POST' ? c.body.label : null;
  }
  return json(state());
}
let w: VueWrapper;
let live: Set<string>;
beforeEach(() => {
  calls = [];
  boxes = [];
  closed = new Set();
  older = false;
  status = () => undefined;
  live = new Set();
  let n = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => {
    const u = `blob:${++n}`;
    live.add(u);
    return u;
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation((u) => void live.delete(u));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const u = new URL(url, 'http://shell.test');
      const c = { method: init.method ?? 'GET', path: u.pathname + u.search, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined };
      calls.push(c);
      return serve(c);
    }),
  );
});
afterEach(() => {
  w?.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const $ = (k: string) => w.find(`[data-test=teach-${k}]`);
const off = (k: string) => $(k).attributes('disabled') !== undefined;
const labels = () => calls.filter((c) => c.path.includes('/label')).map((c) => (c.method === 'POST' ? [c.body.det_id, c.body.label] : [c.method, c.path.split('/').pop()]));
/** The picture on screen has loaded (nothing is painted in tests). */
async function see() {
  await $('crop').trigger('load');
  await flushPromises();
}
async function start(loaded = true) {
  w = mount(TeachPage, { attachTo: document.body });
  await flushPromises();
  if (loaded) await see();
}
async function tap(k: string) {
  await $(k).trigger('click');
  await flushPromises();
}

describe('Teach: answers and the picture', () => {
  test('answers stay off until the picture has loaded', async () => {
    boxes = [{ id: 1, photo: 1 }];
    await start(false);
    for (const k of ['buck', 'doe', 'skip', 'other']) expect(off(k)).toBe(true);
    expect($('loading').exists()).toBe(true);
    await tap('buck');
    expect(labels()).toEqual([]);
    await see();
    expect(off('buck')).toBe(false);
    expect($('loading').exists()).toBe(false);
  });
  test('every answer looks the same, whatever the guess; only Skip is quieter', async () => {
    boxes = [{ id: 1, photo: 1 }];
    await start();
    for (const k of ['buck', 'doe', 'fawn', 'deer', 'notdeer', 'none']) expect($(k).classes()).toContain('secondary');
    expect($('skip').classes()).toContain('ghost');
    expect(w.findAll('.grid .primary')).toHaveLength(0);
  });
  test('a photo that can’t be opened is passed over: nothing saved, not offered again', async () => {
    boxes = [{ id: 1, photo: 1 }, { id: 2, photo: 2 }, { id: 3, photo: 3 }];
    closed = new Set([1]);
    await start();
    expect($('guess').exists()).toBe(true);
    await tap('doe');
    expect(labels()).toEqual([[2, 'doe']]);
    await see();
    await tap('buck');
    expect(labels()).toEqual([[2, 'doe'], [3, 'buck']]);
    expect(calls.filter((c) => c.path.includes('/crop/1'))).toHaveLength(1);
    expect($('stopped').text()).toMatch(/^The photos that are left can’t be opened/);
  });
  test('a picture that turns out broken is passed over too', async () => {
    boxes = [{ id: 1, photo: 1 }, { id: 2, photo: 2 }];
    await start(false);
    await $('crop').trigger('error');
    await flushPromises();
    await see();
    await tap('fawn');
    expect(labels()).toEqual([[2, 'fawn']]);
  });
  test('an answer that isn’t a picture counts as one that can’t be opened', async () => {
    boxes = [{ id: 1, photo: 1 }];
    const real = globalThis.fetch;
    vi.stubGlobal('fetch', async (u: string, i: RequestInit) => (String(u).includes('/crop/') ? new Response('<html>', { headers: { 'Content-Type': 'text/html' } }) : real(u, i)));
    await start(false);
    expect($('stopped').exists()).toBe(true);
    expect($('buck').exists()).toBe(false);
  });
  test('a whole batch fails: it stops, says so, and Try again starts over', async () => {
    boxes = Array.from({ length: 20 }, (_, i) => ({ id: i + 1, photo: i + 1 }));
    closed = new Set(boxes.map((b) => b.photo));
    await start(false);
    expect($('stopped').text()).toBe('Your photos can’t be opened right now. Nothing was saved for them.');
    expect($('buck').exists()).toBe(false);
    expect(calls.filter((c) => c.path.includes('/crop/'))).toHaveLength(6);
    closed = new Set();
    await tap('again');
    await see();
    await tap('buck');
    expect(labels()).toEqual([[1, 'buck']]);
  });
  test('the server doesn’t answer: its own words and Try again, not "can’t be opened"', async () => {
    boxes = [{ id: 1, photo: 1 }];
    status = (c) => (c.path.includes('/next') ? 500 : undefined);
    await start(false);
    expect($('stopped').text()).not.toMatch(/opened/);
    status = () => undefined;
    await tap('again');
    expect($('crop').exists()).toBe(true);
  });
  test('leaving lets go of every picture', async () => {
    boxes = [{ id: 1, photo: 1 }, { id: 2, photo: 2 }];
    await start();
    expect(live.size).toBe(2);
    w.unmount();
    await flushPromises();
    expect(live.size).toBe(0);
  });
});

describe('Teach: several animals in a photo', () => {
  const five = (): Box[] => [{ id: 1, photo: 7, x: 0.5 }, { id: 2, photo: 7, x: 0.1 }, { id: 3, photo: 7, x: 0.3 }, { id: 4, photo: 7, x: 0.7 }, { id: 5, photo: 7, x: 0.85 }, { id: 9, photo: 8 }];
  test('a small animal gets a close-up once its picture is in; it follows the outline, opens large and saves nothing', async () => {
    boxes = [{ id: 1, photo: 1, x: 0.1 }, { id: 2, photo: 1, x: 0.8 }];
    await start();
    const img = () => $('near').find('img');
    expect(img().attributes('src')).toMatch(/\/crop\/1\?view=small$/);
    expect(($('near').element as HTMLElement).style.display).toBe('none');
    await img().trigger('load');
    expect(($('near').element as HTMLElement).style.display).toBe('');
    expect(($('near').element as HTMLElement).style.right).toBe('4px'); // the animal is on the left
    await $('near').trigger('click', { detail: 1 });
    expect(document.querySelector('[alt="The outlined animal, close up"]')).not.toBeNull();
    expect(labels()).toEqual([]);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await flushPromises();
    await tap('doe');
    expect(img().attributes('src')).toMatch(/\/crop\/2\?view=small$/);
    expect(($('near').element as HTMLElement).style.left).toBe('4px');
    await img().trigger('error');
    expect(($('near').element as HTMLElement).style.display).toBe('none');
    expect(off('buck')).toBe(false);
  });
  test('the same photo stays until all are answered: the picked one, then left to right; then the next photo', async () => {
    boxes = five();
    await start();
    const src = $('crop').attributes('src');
    expect(w.text()).toContain('What is the outlined animal?');
    expect($('which').text()).toBe('Animal 1 of 5 in this photo');
    expect($('box-2').attributes('aria-label')).toBe('Ask about animal 2');
    for (const k of ['buck', 'doe', 'fawn', 'skip']) {
      await tap(k);
      expect($('crop').attributes('src')).toBe(src);
    }
    expect($('which').text()).toBe('Animal 5 of 5 in this photo');
    expect($('box-2').text()).toBe('✓ Doe');
    expect($('box-2').attributes('aria-label')).toBe('Animal 2: Doe. Change it');
    expect($('box-4').text()).toBe('✓ Skipped');
    await tap('doe');
    await see();
    expect(labels()).toEqual([[1, 'buck'], [2, 'doe'], [3, 'fawn'], [4, 'skip'], [5, 'doe']]);
    expect($('which').text()).toBe('');
    expect($('next').exists()).toBe(false);
  });
  test('another animal can be asked about next; its answer can be changed, and Undo puts the old one back', async () => {
    boxes = five();
    await start();
    await $('box-4').trigger('click');
    expect($('which').text()).toBe('Animal 4 of 5 in this photo');
    await tap('buck');
    expect($('which').text()).toBe('Animal 1 of 5 in this photo');
    await $('box-4').trigger('click');
    expect($('guess').text()).toMatch(/^You labeled it: Buck/);
    await tap('doe');
    await tap('undo');
    expect(labels()).toEqual([[4, 'buck'], [4, 'doe'], [4, 'buck']]);
    expect($('guess').text()).toMatch(/^You labeled it: Buck/);
    await $('box-1').trigger('click');
    await tap('undo');
    expect(labels().at(-1)).toEqual(['DELETE', '4']);
  });
  test('Next photo saves nothing; Undo comes back to it, then through its answers', async () => {
    boxes = five();
    await start();
    await tap('buck');
    await tap('next');
    await see();
    expect(labels()).toEqual([[1, 'buck']]);
    expect($('next').exists()).toBe(false);
    await tap('undo');
    await see();
    expect($('which').text()).toBe('Animal 2 of 5 in this photo');
    expect(labels()).toHaveLength(1);
    await tap('undo');
    expect($('which').text()).toBe('Animal 1 of 5 in this photo');
    expect(labels().at(-1)).toEqual(['DELETE', '1']);
    expect(off('undo')).toBe(true);
    await tap('next');
    await see();
    await tap('doe');
    expect(labels().at(-1)).toEqual([9, 'doe']);
  });
  test('two boxes on the same animal are asked once', async () => {
    boxes = [{ id: 1, photo: 7, x: 0.1, same: [2] }, { id: 2, photo: 7, x: 0.11, same: [1] }, { id: 3, photo: 7, x: 0.6 }];
    await start();
    expect($('which').text()).toBe('Animal 1 of 2 in this photo');
    await tap('doe');
    expect($('which').text()).toBe('Animal 2 of 2 in this photo');
    await tap('doe');
    expect(labels()).toEqual([[1, 'doe'], [3, 'doe']]);
  });
  test('an animal gone from the photo: said, and on to the next; another error keeps it', async () => {
    boxes = five();
    await start();
    status = (c) => (c.path.endsWith('/label') ? 500 : undefined);
    await tap('buck');
    expect($('note').text()).toMatch(/^Not saved/);
    expect($('which').text()).toMatch(/^Animal 1 /);
    status = (c) => (c.path.endsWith('/label') ? 404 : undefined);
    await tap('buck');
    expect($('note').text()).toMatch(/nothing was saved/);
    expect($('which').text()).toMatch(/^Animal 2 /);
  });
});

describe('Teach: easy to get wrong', () => {
  test('a double tap answers one animal, not the next one too', async () => {
    boxes = [{ id: 1, photo: 1, x: 0.1 }, { id: 2, photo: 1, x: 0.5 }];
    await start();
    const clock = vi.spyOn(performance, 'now');
    const at = async (ms: number) => {
      clock.mockReturnValue(1e6 + ms);
      $('doe').element.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
      await flushPromises();
    };
    await at(0);
    await at(150);
    expect(labels()).toEqual([[1, 'doe']]);
    await at(600);
    expect(labels()).toEqual([[1, 'doe'], [2, 'doe']]);
  });
  test('an answer isn’t written over the animal asked about; the time reads as on a clock; a guess of deer is just deer', async () => {
    boxes = [{ id: 1, photo: 1, x: 0.1 }, { id: 2, photo: 1, x: 0.15 }, { id: 3, photo: 1, x: 0.6 }];
    await start();
    expect($('guess').text()).toContain('Nov 3, 6:41 AM');
    await tap('none');
    expect($('box-1').text()).toBe('✓');
    await tap('doe');
    expect($('box-1').text()).toBe('✓ Not an animal');
  });
});

describe('Teach: nothing left', () => {
  test('it says so, and doesn’t ask about an animal', async () => {
    const extra = { to_embed: 1105, last_reclassify: { changed: 1, photos_recounted: 0 } };
    const was = fetch;
    vi.stubGlobal('fetch', async (u: string, i?: RequestInit) => (/\/teach$/.test(u) ? new Response(JSON.stringify({ ...state(), ...extra }), { headers: { 'Content-Type': 'application/json' } }) : was(u, i)));
    await start(false);
    expect(w.text()).toContain('Nothing to label right now');
    expect(w.text()).not.toContain('What is');
    expect($('none').text()).toContain('New photos add more. 1,105 older photos');
    expect(w.text()).toContain('1 animal changed, in 0 photos.');
  });
});

describe('Teach: the whole photo', () => {
  test('a tap opens it large; Close, Esc and Back close it and the keyboard comes back', async () => {
    boxes = [{ id: 1, photo: 1 }];
    await start();
    expect($('tip').text()).toBe('Tap the photo to see all of it.');
    const open = async () => {
      ($('whole').element as HTMLElement).focus();
      await $('whole').trigger('click');
      expect(document.querySelectorAll('.hz-viewer')).toHaveLength(1);
    };
    const gone = () => {
      expect(document.querySelector('.hz-viewer')).toBeNull();
      expect(document.activeElement).toBe($('whole').element);
    };
    await open();
    (document.querySelector('.hz-x') as HTMLElement).click();
    gone();
    await open();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    gone();
    await open();
    window.dispatchEvent(new PopStateEvent('popstate'));
    gone();
  });
});

describe('Teach with an older server', () => {
  test('one close-up at a time, no outlines; photos that can’t be opened (500) are passed over', async () => {
    older = true;
    boxes = [{ id: 1, photo: 1 }, { id: 2, photo: 1 }, { id: 3, photo: 3 }, { id: 4, photo: 4 }];
    closed = new Set([3]);
    await start();
    expect(w.text()).toContain('What is this animal?');
    expect($('asked').exists()).toBe(false);
    expect($('which').text()).toBe('');
    for (const k of ['buck', 'doe']) {
      await tap(k);
      await see();
    }
    await tap('fawn');
    expect(labels()).toEqual([[1, 'buck'], [2, 'doe'], [4, 'fawn']]);
    await tap('undo');
    await see();
    expect(labels().at(-1)).toEqual(['DELETE', '4']);
    await tap('doe');
    expect(labels().at(-1)).toEqual([4, 'doe']);
  });
});
