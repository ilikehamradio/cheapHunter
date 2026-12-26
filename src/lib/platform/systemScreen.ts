/**
 * Opening one of the phone's own screens from a button: the photo or file picker, the camera, the share sheet, the
 * sign-in page. They can take a second or more to come up, and the page stops drawing the moment the system takes
 * over, so a button that calls one directly never even looks pressed. Every such call in the app goes through
 * openSystemScreen:
 *
 *  - the button's busy look is on screen first (the call waits for one painted frame, a few hundredths of a second);
 *  - `opening(id)` says which button to put the small spinner on, until the system's screen is up;
 *  - taps while one is opening or open are dropped (they answer like a cancel), so two pickers never stack;
 *  - it always lets go: on an answer, a cancel, an error or a refused permission; when the app comes back with
 *    nothing picked (web); and after a few seconds if nothing ever came up.
 *
 * Nothing here blocks the page: no overlay, only the button's own spinner and, for calls with no button left on
 * screen (a choice in a menu), a small line of words at the bottom.
 */
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { reactive } from 'vue';

/** opening: asked for, not on screen yet. away: the system's screen is up. back: the app is in front again, still waiting for the answer. */
export type Phase = 'opening' | 'away' | 'back';

export const systemScreen = reactive<{ id: string | null; phase: Phase | null }>({ id: null, phase: null });

/** Nothing came up and nothing answered: the button is freed after this long. */
export const OPENING_MAX_MS = 8000;
/** A call with a `label` and no button of its own says so in words if the screen takes longer than this to come up. */
export const HINT_AFTER_MS = 350;
/** Web only: back in the page with no answer (a file dialog closed in a browser that doesn't say so): free after this. */
export const WEB_BACK_MAX_MS = 1500;
/** The longest the first painted frame is waited for (a hidden tab never paints). */
export const PAINT_MAX_MS = 80;

/** A tap while a system screen is opening or open. Says "canceled" so every caller's cancel handling drops it quietly. */
export class SystemScreenBusy extends Error {
  constructor() {
    super('canceled: another screen is already opening');
    this.name = 'SystemScreenBusy';
  }
}

/** True while `id`'s screen has been asked for and isn't up yet: put the button's spinner on. */
export const opening = (id: string) => systemScreen.id === id && systemScreen.phase === 'opening';
/** True from the tap until the answer: the button takes no more taps. */
export const waiting = (id: string) => systemScreen.id === id;
/** True once the app is in front again and the answer hasn't come yet (a large selection being read). */
export const reading = (id: string) => systemScreen.id === id && systemScreen.phase === 'back';

/** Resolves once the page has painted what was just changed (two frames), or shortly after if it can't paint. */
export function afterPaint(): Promise<void> {
  return new Promise((done) => {
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      clearTimeout(t);
      done();
    };
    const t = setTimeout(end, PAINT_MAX_MS);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(end));
  });
}

type Hint = { show: (words: string) => Promise<{ dismiss: () => unknown } | void> | { dismiss: () => unknown } | void };
let hint: Hint | null = null;
/** How the words for a call without a button are shown (the app's own toast; set once at start). */
export function setSystemScreenHint(h: Hint | null) {
  hint = h;
}

let current: object | null = null;

export async function openSystemScreen<T>(id: string, open: () => Promise<T>, opts: { label?: string } = {}): Promise<T> {
  if (current) throw new SystemScreenBusy();
  const me = {};
  current = me;
  systemScreen.id = id;
  systemScreen.phase = 'opening';
  const mine = () => current === me;
  const release = () => {
    if (!mine()) return;
    current = null;
    systemScreen.id = null;
    systemScreen.phase = null;
  };

  let shown: { dismiss: () => unknown } | void;
  let hintOff = false;
  const closeHint = () => {
    hintOff = true;
    clearTimeout(hintTimer);
    try {
      void shown?.dismiss();
    } catch {
      // already gone
    }
    shown = undefined;
  };
  const hintTimer = setTimeout(async () => {
    if (!opts.label || !hint || hintOff || !mine() || systemScreen.phase !== 'opening') return;
    try {
      const s = await hint.show(opts.label);
      if (hintOff) void s?.dismiss();
      else shown = s;
    } catch {
      // words only: never in the way of the call
    }
  }, HINT_AFTER_MS);

  let backTimer: ReturnType<typeof setTimeout> | undefined;
  const away = () => {
    closeHint();
    clearTimeout(backTimer);
    if (mine() && systemScreen.phase !== 'away') systemScreen.phase = 'away';
  };
  const back = () => {
    if (!mine() || systemScreen.phase !== 'away') return;
    systemScreen.phase = 'back';
    // the phone's own screens always answer; a browser's file dialog may close without a word
    if (!Capacitor.isNativePlatform()) backTimer = setTimeout(release, WEB_BACK_MAX_MS);
  };
  const onVisibility = () => (document.visibilityState === 'hidden' ? away() : back());
  const giveUp = setTimeout(() => {
    if (mine() && systemScreen.phase === 'opening') {
      closeHint();
      release();
    }
  }, OPENING_MAX_MS);

  const hasDoc = typeof document !== 'undefined' && typeof window !== 'undefined';
  if (hasDoc) {
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', away);
    window.addEventListener('focus', back);
  }
  // the share sheet and some pickers only cover part of the screen: the page stays "visible", but the app is paused
  const handles: unknown[] = [];
  try {
    handles.push(App.addListener('pause', away), App.addListener('resume', back));
  } catch {
    // no app events here: the page's own events above are enough
  }

  try {
    await afterPaint();
    return await open();
  } finally {
    clearTimeout(giveUp);
    clearTimeout(backTimer);
    closeHint();
    if (hasDoc) {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', away);
      window.removeEventListener('focus', back);
    }
    for (const h of handles) void Promise.resolve(h as { remove?: () => unknown } | undefined).then((x) => x?.remove?.()).catch(() => {});
    release();
  }
}

/** Tests only. */
export function resetSystemScreenForTests() {
  current = null;
  systemScreen.id = null;
  systemScreen.phase = null;
  hint = null;
}
