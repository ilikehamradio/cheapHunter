/**
 * The GPS page's own hold on the shared GPS watch (src/composables/useMyLocation.ts): taken when the page appears,
 * let go when it's left, when the app goes to the background or the page is hidden, and taken again when it's back.
 * The hold is counted with the map's and a track's, so letting go never stops a watch they still need.
 */
import { App } from '@capacitor/app';
import { onIonViewDidLeave, onIonViewWillEnter } from '@ionic/vue';
import { onMounted, onUnmounted } from 'vue';
import { holdMyLocation } from './useMyLocation';

export function useLiveGps() {
  let onScreen = false;
  let appActive = true;
  let release: (() => void) | null = null;
  let appListener: { remove: () => Promise<void> } | null = null;
  let unmounted = false;

  const shouldRun = () => onScreen && appActive && !(typeof document !== 'undefined' && document.visibilityState === 'hidden');
  function sync() {
    if (shouldRun()) release ??= holdMyLocation();
    else {
      release?.();
      release = null;
    }
  }
  const onVisibility = () => sync();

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
  onUnmounted(() => {
    unmounted = true;
    onScreen = false;
    sync();
    document.removeEventListener('visibilitychange', onVisibility);
    void appListener?.remove();
  });
}
