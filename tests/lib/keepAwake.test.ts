// Keep the screen on during an upload (src/lib/platform/keepAwake.ts): each change asked once, and a phone or
// browser that can't keep the screen on never stops the upload.
const plugin = vi.hoisted(() => ({ log: [] as string[], fail: false }));
vi.mock('@capacitor-community/keep-awake', () => ({
  KeepAwake: {
    keepAwake: vi.fn(async () => {
      plugin.log.push('on');
      if (plugin.fail) throw new Error('not supported');
    }),
    allowSleep: vi.fn(async () => {
      plugin.log.push('off');
      if (plugin.fail) throw new Error('not supported');
    }),
  },
}));
import { keepScreenOn, screenKeptOn } from '../../src/lib/platform/keepAwake';

beforeEach(async () => {
  plugin.fail = false;
  await keepScreenOn(false);
  plugin.log.length = 0;
});

test('on and off, each asked once', async () => {
  await keepScreenOn(true);
  await keepScreenOn(true);
  expect(screenKeptOn()).toBe(true);
  await keepScreenOn(false);
  await keepScreenOn(false);
  expect(screenKeptOn()).toBe(false);
  expect(plugin.log).toEqual(['on', 'off']);
});

test("not supported: no error, and it's still turned off afterwards", async () => {
  plugin.fail = true;
  await expect(keepScreenOn(true)).resolves.toBeUndefined();
  await expect(keepScreenOn(false)).resolves.toBeUndefined();
  expect(plugin.log).toEqual(['on', 'off']);
});
