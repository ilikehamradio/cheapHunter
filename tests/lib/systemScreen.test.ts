/**
 * Buttons that open one of the phone's slow screens (photo picker, camera, share sheet, sign-in page): the shared
 * helper shows the press first, takes no second tap, and always lets go. Made-up data; no device runs here.
 */
const app = vi.hoisted(() => ({ listeners: {} as Record<string, (() => void)[]>, native: false, platform: 'web' }));
vi.mock('@capacitor/app', () => ({
  App: {
    addListener: (name: string, cb: () => void) => {
      (app.listeners[name] ??= []).push(cb);
      return Promise.resolve({ remove: async () => void (app.listeners[name] = app.listeners[name].filter((x) => x !== cb)) });
    },
  },
}));
vi.mock('@capacitor/core', async (orig) => {
  const real: any = await orig();
  return { ...real, Capacitor: { ...real.Capacitor, isNativePlatform: () => app.native, getPlatform: () => app.platform } };
});

import {
  afterPaint, HINT_AFTER_MS, OPENING_MAX_MS, opening, openSystemScreen, reading, resetSystemScreenForTests, setSystemScreenHint, SystemScreenBusy, systemScreen,
  waiting, WEB_BACK_MAX_MS,
} from '../../src/lib/platform/systemScreen';

const tick = () => new Promise((r) => setTimeout(r, 0));
const deferred = <T>() => {
  let ok!: (v: T) => void;
  let no!: (e: unknown) => void;
  const p = new Promise<T>((a, b) => ((ok = a), (no = b)));
  return { p, ok, no };
};
function visibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}
const emit = (name: string) => (app.listeners[name] ?? []).forEach((f) => f());

beforeEach(() => {
  resetSystemScreenForTests();
  app.listeners = {};
  app.native = false;
  app.platform = 'web';
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
});
afterEach(() => vi.useRealTimers());

test('the press shows first: the spinner is on at once, and the system screen is only asked for after a painted frame', async () => {
  const frames: FrameRequestCallback[] = [];
  const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((cb) => (frames.push(cb), frames.length));
  const d = deferred<string>();
  const open = vi.fn(() => d.p);
  const p = openSystemScreen('choose', open);
  expect(opening('choose')).toBe(true); // synchronously, before anything else runs
  expect(waiting('choose')).toBe(true);
  await tick();
  expect(open).not.toHaveBeenCalled(); // no frame painted yet
  frames.shift()!(0);
  await tick();
  expect(open).not.toHaveBeenCalled(); // one frame: the change is drawn in the next
  frames.shift()!(0);
  await tick();
  expect(open).toHaveBeenCalledTimes(1);
  d.ok('done');
  expect(await p).toBe('done');
  expect(systemScreen).toEqual({ id: null, phase: null });
  raf.mockRestore();
});

test('a page that cannot paint (hidden tab) still opens the screen shortly after', async () => {
  vi.useFakeTimers();
  const raf = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation(() => 0); // never fires
  let done = false;
  void afterPaint().then(() => (done = true));
  await vi.advanceTimersByTimeAsync(79);
  expect(done).toBe(false);
  await vi.advanceTimersByTimeAsync(2);
  expect(done).toBe(true);
  raf.mockRestore();
});

test('spinner until the picker is on screen, then "reading" once back, then free', async () => {
  app.native = true;
  const d = deferred<number>();
  const p = openSystemScreen('choose', () => d.p);
  await tick();
  expect([opening('choose'), reading('choose'), waiting('choose')]).toEqual([true, false, true]);
  visibility('hidden'); // the picker covers the app
  expect([opening('choose'), reading('choose'), waiting('choose')]).toEqual([false, false, true]);
  visibility('visible'); // photos picked, the selection is being read
  expect([opening('choose'), reading('choose'), waiting('choose')]).toEqual([false, true, true]);
  d.ok(3);
  expect(await p).toBe(3);
  expect([opening('choose'), reading('choose'), waiting('choose')]).toEqual([false, false, false]);
});

test('a sheet that only covers part of the screen (share): the app pausing counts as "it is up"', async () => {
  app.native = true;
  const d = deferred<void>();
  const p = openSystemScreen('share', () => d.p);
  await tick();
  emit('pause');
  expect(systemScreen.phase).toBe('away');
  emit('resume');
  expect(systemScreen.phase).toBe('back');
  window.dispatchEvent(new Event('blur'));
  expect(systemScreen.phase).toBe('away');
  window.dispatchEvent(new Event('focus'));
  expect(systemScreen.phase).toBe('back');
  d.ok();
  await p;
});

test('repeat taps are dropped like a cancel while one is opening, open, or being read; the first is untouched', async () => {
  app.native = true;
  const d = deferred<string>();
  const open = vi.fn(() => d.p);
  const first = openSystemScreen('choose', open);
  const again = openSystemScreen('choose', open); // the same instant
  const other = openSystemScreen('camera', open); // another slow screen, too
  await expect(again).rejects.toBeInstanceOf(SystemScreenBusy);
  await expect(other).rejects.toThrow(/cancel/i); // every caller's cancel handling drops it quietly
  await tick();
  visibility('hidden');
  await expect(openSystemScreen('choose', open)).rejects.toBeInstanceOf(SystemScreenBusy);
  visibility('visible');
  await expect(openSystemScreen('choose', open)).rejects.toBeInstanceOf(SystemScreenBusy);
  expect(open).toHaveBeenCalledTimes(1);
  expect(waiting('choose')).toBe(true); // the dropped taps didn't free or steal it
  d.ok('x');
  expect(await first).toBe('x');
  // and afterwards the button works again
  expect(await openSystemScreen('choose', async () => 'y')).toBe('y');
});

