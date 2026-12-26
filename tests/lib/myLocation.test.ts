// The "you are here" watch (src/composables/useMyLocation.ts): location refused at first start (perhaps by mistake) is
// asked for again from a tap, and the watch starts once it's allowed. The platform's location calls are faked.
import { effectScope } from 'vue';

const perm = vi.hoisted(() => ({ answers: [] as boolean[], asked: 0, watching: 0, stopped: 0, onError: null as null | ((e: unknown) => void) }));
vi.mock('../../src/lib/platform/location', () => ({
  ensureLocationPermission: vi.fn(async () => {
    perm.asked++;
    return perm.answers.shift() ?? false;
  }),
  lastKnownFix: vi.fn(async () => null),
  watchFix: vi.fn((_onFix: unknown, onError: (e: unknown) => void) => {
    perm.watching++;
    perm.onError = onError;
    return () => void perm.stopped++;
  }),
}));

import { isPermissionDenied, resetMyLocationForTests, retryLocation, useMyLocation } from '../../src/composables/useMyLocation';

// a fresh launch for each test, in any order (the location state is the app's, kept between tests)
beforeEach(() => {
  resetMyLocationForTests();
  Object.assign(perm, { answers: [], asked: 0, watching: 0, stopped: 0, onError: null });
});

test('refused at first, allowed when asked again from a tap: the watch starts', async () => {
  perm.answers = [false, true];
  const scope = effectScope();
  const { status } = scope.run(() => useMyLocation())!;
  await vi.waitFor(() => expect(status.value).toBe('denied'));
  expect(perm.watching).toBe(0);
  expect(await retryLocation()).toBe(true);
  expect(perm.asked).toBe(2);
  expect(perm.watching).toBe(1);
  expect(status.value).not.toBe('denied');
  // allowed now: a tap doesn't ask again
  expect(await retryLocation()).toBe(true);
  expect(perm.asked).toBe(2);
  scope.stop();
});

test('the web app: a refused location (the browser\'s PERMISSION_DENIED, code 1) says "denied", not "waiting for a GPS fix" (A26)', async () => {
  perm.answers = [true, true];
  perm.watching = 0;
  perm.stopped = 0;
  const scope = effectScope();
  const { status } = scope.run(() => useMyLocation())!;
  await vi.waitFor(() => expect(perm.watching).toBe(1));
  perm.onError!({ code: 1, message: 'User denied Geolocation' });
  expect(status.value).toBe('denied');
  expect(perm.stopped).toBe(1); // that watch is done; a tap asks again
  // asked again from a tap: a new watch starts
  await retryLocation();
  expect(perm.watching).toBe(2);
  // no signal / timeout (code 2, 3) is still "unavailable"
  perm.onError!({ code: 3, message: 'Timeout expired' });
  expect(status.value).toBe('unavailable');
  scope.stop();
});

test('which location errors mean "refused"', () => {
  expect(isPermissionDenied({ code: 1 })).toBe(true);
  expect(isPermissionDenied(new Error('Location permission was denied'))).toBe(true);
  expect(isPermissionDenied({ code: 2, message: 'Position unavailable' })).toBe(false);
  expect(isPermissionDenied({ code: 3, message: 'Timeout expired' })).toBe(false);
  expect(isPermissionDenied(null)).toBe(false);
});
