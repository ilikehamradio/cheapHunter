// The GPS page (src/views/GpsPage.vue), opened from the GPS pill: live updates, its own GPS hold (on while shown,
// off when left or in the background, never stopping the map's or a track's watch), units, missing values and
// the no-fix state. Ionic, the app events and the platform's location calls are faked (gpsPage.common.ts).
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { effectScope } from 'vue';
import { fake, fix } from './gpsPage.common';

vi.mock('@ionic/vue', async () => (await import('./gpsPage.common')).ionicMock());
vi.mock('@capacitor/app', async () => (await import('./gpsPage.common')).appMock());
vi.mock('../../src/lib/platform/location', async () => (await import('./gpsPage.common')).locationMock());
vi.mock('../../src/components/ui/AppPage.vue', async () => (await import('./gpsPage.common')).appPageMock());
vi.mock('../../src/lib/platform/share', async () => (await import('./gpsPage.common')).shareMock());

import { holdMyLocation, resetMyLocationForTests, useMyLocation } from '../../src/composables/useMyLocation';
import { settings } from '../../src/lib/settings';
import GpsPage from '../../src/views/GpsPage.vue';

const text = (w: ReturnType<typeof mount>, k: string) => w.get(`[data-test="gps-${k}"]`).text();
const background = async (isActive: boolean) => {
  for (const f of [...fake.appState]) f({ isActive });
  await flushPromises();
};

// each test starts from a fresh launch, in any order: the location state is the app's, kept between tests, and a test
// that failed half way left the page (and its GPS hold) mounted
enableAutoUnmount(afterEach);
beforeEach(() => {
  resetMyLocationForTests();
  Object.assign(fake, { allow: true, watches: 0, onFix: null });
  fake.appState.length = 0;
  fake.enter.length = fake.leave.length = 0;
  fake.copied.length = 0;
  settings.units = 'imperial';
  settings.coordFormat = 'dd';
});

test('turns the GPS on while shown and updates live; off when left or in the background, on again when back', async () => {
  expect(fake.watches).toBe(0);
  const w = mount(GpsPage);
  await vi.waitFor(() => expect(fake.watches).toBe(1));
  expect(text(w, 'label')).toBe('No fix');
  expect(text(w, 'age')).toBe('Waiting for the first fix');
  expect(w.find('[data-test="gps-copy"]').exists()).toBe(false);

  fake.onFix!(fix({ accuracy: 8 }));
  await flushPromises();
  expect(text(w, 'label')).toBe('Good');
  expect(text(w, 'accuracy')).toBe('±26 ft');
  expect(text(w, 'age')).toMatch(/^Updated \d+ s ago$/);
  expect(text(w, 'coords')).toBe('33.30000, -108.45000');
  expect(w.get('[data-test="gps-hero"]').classes()).toContain('good');

  // a new fix shows at once
  fake.onFix!(fix({ accuracy: 22, lat: 33.30123 }));
  await flushPromises();
  expect(text(w, 'label')).toBe('Fair');
  expect(text(w, 'accuracy')).toBe('±72 ft');
  expect(text(w, 'coords')).toBe('33.30123, -108.45000');
  fake.onFix!(fix({ accuracy: 75 }));
  await flushPromises();
  expect(text(w, 'label')).toBe('Poor');
  expect(w.get('[data-test="gps-spark-line"]').attributes('d')).toMatch(/^M[\d.]+,[\d.]+ L/);
  expect(text(w, 'summary')).toBe('Last 5 min: best ±26 ft, worst ±246 ft');

  // left: the page's hold goes, and with nothing else using it, the GPS goes off
  for (const f of fake.leave) f();
  await flushPromises();
  expect(fake.watches).toBe(0);
  // shown again
  for (const f of fake.enter) f();
  await vi.waitFor(() => expect(fake.watches).toBe(1));
  // app to the background and back
  await background(false);
  expect(fake.watches).toBe(0);
  await background(true);
  await vi.waitFor(() => expect(fake.watches).toBe(1));
  w.unmount();
  await flushPromises();
  expect(fake.watches).toBe(0);
  expect(fake.appState).toEqual([]);
});

