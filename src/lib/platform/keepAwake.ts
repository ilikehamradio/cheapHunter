/**
 * Keep the screen on while photos upload (Upload photos) or are saved or shared (the Gallery). With the screen locked,
 * Android slows the app down and a long upload stalls. Each user of it holds it under its own name, and the screen may
 * sleep again only when none does: one of them ending never lets the screen go dark on the other. Asking or letting go
 * twice is the same as once. @capacitor-community/keep-awake: on a phone the window's FLAG_KEEP_SCREEN_ON (no
 * permission), in a browser its screen wake lock where there is one. Never throws: a phone that won't keep the screen
 * on still uploads.
 */
import { KeepAwake } from '@capacitor-community/keep-awake';

export type AwakeFor = 'upload' | 'gallery';
const holds = new Set<AwakeFor>();
/** What the phone was last asked. */
let on = false;
/** One at a time: a browser asked to let go before it gave the lock would keep it for good. */
let asking: Promise<void> = Promise.resolve();

export function keepScreenOn(who: AwakeFor, want: boolean): Promise<void> {
  if (want) holds.add(who);
  else holds.delete(who);
  return (asking = asking.then(async () => {
    const need = holds.size > 0;
    if (need === on) return;
    on = need;
    try {
      await (need ? KeepAwake.keepAwake() : KeepAwake.allowSleep());
    } catch {
      // not supported here: the upload goes on regardless
    }
  }));
}

/** Whether anyone holds it (for tests). */
export const screenKeptOn = () => holds.size > 0;
