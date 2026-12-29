// The server's pages stand on their own: How to and every Settings section open here (fetch faked; made-up data).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const nav = vi.hoisted(() => ({ push: vi.fn(), navigate: vi.fn(), role: 'admin' as 'admin' | 'share', risk: null as string | null }));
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
  getStatus: async () => ({ location_set: false, detector_installed: false, cameras: [], photos_at_risk: nav.risk ? { message: nav.risk } : null }),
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
  nav.risk = null;
  nav.role = 'admin';
  for (const f of [nav.push, nav.navigate, assign]) f.mockClear();
  settings = { poll_minutes: 5, visit_gap_minutes: 15, min_animal_conf: 0.2, repeat_filter: true, photo_reads: 0, thumb_warmup: true, thumb_warmup_mb_s: 0 };
  vi.stubGlobal('location', { ...window.location, assign, origin: 'http://shell.test', href: 'http://shell.test/account' });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const c = { method: init.method ?? 'GET', path: new URL(url, 'http://shell.test').pathname, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      if (c.method === 'PUT' && c.path.endsWith('/settings')) settings = { ...settings, ...c.body };
      return new Response(JSON.stringify({ drive: { keeping_text: 'No photos are kept on this server now.' }, values: settings, recount: { pending: false, last: null } }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('Settings', () => {
  test('the owner: How to and what needs a look open here', async () => {
    const w = mount(AccountPage);
    await flushPromises();
    await w.get('[data-test="set-howto"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/howto');
    await w.get('[data-test="need-location"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/settings/location');
    await w.get('[data-test="need-models"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/settings/models');
    expect(assign).not.toHaveBeenCalled();
    expect(w.text()).not.toMatch(/older pages|new pages/i);
  });
  test('one way to the photo storage, and Teach is for every animal, not only deer', async () => {
    const w = mount(AccountPage);
    await flushPromises();
    expect(w.text().match(/Photos & storage/g)).toHaveLength(1);
    expect(w.get('[data-test="set-teach"]').text()).toMatch(/which animal/);
    expect(w.get('[data-test="set-teach"]').text()).not.toMatch(/buck|doe/i);
  });
  test('photos an update would delete are said first, and open Settings › Photos; safe ones say nothing', async () => {
    const safe = mount(AccountPage);
    await flushPromises();
    expect(safe.find('[data-test="need-keep"]').exists()).toBe(false);
    nav.risk = "Your photos aren't on a lasting volume and will be lost when the server updates.";
    const w = mount(AccountPage);
    await flushPromises();
    expect(w.get('[data-test="need-keep"]').text()).toContain('lost when the server updates');
    await w.get('[data-test="need-keep"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/settings/photos');
  });
  test.each(['admin', 'share'] as const)('the optional tip (%s): a plain link that opens in a new tab, nothing loaded from it', async (role) => {
    nav.role = role;
    const go = vi.spyOn(window, 'open').mockReturnValue(null);
    const w = mount(AccountPage);
    await flushPromises();
    expect(w.html()).not.toContain('ko-fi.com/');
    await w.get('[data-test="set-tip"]').trigger('click');
    expect(go).toHaveBeenCalledWith('https://ko-fi.com/cheaphunter', '_blank');
    expect(w.text()).toContain('Tips are optional');
    go.mockRestore();
  });
  test('a guest gets How to', async () => {
    nav.role = 'share';
    const w = mount(AccountPage);
    await flushPromises();
    await w.get('[data-test="guest-howto"]').trigger('click');
    expect(nav.push).toHaveBeenLastCalledWith('/howto');
  });
  test('the sign-in screen offers How to', async () => {
    const w = mount(SignInPage);
    await flushPromises();
    await w.get('[data-test="signin-howto"]').trigger('click');
    expect(nav.push).toHaveBeenCalledWith('/howto');
  });
});

describe('one set of pages', () => {
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : /\.(vue|ts)$/.test(e.name) ? [join(dir, e.name)] : []));
  const all = files(join(__dirname, '../../src/server')).map((f) => [f.replace(/.*src\/server\//, ''), readFileSync(f, 'utf8')] as const);
  test('no switch between pages on Advanced, whatever the server sends', async () => {
    settings = { ...settings, new_pages: false };
    const w = mount(AdvancedPage);
    await flushPromises();
    expect(Object.keys(normalizeAdvanced({ values: settings }).values)).toEqual(ADVANCED_FIELDS.map((f) => f.key));
    expect(w.html()).not.toMatch(/new_pages|these pages/i);
  });
  test('they are at the plain address, and nothing links to /next or /old', () => {
    expect(readFileSync(join(__dirname, '../../vite.server.config.ts'), 'utf8')).toContain("base: '/',");
    expect(all.filter(([, s]) => /['"`]\/(old|next)['"`/#?]/.test(s)).map(([f]) => f)).toEqual([]);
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
