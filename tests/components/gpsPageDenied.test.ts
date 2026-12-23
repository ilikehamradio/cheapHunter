// The GPS page when location is refused: "GPS off", nothing shown as a position, no watch, and Allow location asks
// again. Own file: the location composable keeps its state for the whole app (a module).
import { flushPromises, mount } from '@vue/test-utils';
import { fake } from './gpsPage.common';

vi.mock('@ionic/vue', async () => (await import('./gpsPage.common')).ionicMock());
vi.mock('@capacitor/app', async () => (await import('./gpsPage.common')).appMock());
vi.mock('../../src/lib/platform/location', async () => (await import('./gpsPage.common')).locationMock());
vi.mock('../../src/components/ui/AppPage.vue', async () => (await import('./gpsPage.common')).appPageMock());
vi.mock('../../src/lib/platform/share', async () => (await import('./gpsPage.common')).shareMock());

import GpsPage from '../../src/views/GpsPage.vue';

test('location refused: "GPS off", no watch, coordinates "not available"; Allow location asks again and starts it', async () => {
  fake.allow = false;
  const w = mount(GpsPage);
  await vi.waitFor(() => expect(w.get('[data-test="gps-label"]').text()).toBe('GPS off'));
  expect(fake.watches).toBe(0);
  expect(w.get('[data-test="gps-hero"]').classes()).toContain('off');
  expect(w.get('[data-test="gps-coords"]').text()).toBe('not available');
  expect(w.get('[data-test="gps-age"]').text()).toBe('Location is off for Cheap Hunter');
  expect(w.get('[data-test="gps-tip"]').text()).toMatch(/Tap Allow location/);
  expect(w.get('[data-test="gps-summary"]').text()).toMatch(/^No fixes yet/);
  const asked = fake.asked;
  fake.allow = true;
  await w.get('[data-test="gps-allow"]').trigger('click');
  await flushPromises();
  expect(fake.asked).toBe(asked + 1);
  expect(fake.watches).toBe(1);
  expect(w.find('[data-test="gps-allow"]').exists()).toBe(false);
  w.unmount();
  await flushPromises();
  expect(fake.watches).toBe(0);
});
