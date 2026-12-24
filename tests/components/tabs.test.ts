// The map's bottom toolbar and where its screens live: Forecast (the trail-cam forecast) took the
// Offline spot, Offline maps moved to Settings, and the old routes still resolve.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

const pushed = vi.hoisted(() => [] as string[]);
vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: (p: string) => pushed.push(p), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: () => {},
  alertController: { create: vi.fn() },
  toastController: { create: vi.fn() },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (p, { slots }) => () => h('div', { 'data-title': p.title }, [slots.actions?.(), slots.default?.()]) }),
}));

import MapToolbar from '../../src/components/MapToolbar.vue';
import { router } from '../../src/router';
import MorePage from '../../src/views/MorePage.vue';

beforeEach(() => (pushed.length = 0));

describe('map toolbar', () => {
  test('has Forecast where Offline was, and no Offline tab', () => {
    const w = mount(MapToolbar, { props: { recording: false } });
    expect(w.findAll('.tool').map((b) => b.text())).toEqual(['Spots', 'Track', 'Measure', 'Forecast', 'Weather', 'Settings']);
    expect(w.text()).not.toContain('Offline');
  });

  test('the Forecast tab is named Forecast (its label is its name, as on its screen and in Settings) and opens the trail-cam forecast', async () => {
    const w = mount(MapToolbar, { props: { recording: false } });
    const tab = w.get('[data-testid="tool-forecast"]');
    expect(tab.attributes('aria-label')).toBeUndefined();
    expect(tab.text()).toBe('Forecast');
    await tab.trigger('click');
    expect(pushed).toEqual(['/forecast']);
  });

  test('the other tabs still go where they did', async () => {
    const w = mount(MapToolbar, { props: { recording: false } });
    const tools = w.findAll('.tool');
    await tools[0].trigger('click');
    await tools[4].trigger('click');
    await tools[5].trigger('click');
    expect(pushed).toEqual(['/spots', '/conditions', '/more']);
    await tools[1].trigger('click');
    await tools[2].trigger('click');
    expect(w.emitted('record')).toHaveLength(1);
    expect(w.emitted('measure')).toHaveLength(1);
  });

  test('shows Stop while recording', () => {
    const w = mount(MapToolbar, { props: { recording: true } });
    expect(w.findAll('.tool')[1].text()).toBe('Stop');
  });
});

describe('Settings', () => {
  test('has an Offline maps row, first under Hunt tools, that opens the offline areas', async () => {
    const w = mount(MorePage);
    await flushPromises();
    const row = w.get('[data-testid="row-offline-maps"]');
    expect(row.text()).toContain('Offline maps');
    expect(row.text()).toContain('Download areas for no-signal use');
    const hunt = w.findAll('section').find((s) => s.find('h2').exists() && s.find('h2').text() === 'Hunt tools')!;
    expect(hunt.findAll('.row')[0].attributes('data-testid')).toBe('row-offline-maps');
    await row.trigger('click');
    expect(pushed).toEqual(['/downloads']);
  });

  test('uses the toolbar\'s names: Forecast and Weather', async () => {
    const w = mount(MorePage);
    await flushPromises();
    const labels = w.findAll('.row .label').map((l) => l.text());
    expect(labels).toContain('Forecast');
    expect(labels).toContain('Weather');
    expect(w.text()).not.toContain('Trail-cam forecast');
    expect(w.text()).not.toContain('Hunt conditions');
  });
});

describe('routes', () => {
  const component = (path: string) => {
    const r = router.resolve(path);
    return r.matched.length ? r.matched[r.matched.length - 1].path : null;
  };

  test('the forecast, its pairing and the offline areas resolve to their own screens', () => {
    expect(component('/forecast')).toBe('/forecast');
    expect(component('/forecast/pair')).toBe('/forecast/pair');
    expect(component('/downloads')).toBe('/downloads');
    expect(component('/more')).toBe('/more');
  });

  test('old paths still redirect', () => {
    const wp = router.getRoutes().find((r) => r.path === '/waypoints');
    expect(wp?.redirect).toBe('/spots');
  });
});
