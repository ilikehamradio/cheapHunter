import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import MapLight from '../../src/components/MapLight.vue';
import { mapBus } from '../../src/lib/mapBus';
import { settings } from '../../src/lib/settings';
import { DEFAULT_CENTER } from '../../src/lib/weatherPlace';

vi.mock('@ionic/vue', () => ({ useBackButton: vi.fn() }));

afterEach(() => {
  vi.useRealTimers();
  mapBus.reset();
});

test('compact indicator opens offline details, follows midnight and dismisses on backdrop and back', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 2, 7, 23, 59, 59));
  mapBus.setView([-new Date().getTimezoneOffset() / 4, 36], [-86, 35, -84, 37], 14);
  const w = mount(MapLight, { props: { active: true, compact: true }, attachTo: document.body });
  const button = w.get('[data-test="map-light"]');
  expect(button.text()).toBe("Hunting light");
  await button.trigger('click');
  const dialog = w.get('dialog');
  expect(dialog.element.open).toBe(true);
  expect(dialog.text()).toContain('Tomorrow');
  await vi.advanceTimersByTimeAsync(1500);
  expect(dialog.text()).not.toContain('Tomorrow');
  expect(dialog.text()).toContain('Sunrise');
  expect(dialog.text()).toContain('Sunset');
  await dialog.trigger('click');
  expect(dialog.element.open).toBe(false);
  await button.trigger('click');
  window.history.replaceState(null, '');
  window.dispatchEvent(new PopStateEvent('popstate'));
  await nextTick();
  expect(dialog.element.open).toBe(false);
  const activeTimers = vi.getTimerCount();
  await w.setProps({ active: false });
  expect(vi.getTimerCount()).toBe(activeTimers - 1);
  w.unmount();
});

test('no map, saved location or GPS shows unavailable', () => {
  mapBus.reset();
  settings.lastCenter = DEFAULT_CENTER;
  const w = mount(MapLight, { props: { active: true, compact: false } });
  expect(w.text()).toContain('Light unavailable');
  w.unmount();
});
