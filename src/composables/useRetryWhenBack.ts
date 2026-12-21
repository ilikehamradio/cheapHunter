/**
 * While a screen shows a saved copy (no signal, or the server is down), try again by itself: when the phone gets a
 * connection back, when the app comes back to the front, and every couple of minutes while the screen is open
 * (a server coming back up doesn't change the phone's connection). Nothing to set up; it stops when the screen is
 * left. Uses the browser's own online event and @capacitor/app (already in the app): no extra plugin.
 */
import { App } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { onUnmounted } from 'vue';

export const RETRY_EVERY_MS = 2 * 60e3;

export function useRetryWhenBack(needsRetry: () => boolean, retry: () => Promise<unknown>) {
  let busy = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let resume: PluginListenerHandle | null = null;
  let active = false;

  const attempt = async () => {
    if (!active || busy || !needsRetry()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    busy = true;
    try {
      await retry();
    } catch {
      // still offline: the next chance will try again
    } finally {
      busy = false;
    }
  };
  const onOnline = () => void attempt();

  function start() {
    if (active) return;
    active = true;
    window.addEventListener('online', onOnline);
    timer = setInterval(() => void attempt(), RETRY_EVERY_MS);
    App.addListener('resume', () => void attempt())
      .then((h) => {
        if (active) resume = h;
        else void h.remove();
      })
      .catch(() => {});
  }
  function stop() {
    active = false;
    window.removeEventListener('online', onOnline);
    if (timer) clearInterval(timer);
    timer = null;
    void resume?.remove();
    resume = null;
  }

  onIonViewWillEnter(start);
  onIonViewDidLeave(stop);
  onUnmounted(stop);
  return { start, stop, attempt };
}