test("never stops the map's watch: no second watch, and the map's keeps running after leaving or backgrounding", async () => {
  const map = effectScope();
  map.run(() => useMyLocation());
  await vi.waitFor(() => expect(fake.watches).toBe(1));
  const before = fake.started;
  const w = mount(GpsPage);
  await flushPromises();
  expect(fake.started).toBe(before);
  expect(fake.watches).toBe(1);
  await background(false);
  expect(fake.watches).toBe(1);
  await background(true);
  for (const f of fake.leave) f();
  w.unmount();
  await flushPromises();
  expect(fake.watches).toBe(1);
  expect(fake.started).toBe(before);
  map.stop();
  expect(fake.watches).toBe(0);
});

test('altitude, speed and heading in the chosen units, or "not available"; coordinates in the chosen format, copied', async () => {
  const w = mount(GpsPage);
  await vi.waitFor(() => expect(fake.watches).toBe(1));
  fake.onFix!(fix());
  await flushPromises();
  for (const k of ['altitude', 'altitude-accuracy', 'speed', 'heading']) expect(text(w, k)).toBe('not available');

  fake.onFix!(fix({ altitude: 1820.4, altitudeAccuracy: 4.2, speed: 1.5, heading: 90 }));
  await flushPromises();
  expect(text(w, 'altitude')).toBe('5972 ft');
  expect(text(w, 'altitude-accuracy')).toBe('±14 ft');
  expect(text(w, 'speed')).toBe('3.4 mph');
  expect(text(w, 'heading')).toBe('90° E');
  settings.units = 'metric';
  await flushPromises();
  expect(text(w, 'altitude')).toBe('1820 m');
  expect(text(w, 'altitude-accuracy')).toBe('±4 m');
  expect(text(w, 'speed')).toBe('5.4 km/h');
  expect(text(w, 'accuracy')).toBe('±8 m');

  // standing still: phones give no real heading
  fake.onFix!(fix({ speed: 0, heading: 0 }));
  await flushPromises();
  expect(text(w, 'heading')).toBe('only while you move');
  expect(text(w, 'speed')).toBe('0.0 km/h');
  fake.onFix!(fix({ speed: Number.NaN, heading: Number.NaN, altitude: Number.NaN }));
  await flushPromises();
  expect(text(w, 'speed')).toBe('not available');
  expect(text(w, 'heading')).toBe('not available');
  expect(text(w, 'altitude')).toBe('not available');

  settings.coordFormat = 'dms';
  await flushPromises();
  expect(text(w, 'coords')).toBe(`33°18'0.0"N 108°27'0.0"W`);
  await w.get('[data-test="gps-copy"]').trigger('click');
  await flushPromises();
  expect(fake.copied).toEqual([`33°18'0.0"N 108°27'0.0"W`]);
  expect(text(w, 'copy')).toBe('Copied');
  w.unmount();
});

test('fixes that stop coming turn into "No fix", with the age of the last one', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'setTimeout', 'clearTimeout', 'Date'] });
  try {
    const w = mount(GpsPage);
    await vi.waitFor(() => expect(fake.watches).toBe(1));
    fake.onFix!(fix({ accuracy: 5 }));
    await flushPromises();
    expect(text(w, 'label')).toBe('Good');
    // the web app waits 2 minutes before "No fix" (a browser may send a fix only on a move)
    vi.advanceTimersByTime(125_000);
    await flushPromises();
    expect(text(w, 'label')).toBe('No fix');
    expect(w.find('[data-test="gps-accuracy"]').exists()).toBe(false);
    expect(text(w, 'age')).toBe('Updated 2 min ago');
    expect(text(w, 'tip')).toMatch(/^No GPS fix\./);
    w.unmount();
  } finally {
    vi.useRealTimers();
  }
});

test('left and shown again while the GPS is still starting: one watch only, and it stops', async () => {
  const before = fake.started;
  const a = holdMyLocation();
  a();
  const b = holdMyLocation();
  b(); // a second call does nothing
  const c = holdMyLocation();
  await flushPromises();
  expect(fake.started).toBe(before + 1);
  expect(fake.watches).toBe(1);
  b();
  expect(fake.watches).toBe(1);
  c();
  expect(fake.watches).toBe(0);
});
