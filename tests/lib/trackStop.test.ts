/** Stop track: asked first, then a "Track saved" note with the length and View. Record: asked first, until "Don't ask again". */
const confirm = vi.hoisted(() => vi.fn(async (..._a: unknown[]) => true));
const toastCreate = vi.hoisted(() => vi.fn(async (_o: Record<string, unknown>) => ({ present: vi.fn() })));
const stop = vi.hoisted(() => vi.fn(async (): Promise<{ name: string; distance: number; empty?: boolean }> => ({ name: 'Track 1', distance: 965.6 })));
// the note goes through the shared toast (presentToast), like every toast in the app
const start = vi.hoisted(() => vi.fn(async () => {}));
const box = vi.hoisted(() => vi.fn(async (..._a: unknown[]): Promise<{ checked: boolean } | null> => ({ checked: false })));
const settingsMock = vi.hoisted(() => ({ units: 'imperial', askBeforeRecording: true }));
vi.mock('../../src/composables/dialogs', () => ({ confirmDialog: confirm, confirmWithBox: box, presentToast: toastCreate }));
vi.mock('../../src/lib/tracking', () => ({ tracking: { stop, start } }));
vi.mock('../../src/lib/settings', () => ({ settings: settingsMock, setSettings: (p: object) => Object.assign(settingsMock, p) }));

import { Capacitor } from '@capacitor/core';
import { NOTHING_RECORDED, START_RECORDING_TEXT, START_RECORDING_TITLE, START_RECORDING_WEB_TEXT, savedTrackText, startTrackAsked, stopTrackAsked } from '../../src/composables/trackStop';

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

describe('Record asks first', () => {
  beforeEach(() => {
    start.mockClear();
    box.mockClear();
    settingsMock.askBeforeRecording = true;
  });

  test('asks "Start recording your walk?" with Start, Cancel and Don\'t ask again', async () => {
    expect(await startTrackAsked()).toBe(true);
    // a browser: no promise about the screen off
    expect(box).toHaveBeenCalledWith(START_RECORDING_TITLE, START_RECORDING_WEB_TEXT, 'Start', "Don't ask again");
    expect(START_RECORDING_WEB_TEXT).toMatch(/^Keep the screen on/);
    const native = vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    await startTrackAsked();
    expect(box).toHaveBeenLastCalledWith(START_RECORDING_TITLE, START_RECORDING_TEXT, 'Start', "Don't ask again");
    native.mockRestore();
    start.mockClear();
    await startTrackAsked();
    expect(START_RECORDING_TITLE).toBe('Start recording your walk?');
    expect(START_RECORDING_TEXT).toMatch(/^It keeps going with the screen off\./);
    expect(start).toHaveBeenCalledTimes(1);
    expect(settingsMock.askBeforeRecording).toBe(true);
  });

  test('Cancel starts nothing', async () => {
    box.mockResolvedValueOnce(null);
    expect(await startTrackAsked()).toBe(false);
    expect(start).not.toHaveBeenCalled();
  });

  test("Don't ask again is remembered, and then Record starts at once", async () => {
    box.mockResolvedValueOnce({ checked: true });
    expect(await startTrackAsked()).toBe(true);
    expect(settingsMock.askBeforeRecording).toBe(false);
    box.mockClear();
    expect(await startTrackAsked()).toBe(true);
    expect(box).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledTimes(2);
  });

  test('Stop recording says to tap Record for a new one', async () => {
    confirm.mockResolvedValueOnce(false);
    await stopTrackAsked();
    expect(confirm.mock.calls[0][1]).toBe('The track so far is saved. Tap Record to start a new one.');
  });
});