test.each([
  ['a cancel', new Error('pickFiles canceled.')],
  ['an error', new Error('boom')],
  ['a refused permission', new Error('User denied access to camera')],
  ['junk thrown', null],
  ['a string thrown', 'nope'],
])('it lets go after %s, and the error reaches the caller as it was', async (_n, err) => {
  await expect(openSystemScreen('camera', () => Promise.reject(err))).rejects.toBe(err);
  expect(systemScreen).toEqual({ id: null, phase: null });
  expect(app.listeners.pause ?? []).toEqual([]); // nothing left listening
  expect(await openSystemScreen('camera', async () => 1)).toBe(1);
});

test('an opener that throws at once (not a promise) lets go too', async () => {
  await expect(openSystemScreen('camera', (() => { throw new Error('sync'); }) as never)).rejects.toThrow('sync');
  expect(waiting('camera')).toBe(false);
});

test('nothing ever came up and nothing answered: the button is freed after a few seconds', async () => {
  vi.useFakeTimers();
  const never = new Promise<string>(() => {});
  void openSystemScreen('choose', () => never);
  await vi.advanceTimersByTimeAsync(OPENING_MAX_MS - 10);
  expect(opening('choose')).toBe(true);
  await vi.advanceTimersByTimeAsync(20);
  expect(systemScreen).toEqual({ id: null, phase: null });
  // a late answer from the stuck call can't free a newer one
  const d = deferred<number>();
  const p = openSystemScreen('choose', () => d.p);
  await vi.advanceTimersByTimeAsync(100);
  expect(opening('choose')).toBe(true);
  d.ok(1);
  await p;
});

test('web: back in the page with no answer (a file dialog closed without a word) frees the button; a phone waits for its answer', async () => {
  vi.useFakeTimers();
  const never = new Promise<string>(() => {});
  void openSystemScreen('restore', () => never);
  await vi.advanceTimersByTimeAsync(100);
  visibility('hidden');
  await vi.advanceTimersByTimeAsync(60000); // however long the dialog is up, nothing is freed under it
  expect(waiting('restore')).toBe(true);
  visibility('visible');
  await vi.advanceTimersByTimeAsync(WEB_BACK_MAX_MS - 10);
  expect(reading('restore')).toBe(true);
  await vi.advanceTimersByTimeAsync(20);
  expect(waiting('restore')).toBe(false);

  resetSystemScreenForTests();
  app.native = true;
  void openSystemScreen('choose', () => never);
  await vi.advanceTimersByTimeAsync(100);
  visibility('hidden');
  visibility('visible');
  await vi.advanceTimersByTimeAsync(10 * 60e3); // a whole card of photos being read
  expect(reading('choose')).toBe(true);
});

test('a call with no button of its own says so in words if the screen is slow, and the words go when it is up', async () => {
  vi.useFakeTimers();
  const dismiss = vi.fn();
  const show = vi.fn(async () => ({ dismiss }));
  setSystemScreenHint({ show });
  const d = deferred<void>();
  const p = openSystemScreen('camera', () => d.p, { label: 'Opening the camera…' });
  await vi.advanceTimersByTimeAsync(HINT_AFTER_MS - 10);
  expect(show).not.toHaveBeenCalled(); // a fast screen never flashes words
  await vi.advanceTimersByTimeAsync(20);
  expect(show).toHaveBeenCalledWith('Opening the camera…');
  visibility('hidden');
  expect(dismiss).toHaveBeenCalledTimes(1);
  d.ok();
  await p;
});

test('fast screens show no words; words that fail to show never break the call; no label, no words', async () => {
  vi.useFakeTimers();
  const show = vi.fn(async () => {
    throw new Error('no toast');
  });
  setSystemScreenHint({ show });
  const fast = openSystemScreen('share', async () => 'ok', { label: 'Opening Share…' });
  await vi.advanceTimersByTimeAsync(HINT_AFTER_MS + 50);
  expect(await fast).toBe('ok');
  expect(show).not.toHaveBeenCalled();
  const d = deferred<string>();
  const slow = openSystemScreen('share', () => d.p, { label: 'Opening Share…' });
  await vi.advanceTimersByTimeAsync(HINT_AFTER_MS + 50);
  expect(show).toHaveBeenCalledTimes(1);
  d.ok('fine');
  expect(await slow).toBe('fine');
  const d2 = deferred<string>();
  const quiet = openSystemScreen('x', () => d2.p);
  await vi.advanceTimersByTimeAsync(HINT_AFTER_MS + 50);
  expect(show).toHaveBeenCalledTimes(1);
  d2.ok('');
  await quiet;
});
