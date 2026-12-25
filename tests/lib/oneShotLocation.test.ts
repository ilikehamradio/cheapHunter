// Android 10 and older without Google Play services: the GPS plugin's getCurrentPosition closed the app when a second
// reading arrived ("Already resumed", found on an Android 8 emulator with Capacitor 8 and 9). There a one-time reading
// is the first live update instead, and the live updates stop right after it.
const geo = vi.hoisted(() => ({
  platform: 'android',
  getCurrent: vi.fn(),
  watches: [] as { opts: Record<string, unknown>; cb: (p: unknown, err?: unknown) => void; id: string }[],
  cleared: [] as string[],
}));
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: { isNativePlatform: () => true, getPlatform: () => geo.platform },
}));
vi.mock('@capacitor/geolocation', () => ({
  Geolocation: {
    getCurrentPosition: (o: unknown) => geo.getCurrent(o),
    watchPosition: async (opts: Record<string, unknown>, cb: (p: unknown, err?: unknown) => void) => {
      const id = `w${geo.watches.length + 1}`;
      geo.watches.push({ opts, cb, id });
      return id;
    },
    clearWatch: async ({ id }: { id: string }) => void geo.cleared.push(id),
  },
}));

import { currentFix, lastKnownFix, oneShotByWatch } from '../../src/lib/platform/location';

const UA8 = 'Mozilla/5.0 (Linux; Android 8.0.0; sdk_gphone_x86_64 Build/OSR1.180418.026; wv) AppleWebKit/537.36 Chrome/138.0.7204.0 Mobile Safari/537.36';
const UA14 = 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 Chrome/145.0.0.0 Mobile Safari/537.36';
const pos = (t = Date.now(), lat = 33.3, lon = -108.45) => ({ timestamp: t, coords: { latitude: lat, longitude: lon, accuracy: 5 } });
const setUA = (ua: string) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });

beforeEach(() => {
  geo.platform = 'android';
  geo.getCurrent.mockReset();
  geo.watches.length = 0;
  geo.cleared.length = 0;
});

test('Android 10 and older read once through live updates; newer Android, iPhone and the web keep getCurrentPosition', () => {
  expect(oneShotByWatch('android', UA8)).toBe(true);
  expect(oneShotByWatch('android', UA8.replace('Android 8.0.0', 'Android 10'))).toBe(true);
  expect(oneShotByWatch('android', UA8.replace('Android 8.0.0', 'Android 11'))).toBe(false);
  expect(oneShotByWatch('android', UA14)).toBe(false);
  expect(oneShotByWatch('ios', UA8)).toBe(false);
  expect(oneShotByWatch('web', UA8)).toBe(false);
  expect(oneShotByWatch('android', '')).toBe(false);
});

test('on Android 8 a current fix is the first live update, and the updates stop at once', async () => {
  setUA(UA8);
  const got = currentFix(true, 15000);
  await Promise.resolve();
  await Promise.resolve();
  expect(geo.getCurrent).not.toHaveBeenCalled();
  expect(geo.watches).toHaveLength(1);
  expect(geo.watches[0].opts).toMatchObject({ enableHighAccuracy: true, timeout: 15000 });
  geo.watches[0].cb(pos());
  geo.watches[0].cb(pos()); // a second reading right behind the first: nothing happens
  const fix = await got;
  expect(fix).toMatchObject({ lat: 33.3, lon: -108.45, accuracy: 5 });
  await Promise.resolve();
  expect(geo.cleared).toEqual(['w1']);
});

test('on Android 8 a last known fix skips readings older than asked and gives up after 1.5 s', async () => {
  vi.useFakeTimers();
  try {
    setUA(UA8);
    const got = lastKnownFix(60e3);
    await vi.advanceTimersByTimeAsync(0);
    geo.watches[0].cb(pos(Date.now() - 5 * 60e3)); // too old
    await vi.advanceTimersByTimeAsync(1600);
    expect(await got).toBeNull();
    expect(geo.cleared).toEqual(['w1']);
  } finally {
    vi.useRealTimers();
  }
});

test('on newer Android a one-time reading still uses getCurrentPosition', async () => {
  setUA(UA14);
  geo.getCurrent.mockResolvedValue(pos());
  expect(await currentFix()).toMatchObject({ lat: 33.3 });
  expect(await lastKnownFix(60e3)).toMatchObject({ lat: 33.3 });
  expect(geo.getCurrent).toHaveBeenCalledTimes(2);
  expect(geo.watches).toHaveLength(0);
});
