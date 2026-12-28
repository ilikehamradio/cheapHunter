// Keep the screen on during an upload (src/lib/platform/keepAwake.ts): each change asked once, and a phone or
// browser that can't keep the screen on never stops the upload. Upload and the Gallery each hold it on their own.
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
  await keepScreenOn('upload', false);
  await keepScreenOn('gallery', false);
  plugin.log.length = 0;
});

test('on and off, each asked once', async () => {
  await keepScreenOn('upload', true);
  await keepScreenOn('upload', true);
  expect(screenKeptOn()).toBe(true);
  await keepScreenOn('upload', false);
  await keepScreenOn('upload', false);
  expect(screenKeptOn()).toBe(false);
  expect(plugin.log).toEqual(['on', 'off']);
});

test("not supported: no error, and it's still turned off afterward", async () => {
  plugin.fail = true;
  await expect(keepScreenOn('upload', true)).resolves.toBeUndefined();
  await expect(keepScreenOn('upload', false)).resolves.toBeUndefined();
  expect(plugin.log).toEqual(['on', 'off']);
});

test('two at once: one ending, even twice, leaves the other its hold', async () => {
  await keepScreenOn('upload', true);
  await keepScreenOn('gallery', true);
  await keepScreenOn('gallery', false);
  await keepScreenOn('gallery', false);
  expect([screenKeptOn(), plugin.log]).toEqual([true, ['on']]);
  await keepScreenOn('upload', false);
  expect([screenKeptOn(), plugin.log]).toEqual([false, ['on', 'off']]);
});

test('let go before the browser gave it: asked to let go only after', async () => {
  const { KeepAwake } = await import('@capacitor-community/keep-awake');
  let give!: () => void;
  vi.mocked(KeepAwake.keepAwake).mockImplementationOnce(() => new Promise<void>((r) => (give = () => (plugin.log.push('given'), r()))));
  const on = keepScreenOn('upload', true);
  await new Promise((r) => setTimeout(r, 0));
  const off = keepScreenOn('upload', false);
  await new Promise((r) => setTimeout(r, 0));
  expect(plugin.log).toEqual([]);
  give();
  await Promise.all([on, off]);
  expect(plugin.log).toEqual(['given', 'off']);
});
