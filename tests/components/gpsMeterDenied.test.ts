// GPS pill when location is refused: "GPS off", with a tip pointing at the locate button. Own file: the location
// composable keeps its state for the whole app (a module), so a refusal can't share a file with the allowed cases.
import { flushPromises, mount } from '@vue/test-utils';
import { effectScope } from 'vue';

vi.mock('../../src/lib/platform/location', () => ({
  ensureLocationPermission: vi.fn(async () => false),
  lastKnownFix: vi.fn(async () => null),
  watchFix: vi.fn(() => () => {}),
}));
const toasts = vi.hoisted(() => [] as string[]);
vi.mock('../../src/composables/dialogs', () => ({ toast: vi.fn(async (m: string) => void toasts.push(m)) }));
const pushed = vi.hoisted(() => [] as string[]);
vi.mock('@ionic/vue', () => ({ useIonRouter: () => ({ push: (p: string) => void pushed.push(p) }) }));

import GpsMeter from '../../src/components/GpsMeter.vue';
import { useMyLocation } from '../../src/composables/useMyLocation';
import { watchFix } from '../../src/lib/platform/location';

test('location refused: "GPS off", a tap opens the GPS page (no toast), and no watch started', async () => {
  const scope = effectScope();
  const { status } = scope.run(() => useMyLocation())!;
  await vi.waitFor(() => expect(status.value).toBe('denied'));
  const w = mount(GpsMeter);
  await flushPromises();
  const pill = w.get('[data-test="gps-meter"]');
  expect(pill.text()).toBe('GPS off');
  expect(pill.classes()).toContain('off');
  await pill.trigger('click');
  expect(pushed).toEqual(['/gps']);
  expect(toasts).toEqual([]);
  expect(watchFix).not.toHaveBeenCalled();
  w.unmount();
  scope.stop();
});
