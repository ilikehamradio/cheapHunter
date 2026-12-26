// The server shell's Animals and Advanced screens against a fake server (fetch is faked; all data made up).
// Everything saves by itself: the change shows at once, a small spinner sits on its row, and a save the server turns
// down goes back to the old value with the reason in plain words.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const hooks = vi.hoisted(() => ({ leave: [] as (() => void)[] }));
vi.mock('@ionic/vue', () => ({
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: (f: () => void) => hooks.leave.push(f),
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn() }),
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import AdvancedPage from '../../src/server/views/AdvancedPage.vue';
import AnimalsPage from '../../src/server/views/AnimalsPage.vue';

type Call = { method: string; path: string; body: any; headers: Record<string, string>; credentials?: string };
let calls: Call[] = [];
let answer: (c: Call) => { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;

const json = (status: number, body: unknown) => new Response(body === undefined ? 'not json <html>' : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => {
  calls = [];
  hooks.leave.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const c: Call = { method: init.method ?? 'GET', path: new URL(url).pathname, body: init.body ? JSON.parse(String(init.body)) : undefined, headers: (init.headers ?? {}) as any, credentials: init.credentials };
      calls.push(c);
      const a = await answer(c);
      return json(a.status ?? 200, 'body' in a ? a.body : {});
    }),
  );
});
afterEach(() => {
  hooks.leave.forEach((f) => f());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const settle = async (ms = 0) => {
  await vi.advanceTimersByTimeAsync(ms);
  await flushPromises();
};
const puts = () => calls.filter((c) => c.method === 'PUT');

describe('Animals', () => {
  const species = (off: string[] = [], extra: object = {}) => ({
    species: [
      { key: 'turkey', name: 'Turkey', hint: 'Wild turkey', on: !off.includes('turkey') },
      { key: 'bear', name: 'Bear', hint: 'Only if bears live in your area', on: !off.includes('bear') },
      { key: 'elk', name: 'Elk', hint: 'Only in elk country', on: !off.includes('elk') },
    ],
    always_on: [{ key: 'deer', name: 'Deer: bucks, does and fawns' }],
    classified: true,
    reclassify_pending: false,
    last_reclassify: null,
    ...extra,
  });
  const sw = (w: any, key: string) => w.find(`[data-test=animal-${key}] input`).element as HTMLInputElement;

  test('lists every animal with a switch on its row; deer is always on with no switch', async () => {
    answer = () => ({ body: species(['bear']) });
    const w = mount(AnimalsPage);
    await settle();
    expect(w.find('[data-test=animal-always-deer]').text()).toContain('Always on');
    expect(w.find('[data-test=animal-always-deer] input').exists()).toBe(false);
    expect(sw(w, 'turkey').checked).toBe(true);
    expect(sw(w, 'bear').checked).toBe(false);
    expect(w.find('[data-test=animal-bear]').text()).toContain('Only if bears live in your area');
    expect(w.find('[data-test=animals-relabel]').exists()).toBe(false);
    expect(calls[0]).toMatchObject({ method: 'GET', path: '/web/api/admin/species', credentials: 'same-origin' });
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  test('quick flips show at once and go to the server as one save; then the relabel line follows it until done', async () => {
    let off: string[] = [], pending = false;
    answer = (c) => {
      if (c.method === 'PUT') {
        off = c.body.species_off;
        pending = true;
        return { body: {} };
      }
      return { body: species(off, { reclassify_pending: pending, last_reclassify: pending ? null : { changed: 12, photos_recounted: 9 } }) };
    };
    const w = mount(AnimalsPage);
    await settle();
    await w.find('[data-test=animal-elk]').trigger('click'); // a tap anywhere on the row
    await w.find('[data-test=animal-bear] input').setValue(false); // or on the switch itself
    expect(sw(w, 'elk').checked).toBe(false);
    expect(sw(w, 'bear').checked).toBe(false);
    expect(w.find('[data-test=animal-elk] [role=status]').exists()).toBe(true);
    expect(puts()).toHaveLength(0);
    await settle(700);
    expect(puts()).toHaveLength(1);
    expect(puts()[0].body).toEqual({ species_off: ['bear', 'elk'] });
    expect(w.find('[data-test=animal-elk] [role=status]').exists()).toBe(false);
    expect(w.find('[data-test=animals-relabel]').text()).toMatch(/^Relabeling your photos/);
    pending = false;
    await settle(3100);
    expect(w.find('[data-test=animals-relabel]').text()).toBe('Last relabel: 12 labels changed, 9 photos recounted.');
    expect(sw(w, 'elk').checked).toBe(false);
    const gets = calls.length;
    await settle(10000); // done: it stops asking
    expect(calls.length).toBe(gets);
  });

  test('a save the server turns down flips the switch back and says why', async () => {
    answer = (c) => (c.method === 'PUT' ? { status: 422, body: { detail: "species_off: deer (buck, doe, fawn) and 'not an animal' can't be turned off" } } : { body: species() });
    const w = mount(AnimalsPage);
    await settle();
    await w.find('[data-test=animal-turkey]').trigger('click');
    expect(sw(w, 'turkey').checked).toBe(false);
    await settle(700);
    expect(sw(w, 'turkey').checked).toBe(true);
    expect(w.find('[data-test=animals-error]').text()).toMatch(/^Not saved\. .*can't be turned off/);
    expect(w.find('[data-test=animal-turkey] [role=status]').exists()).toBe(false);
  });

  test.each([
    [{ status: 500, body: { detail: 'boom' } }, /The server had a problem \(HTTP 500\)/],
    [{ status: 401, body: {} }, /didn't accept this key/],
    [{ status: 200, body: undefined }, /wasn't readable/],
  ])('loading fails (%j): a plain message, no list, no crash', async (a, words) => {
    answer = () => a as any;
    const w = mount(AnimalsPage);
    await settle();
    expect(w.find('[data-test=animals-error]').text()).toMatch(words);
    expect(w.find('[data-test=animals-list]').exists()).toBe(false);
  });

  test('no connection: said plainly', async () => {
    answer = () => {
      throw new TypeError('Failed to fetch');
    };
    const w = mount(AnimalsPage);
    await settle();
    expect(w.find('[data-test=animals-error]').text()).toMatch(/Couldn't reach the server/);
  });

  test('a server with no models yet and no list: both said, nothing to flip', async () => {
    answer = () => ({ body: { species: [], always_on: [], classified: false } });
    const w = mount(AnimalsPage);
    await settle();
    expect(w.find('[data-test=animals-nomodel]').text()).toContain('Download the animal models');
    expect(w.find('[data-test=animals-none]').exists()).toBe(true);
    expect(w.findAll('input')).toHaveLength(0);
  });

  test('leaving right after a flip still saves it', async () => {
    answer = () => ({ body: species() });
    const w = mount(AnimalsPage);
    await settle();
    await w.find('[data-test=animal-bear]').trigger('click');
    hooks.leave.forEach((f) => f());
    await settle();
    expect(puts().map((c) => c.body)).toEqual([{ species_off: ['bear'] }]);
  });
});

describe('Advanced', () => {
  const values = (o: object = {}) => ({ poll_minutes: 5, visit_gap_minutes: 15, min_animal_conf: 0.2, repeat_filter: true, photo_reads: 0, thumb_warmup: true, thumb_warmup_mb_s: 0, ...o });
  const sel = (w: any, key: string) => w.find(`[data-test=adv-${key}] select`);

  test('every setting is a switch or a drop-down showing what the server has; nothing to type', async () => {
    answer = () => ({ body: { values: values({ visit_gap_minutes: 7 }), recount: { pending: false, last: null } } });
    const w = mount(AdvancedPage);
    await settle();
    expect(w.findAll('input').every((i) => i.attributes('type') === 'checkbox')).toBe(true);
    expect(w.findAll('textarea')).toHaveLength(0);
    expect((sel(w, 'poll_minutes').element as HTMLSelectElement).selectedOptions[0].text).toBe('Every 5 min');
    expect((sel(w, 'visit_gap_minutes').element as HTMLSelectElement).selectedOptions[0].text).toBe('7 min'); // set somewhere else: kept
    expect((sel(w, 'min_animal_conf').element as HTMLSelectElement).selectedOptions[0].text).toBe('20% sure');
    expect((sel(w, 'photo_reads').element as HTMLSelectElement).selectedOptions[0].text).toBe('Automatic');
    expect((w.find('[data-test=adv-repeat_filter] input').element as HTMLInputElement).checked).toBe(true);
    expect(w.find('[data-test=adv-recount-line]').text()).toBe('Not run yet.');
  });

  test('picking a value saves just that setting at once, with a spinner on its row until the server answers', async () => {
    let release: (v: any) => void = () => {};
    answer = (c) =>
      c.method === 'PUT'
        ? new Promise((r) => (release = r))
        : { body: { values: values(), recount: { pending: false, last: null } } };
    const w = mount(AdvancedPage);
    await settle();
    await sel(w, 'visit_gap_minutes').setValue('30');
    expect(puts().map((c) => c.body)).toEqual([{ visit_gap_minutes: 30 }]);
    expect(w.find('[data-test=adv-visit_gap_minutes] [role=status]').exists()).toBe(true);
    expect(w.find('[data-test=adv-poll_minutes] [role=status]').exists()).toBe(false);
    release({ body: { values: values({ visit_gap_minutes: 30 }), recount: { pending: false, last: null } } });
    await settle();
    expect(w.find('[data-test=adv-visit_gap_minutes] [role=status]').exists()).toBe(false);
    expect((sel(w, 'visit_gap_minutes').element as HTMLSelectElement).value).toBe('30');
    expect(w.find('[data-test=adv-error]').exists()).toBe(false);
  });

  test('a switch saves on the tap; a change that needs a recount shows it waiting, then done', async () => {
    let pending = false;
    answer = (c) => {
      if (c.method === 'PUT') pending = true;
      return { body: { values: values({ repeat_filter: !pending }), recount: { pending, last: pending ? null : { at: '2026-12-25T18:49:00', photos: 1718, changed: 4, requeued: 0, full: true } } } };
    };
    const w = mount(AdvancedPage);
    await settle();
    await w.find('[data-test=adv-repeat_filter]').trigger('click');
    await settle();
    expect(puts().map((c) => c.body)).toEqual([{ repeat_filter: false }]);
    expect(w.find('[data-test=adv-recount-line]').text()).toMatch(/^Recount waiting/);
    expect(w.find('[data-test=adv-recount]').attributes('disabled')).toBeDefined();
    pending = false;
    await settle(4100);
    expect(w.find('[data-test=adv-recount-line]').text()).toMatch(/^Last run Dec 25, .*: 1,718 photos checked, 4 changed\.$/);
    expect(w.find('[data-test=adv-recount]').attributes('disabled')).toBeUndefined();
  });

  test('a save the server turns down puts the old value back and names the setting', async () => {
    answer = (c) => (c.method === 'PUT' ? { status: 422, body: { detail: 'poll_minutes: must be at least 1' } } : { body: { values: values(), recount: {} } });
    const w = mount(AdvancedPage);
    await settle();
    await sel(w, 'poll_minutes').setValue('60');
    await settle();
    expect((sel(w, 'poll_minutes').element as HTMLSelectElement).value).toBe('5');
    expect(w.find('[data-test=adv-error]').text()).toMatch(/^Check for new photos wasn’t saved\./);
  });

  test('junk from the server: drop-downs ask to choose, switches say "Not known", nothing is sent by itself', async () => {
    answer = () => ({ body: { values: { poll_minutes: 'often', visit_gap_minutes: 9999, min_animal_conf: null, repeat_filter: 'yes' }, recount: 'x' } });
    const w = mount(AdvancedPage);
    await settle();
    expect((sel(w, 'poll_minutes').element as HTMLSelectElement).selectedOptions[0].text).toBe('Choose…');
    expect((sel(w, 'visit_gap_minutes').element as HTMLSelectElement).selectedOptions[0].text).toBe('Choose…');
    expect(w.find('[data-test=adv-repeat_filter]').text()).toContain('Not known');
    await w.find('[data-test=adv-repeat_filter]').trigger('click');
    await settle();
    expect(puts()).toHaveLength(0);
    expect(w.text()).not.toMatch(/NaN|undefined|null/);
  });

  test('Recount now asks once and shows it waiting; a failure says so', async () => {
    let fail = false;
    answer = (c) =>
      c.method === 'POST'
        ? fail
          ? { status: 500, body: {} }
          : { body: { values: values(), recount: { pending: true, last: null } } }
        : { body: { values: values(), recount: { pending: false, last: null } } };
    const w = mount(AdvancedPage);
    await settle();
    fail = true;
    await w.find('[data-test=adv-recount]').trigger('click');
    await settle();
    expect(w.find('[data-test=adv-error]').text()).toMatch(/^The recount didn’t start\./);
    fail = false;
    await w.find('[data-test=adv-recount]').trigger('click');
    await settle();
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/web/api/admin/recount', '/web/api/admin/recount']);
    expect(w.find('[data-test=adv-recount-line]').text()).toMatch(/^Recount waiting/);
    expect(w.find('[data-test=adv-error]').exists()).toBe(false);
  });

  test('loading fails: a plain message and no controls', async () => {
    answer = () => ({ status: 503, body: {} });
    const w = mount(AdvancedPage);
    await settle();
    expect(w.find('[data-test=adv-error]').text()).toMatch(/The server had a problem/);
    expect(w.findAll('select')).toHaveLength(0);
  });
});
