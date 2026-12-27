// The new pages stand on their own: How to and every Settings section open here, the switch that makes the server's
// address open them is on Advanced, and exactly one row goes back to the older pages (fetch faked; made-up data).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), role: 'admin' as 'admin' | 'share' }));
vi.mock('@ionic/vue', async () => {
  const { defineComponent: dc, h: hh } = await import('vue');
  const box = (name: string) => dc({ name, setup: (_, { slots }) => () => hh('div', slots.default?.()) });
  return { onIonViewWillEnter: (f: () => void) => onMounted(f), onIonViewDidLeave: () => {}, useIonRouter: () => ({ push: nav.push, navigate: nav.navigate }), IonPage: box('IonPage'), IonContent: box('IonContent') };
});
vi.mock('vue-router', async (orig) => ({ ...(await orig<typeof import('vue-router')>()), useRoute: () => ({ query: {}, params: {} }) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));
vi.mock('../../src/server/parts/OwnerNotices.vue', () => ({ default: defineComponent({ setup: () => () => null }) }));
vi.mock('../../src/lib/forecastServer', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/forecastServer')>()),
  forecastServer: { get pairing() { return { url: 'http://shell.test', token: '', role: nav.role, scopes: [], label: 'Buddy' }; } },
  getStatus: async () => ({ location_set: false, detector_installed: false, cameras: [] }),
}));

import AccountPage from '../../src/server/views/AccountPage.vue';
import AdvancedPage from '../../src/server/views/AdvancedPage.vue';
import SignInPage from '../../src/server/views/SignInPage.vue';
import { ADVANCED_FIELDS, normalizeAdvanced } from '../../src/server/admin';

let calls: { method: string; path: string; body: any }[] = [];
let settings: Record<string, unknown>;
const assign = vi.fn();
beforeEach(() => {
  calls = [];
  nav.role = 'admin';
  for (const f of [nav.push, nav.navigate, assign]) f.mockClear();
  settings = { poll_minutes: 5, visit_gap_minutes: 15, min_animal_conf: 0.2, repeat_filter: true, photo_reads: 0, thumb_warmup: true, thumb_warmup_mb_s: 0, new_pages: false };
  vi.stubGlobal('location', { ...window.location, assign, origin: 'http://shell.test', href: 'http://shell.test/next/account' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const c = { method: init.method ?? 'GET', path: new URL(url, 'http://shell.test').pathname, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      if (c.method === 'PUT' && c.path.endsWith('/settings')) settings = { ...settings, ...c.body };
      return new Response(JSON.stringify({ values: settings, recount: { pending: false, last: null } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('Settings', () => {
  test('the owner: How to and what needs a look open here; one row opens the older pages', async () => {
    const w = mount(AccountPage);
    await flushPromises();
    await w.get('[data-test="set-howto"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/howto');
    await w.get('[data-test="need-location"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/settings/location');
    await w.get('[data-test="need-models"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/settings/models');
    expect(assign).not.toHaveBeenCalled();
    await w.get('[data-test="set-old"]').trigger('click');
    expect(assign.mock.calls).toEqual([['/old']]);
    expect(w.text()).not.toContain('usual pages');
  });
  test('a guest gets How to, and no way to the older pages', async () => {
    nav.role = 'share';
    const w = mount(AccountPage);
    await flushPromises();
    await w.get('[data-test="guest-howto"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/howto');
    expect(w.find('[data-test="set-old"]').exists()).toBe(false);
  });
  test('the sign-in screen offers How to, not the older pages', async () => {
    const w = mount(SignInPage);
    await flushPromises();
    await w.get('[data-test="signin-howto"]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/howto');
    expect(w.html()).not.toContain('href="/"');
  });
});

describe('Open these pages first', () => {
  test('is a switch on Advanced that saves at once', async () => {
    const w = mount(AdvancedPage);
    await flushPromises();
    const box = w.get('[data-test=adv-new_pages] input').element as HTMLInputElement;
    expect(box.checked).toBe(false);
    await w.get('[data-test=adv-new_pages]').trigger('click');
    await flushPromises();
    expect(calls.filter((c) => c.method === 'PUT').map((c) => c.body)).toEqual([{ new_pages: true }]);
    expect((w.get('[data-test=adv-new_pages] input').element as HTMLInputElement).checked).toBe(true);
  });
  test.each([undefined, null, 'yes', 1, {}])('a server that sends %j for it shows no switch to flip', async (v) => {
    settings = { ...settings, new_pages: v };
    expect(normalizeAdvanced({ values: settings }).values.new_pages).toBeNull();
    const w = mount(AdvancedPage);
    await flushPromises();
    expect(w.find('[data-test=adv-new_pages] input').exists()).toBe(false);
    await w.get('[data-test=adv-new_pages]').trigger('click');
    await flushPromises();
    expect(calls.filter((c) => c.method === 'PUT')).toHaveLength(0);
  });
  test('it is a plain switch in its own group', () => {
    expect(ADVANCED_FIELDS.filter((f) => f.pages).map((f) => [f.key, f.kind])).toEqual([['new_pages', 'switch']]);
  });
});

describe('nothing else goes to the older pages', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.(vue|ts)$/.test(e.name) ? [join(dir, e.name)] : []));
  const all = files(join(__dirname, '../../src/server')).map((f) => [f.replace(/.*src\/server\//, ''), readFileSync(f, 'utf8')] as const);
  test('only Settings and the start-up failure page link to /old', () => {
    expect(all.filter(([, s]) => /['"`]\/old['"`/#]/.test(s)).map(([f]) => f).sort()).toEqual(['bootFailed.ts', 'views/AccountPage.vue']);
  });
  test('no screen opens an address of the older pages', () => {
    const bad = all.filter(([, s]) => /['"`]\/#|href="\/"|location\.assign\(`\/\$\{|['"`]\/howto#/.test(s)).map(([f]) => f);
    expect(bad).toEqual([]);
  });
});

describe('Light or dark', () => {
  test('is picked from a list in Settings, kept in this browser only, and junk in its slot follows the device', async () => {
    const { loadLook, setLook } = await import('../../src/server/look');
    const { settings } = await import('../../src/lib/settings');
    localStorage.clear();
    expect(loadLook()).toBe('system');
    const w = mount(AccountPage);
    await flushPromises();
    await w.get('[data-test="set-look-pick"]').setValue('dark');
    expect(settings.appearance).toBe('dark');
    expect(localStorage.getItem('chf-next-look')).toBe('dark');
    expect(calls.filter((c) => c.method !== 'GET')).toHaveLength(0);
    expect(loadLook()).toBe('dark');
    expect(setLook('system')).toBe('system');
    expect(localStorage.getItem('chf-next-look')).toBeNull();
    for (const junk of ['purple', '', '<b>', 'DARK', '{"a":1}']) {
      localStorage.setItem('chf-next-look', junk);
      expect(loadLook()).toBe('system');
      expect(setLook(junk)).toBe('system');
    }
    expect(setLook(null)).toBe('system');
  });
});
