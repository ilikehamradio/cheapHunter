// The map's bottom toolbar and where its screens live: Forecast (the trail-cam forecast) took the
// Offline spot, Track became Record (red dot), Settings became More (☰), and the old routes still resolve.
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

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { iconPath } from '../../src/components/icons';
import MapToolbar from '../../src/components/MapToolbar.vue';
import { setSettings, settings } from '../../src/lib/settings';
import { router } from '../../src/router';
import MorePage from '../../src/views/MorePage.vue';

beforeEach(() => (pushed.length = 0));

describe('map toolbar', () => {
  test('has Forecast where Offline was, and no Offline tab', () => {
    const w = mount(MapToolbar, { props: { recording: false } });
    expect(w.findAll('.tool').map((b) => b.text())).toEqual(['Spots', 'Record', 'Measure', 'Forecast', 'Weather', 'More']);
    expect(w.text()).not.toContain('Offline');
  });

  test('the Forecast tab is named Forecast (its label is its name, as on its screen and on the More page) and opens the trail-cam forecast', async () => {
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
    expect(w.get('[data-testid="tool-record"]').attributes('aria-label')).toBe('Stop recording your walk');
  });

  test('Record has a red dot and says what it does; More has the ☰ icon and opens /more', async () => {
    const w = mount(MapToolbar, { props: { recording: false } });
    const rec = w.get('[data-testid="tool-record"]');
    expect(rec.find('.rec-icon .rec-dot').exists()).toBe(true);
    expect(rec.attributes('aria-label')).toBe('Record your walk');
    const more = w.get('[data-testid="tool-more"]');
    expect(more.text()).toBe('More');
    expect(more.find('path').attributes('d')).toBe(iconPath('menu'));
    await more.trigger('click');
    expect(pushed).toEqual(['/more']);
  });

  test('long-pressing Record still opens the saved tracks', async () => {
    const w = mount(MapToolbar, { props: { recording: false } });
    await w.get('[data-testid="tool-record"]').trigger('contextmenu');
    expect(pushed).toEqual(['/tracks']);
  });

  test('each label is whole and on one line: buttons too wide to fit (large text) go to a second row, so labels never run together or get cut', () => {
    const css = readFileSync(join(__dirname, '../../src/components/MapToolbar.vue'), 'utf8');
    const lbl = css.slice(css.indexOf('.lbl {'), css.indexOf('}', css.indexOf('.lbl {')));
    expect(lbl).toContain('white-space: nowrap');
    expect(lbl).not.toContain('overflow: hidden');
    expect(css).toMatch(/\.toolbar \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.tool \{[^}]*min-width: min-content/);
    expect(css).toMatch(/\.toolbar \{[^}]*gap: 2px/);
    expect(css).toMatch(/@media \(max-width: 359px\)[^@]*\.tool \+ \.tool \{\s*box-shadow/);
  });
});

describe('More page', () => {
  test('is called More, and lists Hunting first, then Help, then the settings', async () => {
    const w = mount(MorePage);
    await flushPromises();
    expect(w.get('[data-title]').attributes('data-title')).toBe('More');
    const titles = w.findAll('section h2').map((h) => h.text());
    expect(titles.slice(0, 2)).toEqual(['Hunting', 'Help']);
    expect(titles.indexOf('Units & display')).toBeGreaterThan(1);
    expect(titles.indexOf('Legal')).toBeGreaterThan(titles.indexOf('Units & display'));
    const hunt = w.findAll('section').find((s) => s.find('h2').exists() && s.find('h2').text() === 'Hunting')!;
    expect(hunt.findAll('.row .label').map((l) => l.text())).toEqual([
      'Offline maps', 'Spots', 'Tracks', 'Areas & lines', 'Landowner contacts', 'Weather', 'Forecast',
    ]);
  });

  test('every Hunting row still opens the screen it did', async () => {
    const w = mount(MorePage);
    await flushPromises();
    for (const id of ['offline-maps', 'spots', 'tracks', 'areas', 'contacts', 'weather', 'forecast']) await w.get(`[data-testid="row-${id}"]`).trigger('click');
    expect(pushed).toEqual(['/downloads', '/spots', '/tracks', '/areas', '/contacts', '/conditions', '/forecast']);
  });

  test('"Ask before recording a walk" turns the Record question back on or off', async () => {
    const w = mount(MorePage);
    await flushPromises();
    const row = w.get('[data-testid="row-ask-record"]');
    expect(row.text()).toContain('Ask before recording a walk');
    setSettings({ askBeforeRecording: false });
    await flushPromises();
    await row.get('input[type="checkbox"]').setValue(true);
    await flushPromises();
    expect(settings.askBeforeRecording).toBe(true);
  });

  test('has an Offline maps row, first under Hunting, that opens the offline areas', async () => {
    const w = mount(MorePage);
    await flushPromises();
    const row = w.get('[data-testid="row-offline-maps"]');
    expect(row.text()).toContain('Offline maps');
    expect(row.text()).toContain('Download areas for no-signal use');
    const hunt = w.findAll('section').find((s) => s.find('h2').exists() && s.find('h2').text() === 'Hunting')!;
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

  test('Recent activity is the Season log\'s Last 14 days now: the old path opens it, keeping the cameras', async () => {
    await router.push('/forecast/activity?property=1&camera=cam-b');
    expect(router.currentRoute.value.path).toBe('/forecast/season');
    expect(router.currentRoute.value.query).toEqual({ property: '1', camera: 'cam-b', view: 'recent' });
    await router.push('/forecast/activity');
    expect(router.currentRoute.value.fullPath).toBe('/forecast/season?view=recent');
    expect(router.getRoutes().some((r) => r.components && /Activity/.test(String(r.path)))).toBe(false);
  });
});
