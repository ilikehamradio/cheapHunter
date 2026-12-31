// GPS pill (src/components/GpsMeter.vue): it only reads the shared location, so it never turns the GPS on by itself;
// it shows while the map's watch runs, or when location is refused. The platform's location calls are faked.
import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils';
import { effectScope } from 'vue';

const gps = vi.hoisted(() => ({ allow: true, asked: 0, watching: 0, onFix: null as null | ((f: any) => void) }));
vi.mock('../../src/lib/platform/location', () => ({
  ensureLocationPermission: vi.fn(async () => {
    gps.asked++;
    return gps.allow;
  }),
  lastKnownFix: vi.fn(async () => null),
  watchFix: vi.fn((onFix: (f: any) => void) => {
    gps.watching++;
    gps.onFix = onFix;
    return () => {
      gps.watching--;
    };
  }),
}));
const toasts = vi.hoisted(() => [] as string[]);
vi.mock('../../src/composables/dialogs', () => ({ toast: vi.fn(async (m: string) => void toasts.push(m)) }));
const pushed = vi.hoisted(() => [] as string[]);
vi.mock('@ionic/vue', () => ({ useIonRouter: () => ({ push: (p: string) => void pushed.push(p) }) }));

import GpsMeter from '../../src/components/GpsMeter.vue';
import { resetMyLocationForTests, useMyLocation } from '../../src/composables/useMyLocation';
import { settings } from '../../src/lib/settings';

// a fresh launch for each test, in any order (the location state is the app's, kept between tests)
enableAutoUnmount(afterEach);
beforeEach(() => {
  resetMyLocationForTests();
  Object.assign(gps, { allow: true, asked: 0, watching: 0, onFix: null });
  toasts.length = pushed.length = 0;
});

const fix = (accuracy: number | null, time = Date.now()) => ({ lon: -108.45, lat: 33.3, accuracy, altitude: null, heading: null, speed: null, time });

test('never starts the GPS on its own, and stays hidden while nothing else uses it', async () => {
  const w = mount(GpsMeter);
  await flushPromises();
  expect(gps.asked).toBe(0);
  expect(gps.watching).toBe(0);
  expect(w.find('[data-test="gps-meter"]').exists()).toBe(false);
  w.unmount();
});

test('while the map watches the GPS: "GPS good / fair / weak · within …"; a tap opens the GPS page, with no toast', async () => {
  gps.allow = true;
  settings.units = 'metric';
  const scope = effectScope();
  scope.run(() => useMyLocation());
  await vi.waitFor(() => expect(gps.watching).toBe(1));
  const w = mount(GpsMeter);
  await flushPromises();
  expect(w.get('[data-test="gps-meter"]').text()).toBe('No GPS fix');
  gps.onFix!(fix(8));
  await flushPromises();
  const pill = w.get('[data-test="gps-meter"]');
  expect(pill.text()).toBe('GPS good · within 8 m');
  expect(pill.classes()).toContain('good');
  gps.onFix!(fix(22));
  await flushPromises();
  expect(pill.text()).toBe('GPS fair · within 22 m');
  gps.onFix!(fix(75));
  await flushPromises();
  expect(pill.text()).toBe('GPS weak · within 75 m, wait a moment');
  settings.units = 'imperial';
  await flushPromises();
  expect(pill.text()).toBe('GPS weak · within 246 ft, wait a moment');
  // the tap stays on the pill (nothing under it, such as a parcel on the map, gets it) and opens the page
  const outer = vi.fn();
  w.element.parentElement?.addEventListener('click', outer);
  await pill.trigger('click');
  expect(pushed).toEqual(['/gps']);
  expect(toasts).toEqual([]);
  expect(outer).not.toHaveBeenCalled();
  // the meter adds no watch of its own
  expect(gps.watching).toBe(1);
  w.unmount();
  scope.stop();
  expect(gps.watching).toBe(0);
});

test('a fix that stops updating turns into "No GPS fix"', async () => {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  try {
    const scope = effectScope();
    scope.run(() => useMyLocation());
    await vi.waitFor(() => expect(gps.watching).toBe(1));
    settings.units = 'metric';
    gps.onFix!(fix(5));
    const w = mount(GpsMeter);
    await flushPromises();
    expect(w.get('[data-test="gps-meter"]').text()).toBe('GPS good · within 5 m');
    // the web app (a browser may send fixes only on a move) waits 2 minutes; the Android app 15 s (gpsQuality tests)
    vi.advanceTimersByTime(20_000);
    await flushPromises();
    expect(w.get('[data-test="gps-meter"]').text()).toBe('GPS good · within 5 m');
    vi.advanceTimersByTime(105_000);
    await flushPromises();
    expect(w.get('[data-test="gps-meter"]').text()).toBe('No GPS fix');
    w.unmount();
    scope.stop();
  } finally {
    vi.useRealTimers();
  }
});

test('the coordinate control has five quality bars with accessible accuracy and its own GPS action', async () => {
  gps.allow = true;
  settings.units = 'metric';
  const scope = effectScope();
  scope.run(() => useMyLocation());
  await vi.waitFor(() => expect(gps.watching).toBe(1));
  const w = mount(GpsMeter, { props: { embedded: true } });
  for (const [accuracy, lit, level] of [[4, 5, 'good'], [9, 4, 'good'], [14, 3, 'fair'], [27, 2, 'fair'], [60, 1, 'poor']] as const) {
    gps.onFix!(fix(accuracy));
    await flushPromises();
    const meter = w.get('[data-test="gps-meter"]');
    expect(meter.text()).toBe('');
    expect(meter.findAll('.bars i')).toHaveLength(5);
    expect(meter.findAll('.lit')).toHaveLength(lit);
    expect(meter.classes()).toContain(level);
    expect(meter.attributes('aria-label')).toContain(`within ${accuracy} m`);
  }
  await w.get('button').trigger('click');
  expect(pushed.at(-1)).toBe('/gps');
  w.unmount();
  scope.stop();
});
