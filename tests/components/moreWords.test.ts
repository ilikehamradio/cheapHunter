// A24: the More page's Units & display and Data sections in plain words. Wording only: the setting keys and the
// stored values (coordFormat dd / dms / mgrs, autoCache) are unchanged.
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({
  useIonRouter: () => ({ push: vi.fn(), navigate: vi.fn(), back: vi.fn(), canGoBack: () => false }),
  onIonViewWillEnter: (f: () => void) => onMounted(f),
  onIonViewDidLeave: () => {},
  alertController: { create: vi.fn() },
  toastController: { create: vi.fn(async () => ({ present: async () => {} })) },
  actionSheetController: { create: vi.fn() },
}));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_, { slots }) => () => h('div', [slots.actions?.(), slots.default?.()]) }),
}));

import { settings } from '../../src/lib/settings';
import MorePage from '../../src/views/MorePage.vue';

async function show() {
  const w = mount(MorePage);
  await flushPromises();
  return w;
}

test('map positions show an example of each choice, not the format names', async () => {
  const w = await show();
  expect(w.text()).toContain('How to show map positions');
  const chips = w.get('[data-testid="coord-formats"]').findAll('button').map((b) => b.text());
  expect(chips).toEqual(['38.50000, -92.50000', `38°30'0.0"N`, 'Military grid']);
  expect(w.text()).not.toMatch(/Deg Min Sec|\bMGRS\b|\bDecimal\b/);
});

test('picking an example still stores dd / dms / mgrs', async () => {
  const w = await show();
  const chips = w.get('[data-testid="coord-formats"]').findAll('button');
  await chips[2].trigger('click');
  expect(settings.coordFormat).toBe('mgrs');
  await chips[1].trigger('click');
  expect(settings.coordFormat).toBe('dms');
  await chips[0].trigger('click');
  expect(settings.coordFormat).toBe('dd');
});

test('Data: says what each switch and button does for you, with no "browsing cache"', async () => {
  const w = await show();
  const t = w.text();
  expect(t).toContain('Keep the land I look at for no-signal use');
  expect(t).toContain('Free up space');
  expect(t).toContain('Keeps your downloaded offline areas.');
  expect(t).not.toMatch(/browsing|cache/i);
});
