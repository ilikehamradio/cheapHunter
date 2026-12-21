/**
 * Live copy status from the forecast server while a screen is on show: started when the screen appears, stopped
 * when it's left, when the app goes to the background or the page is hidden, and resumed when it's back. Admin
 * pairings only: with a share key (or none) nothing is called.
 */
import { App } from '@capacitor/app';
import { onIonViewWillEnter, onIonViewDidLeave } from '@ionic/vue';
import { onMounted, onUnmounted, reactive, watch } from 'vue';
import { forecastServer } from '../lib/forecastServer';
import { emptyState, ImportWatcher, type WatchDeps } from '../lib/serverStorage';

export function useImportWatcher(opts: { withStorage?: boolean; deps?: Partial<WatchDeps> } = {}) {
  const state = reactive(emptyState());
  const watcher = new ImportWatcher({ state, withStorage: opts.withStorage, deps: opts.deps });
  let onScreen = false;
  let appActive = true;
  let pairedAs = '';

  const shouldRun = () =>
    onScreen && appActive && !(typeof document !== 'undefined' && document.visibilityState === 'hidden') && forecastServer.pairing?.role === 'admin';

  function sync() {
    const who = forecastServer.pairing ? `${forecastServer.pairing.url} ${forecastServer.pairing.token}` : '';
    if (who !== pairedAs) {
      // another server or key: nothing from the last one stays on screen
      watcher.stop();
      Object.assign(state, emptyState());
      pairedAs = who;
    }
    if (shouldRun()) void watcher.start();
    else watcher.stop();
  }

  const onVisibility = () => sync();
  let appListener: { remove: () => Promise<void> } | null = null;
  let unmounted = false;

  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibility);
    App.addListener('appStateChange', ({ isActive }) => {
      appActive = isActive;
      sync();
    })
      .then((l) => {
        if (unmounted) void l.remove();
        else appListener = l;
      })
      .catch(() => {});
  });
  onIonViewWillEnter(() => {
    onScreen = true;
    sync();
  });
  onIonViewDidLeave(() => {
    onScreen = false;
    sync();
  });
  watch(() => [forecastServer.pairing?.url, forecastServer.pairing?.token, forecastServer.pairing?.role], sync);
  onUnmounted(() => {
    unmounted = true;
    onScreen = false;
    watcher.stop();
    document.removeEventListener('visibilitychange', onVisibility);
    void appListener?.remove();
  });

  return { state, watcher, refresh: () => (watcher.stop(), sync()) };
}
