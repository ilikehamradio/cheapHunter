// The "you are here" watch (src/composables/useMyLocation.ts): location refused at first start (perhaps by mistake) is
// asked for again from a tap, and the watch starts once it's allowed. The platform's location calls are faked.
import { effectScope } from 'vue';

const perm = vi.hoisted(() => ({ answers: [] as boolean[], asked: 0, watching: 0 }));
vi.mock('../../src/lib/platform/location', () => ({
  ensureLocationPermission: vi.fn(async () => {
    perm.asked++;
    return perm.answers.shift() ?? false;
  }),
  lastKnownFix: vi.fn(async () => null),
  watchFix: vi.fn(() => {
    perm.watching++;
    return () => {};
  }),
}));

import { retryLocation, useMyLocation } from '../../src/composables/useMyLocation';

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
