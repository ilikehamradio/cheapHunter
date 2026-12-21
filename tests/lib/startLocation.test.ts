const mockLoc = {
  perm: 'granted' as string,
  last: null as null | { coords: { latitude: number; longitude: number } },
  fresh: null as null | { coords: { latitude: number; longitude: number } } | 'hang' | 'error',
  lastOpts: null as any,
};
const toFix = (p: { coords: { latitude: number; longitude: number } } | null) => (p ? { lon: p.coords.longitude, lat: p.coords.latitude } : null);
vi.mock('../../src/lib/platform/location', () => ({
  ensureLocationPermission: async () => mockLoc.perm === 'granted',
  lastKnownFix: async (maxAge: number) => {
    mockLoc.lastOpts = { maxAge };
    return toFix(mockLoc.last);
  },
  // the real currentFix() resolves null on error/timeout
  currentFix: () =>
    mockLoc.fresh === 'hang' ? new Promise(() => {}) : mockLoc.fresh === 'error' ? Promise.resolve(null) : Promise.resolve(toFix(mockLoc.fresh)),
}));

import { LAUNCH_ZOOM, locateOnLaunch } from '../../src/lib/startLocation';

const at = (lat: number, lon: number) => ({ coords: { latitude: lat, longitude: lon } });
const camp = at(40.07, -89.26); // hunting camp

beforeEach(() => {
  mockLoc.perm = 'granted';
  mockLoc.last = null;
  mockLoc.fresh = null;
});

test('launch zoom is close enough to load property lines', () => {
  expect(LAUNCH_ZOOM).toBeGreaterThanOrEqual(13);
});

test('no permission → leaves the map alone', async () => {
  mockLoc.perm = 'denied';
  const onFix = vi.fn();
  expect(await locateOnLaunch({ onFix, userMoved: () => false })).toBe('denied');
  expect(onFix).not.toHaveBeenCalled();
});

test('uses the last known fix instantly, ignoring very old ones', async () => {
  mockLoc.last = camp;
  const onFix = vi.fn();
  expect(await locateOnLaunch({ onFix, userMoved: () => false })).toBe('centered');
  expect(onFix).toHaveBeenCalledTimes(1);
  expect(onFix).toHaveBeenCalledWith([-89.26, 40.07], false);
  expect(mockLoc.lastOpts.maxAge).toBe(6 * 3600e3);
});

test('a fresh fix nearby does not move the map again', async () => {
  mockLoc.last = camp;
  mockLoc.fresh = at(40.0705, -89.2605); // ~70 m away
  const onFix = vi.fn();
  await locateOnLaunch({ onFix, userMoved: () => false });
  expect(onFix).toHaveBeenCalledTimes(1);
});

test('a fresh fix far from the stale one refines the view', async () => {
  mockLoc.last = at(36.16, -86.78); // Nashville, from yesterday
  mockLoc.fresh = camp;
  const onFix = vi.fn();
  await locateOnLaunch({ onFix, userMoved: () => false });
  expect(onFix.mock.calls).toEqual([
    [[-86.78, 36.16], false],
    [[-89.26, 40.07], true],
  ]);
});

test('no last-known fix → centers on the fresh fix', async () => {
  mockLoc.fresh = camp;
  const onFix = vi.fn();
  expect(await locateOnLaunch({ onFix, userMoved: () => false })).toBe('centered');
  expect(onFix).toHaveBeenCalledWith([-89.26, 40.07], false);
});

test('never moves the map once the user has moved it', async () => {
  mockLoc.last = camp;
  mockLoc.fresh = at(36.16, -86.78);
  const onFix = vi.fn();
  expect(await locateOnLaunch({ onFix, userMoved: () => true })).toBe('user-moved');
  expect(onFix).not.toHaveBeenCalled();
});

test('user moves the map while waiting for GPS → the late fix is ignored', async () => {
  mockLoc.last = camp;
  mockLoc.fresh = at(36.16, -86.78);
  let moved = false;
  const onFix = vi.fn(() => {
    moved = true; // user starts panning right after the first jump
  });
  await locateOnLaunch({ onFix, userMoved: () => moved });
  expect(onFix).toHaveBeenCalledTimes(1);
});

test('GPS errors or never answers (indoors) → gives up quietly', async () => {
  mockLoc.fresh = 'error';
  expect(await locateOnLaunch({ onFix: vi.fn(), userMoved: () => false })).toBe('no-fix');
  mockLoc.fresh = 'hang';
  const onFix = vi.fn();
  expect(await locateOnLaunch({ onFix, userMoved: () => false, freshTimeoutMs: 20 })).toBe('no-fix');
  expect(onFix).not.toHaveBeenCalled();
});
