/**
 * Keep the screen on while photos upload (Upload photos). With the screen locked, Android slows the app down and a
 * long upload stalls. On only while an upload runs; off again when it ends, fails or is stopped, or the screen is
 * left. @capacitor-community/keep-awake: on a phone the window's FLAG_KEEP_SCREEN_ON (no permission), in a browser
 * its screen wake lock where there is one. Never throws: a phone that won't keep the screen on still uploads.
 */
import { KeepAwake } from '@capacitor-community/keep-awake';

let on = false;

export async function keepScreenOn(want: boolean): Promise<void> {
  if (want === on) return;
  on = want;
  try {
    await (want ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
  } catch {
    // not supported here: the upload goes on regardless
  }
}

/** Whether it was last asked to stay on (for tests). */
export const screenKeptOn = () => on;
