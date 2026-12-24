/** Stop track: asked first, then a "Track saved" note with the length and View. */
const confirm = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => true));
const toastCreate = vi.hoisted(() => vi.fn(async (_o: Record<string, unknown>) => ({ present: vi.fn() })));
const stop = vi.hoisted(() => vi.fn(async (): Promise<{ name: string; distance: number; empty?: boolean }> => ({ name: 'Track 1', distance: 965.6 })));
// the note goes through the shared toast (presentToast), like every toast in the app
vi.mock('../../src/composables/dialogs', () => ({ confirmDialog: confirm, presentToast: toastCreate }));
vi.mock('../../src/lib/tracking', () => ({ tracking: { stop } }));

import { NOTHING_RECORDED, savedTrackText, stopTrackAsked } from '../../src/composables/trackStop';

beforeEach(() => {
  confirm.mockClear();
  stop.mockClear();
  toastCreate.mockClear();
});

test('the saved note gives the length in the chosen units', () => {
  expect(savedTrackText({ distance: 965.6 }, 'imperial')).toBe('Track saved · 0.60 mi');
  expect(savedTrackText(null, 'metric')).toBe('Track saved');
});

test('Cancel keeps recording', async () => {
  confirm.mockResolvedValueOnce(false);
  expect(await stopTrackAsked()).toBe(false);
  expect(stop).not.toHaveBeenCalled();
});

test('Stop stops, then the note offers View', async () => {
  const view = vi.fn();
  expect(await stopTrackAsked(view)).toBe(true);
  expect(confirm.mock.calls[0].slice(0, 1)).toEqual(['Stop recording?']);
  expect(confirm.mock.calls[0][3]).toBe(true); // red
  expect(stop).toHaveBeenCalledTimes(1);
  const opts = toastCreate.mock.calls[0][0] as { message: string; buttons: { text: string; handler: () => void }[] };
  expect(opts.message).toMatch(/^Track saved · /);
  expect(opts.buttons[0].text).toBe('View');
});

test('stopped with nothing recorded: says so plainly, and offers no View (nothing was kept)', async () => {
  stop.mockResolvedValueOnce({ name: '', distance: 0, empty: true });
  expect(await stopTrackAsked(vi.fn())).toBe(true);
  const opts = toastCreate.mock.calls[0][0] as { message: string; buttons?: unknown };
  expect(opts.message).toBe(NOTHING_RECORDED);
  expect(NOTHING_RECORDED).toBe('Nothing recorded \u2014 track not saved');
  expect(opts.buttons).toBeUndefined();
});
