// Gallery picks close the camera library's spinner if it got stuck (a race in ioncamera-android, found on an
// emulator: the spinner covered the app after picking a QR code photo).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const camera = vi.hoisted(() => ({ chooseFromGallery: vi.fn() }));
const dismiss = vi.hoisted(() => vi.fn(async () => {}));
const platform = vi.hoisted(() => ({ name: 'android' }));
vi.mock('@capacitor/camera', () => ({ Camera: camera }));
vi.mock('@capacitor/core', async (orig) => ({
  ...(await orig<any>()),
  Capacitor: { getPlatform: () => platform.name, isNativePlatform: () => platform.name !== 'web' },
  registerPlugin: () => ({ dismiss }),
}));

import { chooseFromGallery } from '../../src/lib/platform/gallery';

beforeEach(() => {
  camera.chooseFromGallery.mockReset();
  dismiss.mockClear();
  platform.name = 'android';
});

test('android: after a pick, a stuck spinner is closed', async () => {
  camera.chooseFromGallery.mockResolvedValue({ results: [{ webPath: 'blob:x' }] });
  expect((await chooseFromGallery({ limit: 1 } as any)).results).toHaveLength(1);
  expect(dismiss).toHaveBeenCalledTimes(1);
});

test('android: also after a cancel or an error, and the error still reaches the caller', async () => {
  camera.chooseFromGallery.mockRejectedValue(new Error('User cancelled photos app'));
  await expect(chooseFromGallery({ limit: 1 } as any)).rejects.toThrow('cancelled');
  expect(dismiss).toHaveBeenCalledTimes(1);
});

test('a failing dismiss never hides the photos', async () => {
  dismiss.mockRejectedValueOnce(new Error('not implemented'));
  camera.chooseFromGallery.mockResolvedValue({ results: [] });
  await expect(chooseFromGallery({ limit: 1 } as any)).resolves.toEqual({ results: [] });
});

test('other platforms: no native call', async () => {
  platform.name = 'web';
  camera.chooseFromGallery.mockResolvedValue({ results: [] });
  await chooseFromGallery({ limit: 1 } as any);
  expect(dismiss).not.toHaveBeenCalled();
});

test('every gallery pick in the app goes through the helper', () => {
  const files: string[] = [];
  const walk = (d: string) => readdirSync(d).forEach((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : /\.(ts|vue)$/.test(f) && files.push(join(d, f))));
  walk('src');
  const direct = files.filter((f) => !f.endsWith('platform/gallery.ts') && /Camera\.chooseFromGallery\(/.test(readFileSync(f, 'utf8')));
  expect(direct).toEqual([]);
});
