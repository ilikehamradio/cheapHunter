/**
 * Android back when there's nothing left to go back to: the app goes to the background and the app used before it (or
 * the home screen) shows. Without this, Back on the map did nothing. The app isn't closed: a track being recorded or an
 * upload goes on, and it opens again where it was.
 *
 * On a screen that a share from another app opened, Back returns to that app at once, as Android users expect.
 */
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { useBackButton } from '@ionic/vue';
import { onBeforeUnmount } from 'vue';
import { useRouter } from 'vue-router';
import { shareReturn } from '../lib/incomingLocation';

/** Just above the router's own back (0): everything that closes something open, or asks first, comes before it. */
export const LEAVE_BACK_PRIORITY = 1;

/** Once, for the whole app (App.vue). */
export function useBackLeaves() {
  if (Capacitor.getPlatform() !== 'android') return;
  const router = useRouter();
  const offRoute = router.afterEach((to) => {
    if (to.path !== shareReturn.path) shareReturn.path = null;
  });
  const back = useBackButton(LEAVE_BACK_PRIORITY, (next) => {
    const shared = shareReturn.path !== null && shareReturn.path === router.currentRoute.value.path;
    // vue-router notes in the history what's before this screen
    if (!shared && window.history.state?.back) return next();
    shareReturn.path = null; // once: opened again later from the home screen, Back is the usual one
    void App.minimizeApp().catch(() => {});
  });
  onBeforeUnmount(() => {
    offRoute();
    back.unregister();
  });
}
