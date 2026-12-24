/** Data sources: the built-in state sources fold into one "All states" row; your county sources come first. */
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, onMounted } from 'vue';

vi.mock('@ionic/vue', () => ({ onIonViewWillEnter: (f: () => void) => onMounted(f) }));
vi.mock('../../src/components/ui/AppPage.vue', () => ({
  default: defineComponent({ props: ['title'], setup: (_p, { slots }) => () => h('div', [slots.default?.()]) }),
}));
vi.mock('../../src/composables/dialogs', () => ({ confirmDialog: vi.fn(async () => false), showAlert: vi.fn() }));

import { setSettings } from '../../src/lib/settings';
import SourcesPage from '../../src/views/SourcesPage.vue';

test('one All states row, folded; tapping it shows every built-in source with its switch', async () => {
  const w = mount(SourcesPage);
  await flushPromises();
  const row = w.get('[data-test=all-states]');
  expect(row.text()).toMatch(/\d+ built-in sources · all on/);
  expect(w.findAll('.switch, [role=switch]').length).toBeLessThan(3);
  expect(w.text()).not.toContain('PAD-US');
  await row.trigger('click');
  expect(w.text()).toContain('PAD-US');
  // your county sources come before the built-in ones
  const html = w.html();
  expect(html.indexOf('Your county sources')).toBeLessThan(html.indexOf('Built-in sources'));
});

test('a source turned off shows in the summary', async () => {
  setSettings({ enabledSources: { nc: false } });
  const w = mount(SourcesPage);
  await flushPromises();
  expect(w.get('[data-test=all-states]').text()).toMatch(/on, 1 off/);
  setSettings({ enabledSources: {} });
});
