// Help on the More page: a How to row and a ? button that open the How-to screen, and a User guide row that opens the
// docs website in the system browser. The How-to screen searches the bundled how-tos and shows one.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted, reactive } from 'vue';

const opened = vi.hoisted(() => [] as string[]);
const pushed = vi.hoisted(() => [] as string[]);
const backs = vi.hoisted(() => [] as { p: number; f: () => void }[]);
const route = vi.hoisted(() => ({ params: {} as Record<string, string>, query: {} as Record<string, string> }));
vi.mock('../../src/lib/platform/share', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/platform/share')>()),
  openExternal: vi.fn(async (url: string) => {
    opened.push(url);
    return true;
  }),
}));
vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: (p: string) => pushed.push(p), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: () => {},
  useBackButton: (p: number, f: () => void) => {
    backs.push({ p, f });
    return { unregister: () => backs.splice(backs.findIndex((b) => b.f === f), 1) };
  },
  alertController: { create: vi.fn() },
  toastController: { create: vi.fn() },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('vue-router', () => ({
  useRoute: () => route,
  useRouter: () => ({ push: (p: string) => pushed.push(p), replace: vi.fn() }),
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { GUIDE_GITHUB_URL, GUIDE_SITE_URL } from '../../src/lib/guideLinks';
import HowToPage from '../../src/views/HowToPage.vue';
import MorePage from '../../src/views/MorePage.vue';

beforeEach(() => {
  opened.length = 0;
  pushed.length = 0;
  route.params = {};
  route.query = {};
});

describe('Help on the More page', () => {
  test('How to and the ? button open the How-to screen; User guide opens the website in the browser', async () => {
    const w = mount(MorePage);
    await flushPromises();
    await w.get('[data-testid="row-howto"]').trigger('click');
    await w.get('[data-testid="help-button"]').trigger('click');
    expect(pushed).toEqual(['/howto', '/howto']);
    await w.get('[data-testid="row-user-guide"]').trigger('click');
    expect(opened).toEqual([GUIDE_SITE_URL]);
    expect(GUIDE_SITE_URL).toBe('https://ilikehamradio.github.io/cheapHunter/guide/');
  });
});

describe('the How-to screen', () => {
  test('lists every section with nothing typed, and searches as you type', async () => {
    const w = mount(HowToPage);
    expect(w.findAll('[data-test="howto-row"]').length).toBeGreaterThan(50);
    await w.get('input[aria-label="Search the how-tos"]').setValue('camra direction');
    const hits = w.findAll('[data-test="howto-result"]');
    expect(hits.length).toBeGreaterThan(0);
    await hits[0].trigger('click');
    expect(pushed[0]).toMatch(/^\/howto\/[a-z0-9-]+$/);
  });
  test('the fallback link to the guide on GitHub', async () => {
    const w = mount(HowToPage);
    const row = w.findAll('button').find((b) => b.text().includes('User guide on GitHub'))!;
    await row.trigger('click');
    expect(opened).toEqual([GUIDE_GITHUB_URL]);
  });
  test('a how-to: its steps, its picture from the app, its notes; links open how-tos here and the rest in the browser', async () => {
    route.params = { slug: 'set-spot-facing' };
    const w = mount(HowToPage);
    await flushPromises();
    const art = w.get('[data-test="howto-article"]');
    expect(art.find('h1').text()).toBe('Set which way a stand or camera faces');
    expect(art.find('ol').exists()).toBe(true);
    expect(art.find('img').attributes('src')).toMatch(/howto\/spot-facing\.webp$/);
    expect(w.get('[data-test="howto-notes"]').text()).toContain('GPS');
    await art.get('a[data-howto]').trigger('click');
    expect(pushed).toEqual(['/howto/set-field-of-view']);
  });
  test('tapping its picture opens it full screen to zoom; Android Back, then ✕, close it before leaving', async () => {
    backs.length = 0;
    route.params = { slug: 'set-spot-facing' };
    const w = mount(HowToPage, { attachTo: document.body });
    await flushPromises();
    const img = w.get('[data-test="howto-article"] img');
    expect(img.classes()).toContain('hz-zoomable');
    await img.trigger('click');
    const v = document.querySelector('.hz-viewer')!;
    expect(v.querySelector('img')!.getAttribute('src')).toMatch(/howto\/spot-facing\.webp$/);
    expect(pushed).toEqual([]);
    // Back, ahead of the page's own back (priority over Ionic's default 0)
    expect(backs).toHaveLength(1);
    expect(backs[0].p).toBeGreaterThan(100);
    backs[0].f();
    expect(document.querySelector('.hz-viewer')).toBeNull();
    expect(backs).toHaveLength(0);
    // again, closed with ✕
    await img.trigger('click');
    (document.querySelector('.hz-viewer .hz-x') as HTMLElement).click();
    expect(document.querySelector('.hz-viewer')).toBeNull();
    expect(backs).toHaveLength(0);
    // leaving the page closes an open picture
    await img.trigger('click');
    w.unmount();
    expect(document.querySelector('.hz-viewer')).toBeNull();
  });
  test('an unknown how-to says so', () => {
    route.params = { slug: 'no-such-thing' };
    expect(mount(HowToPage).text()).toContain("isn't in this version");
  });
});
void reactive;
